// Watches registered wallets for incoming payments and sends the
// "You got paid, invest some?" push.

import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { PublicKey } from '@solana/web3.js'
import { detectIncoming, ownerDelta, type ParsedTx } from '../../src/core/payment-detect'
import { amountToSave, type SaveRule } from '../../src/core/split'
import type { ChainReader } from './chain'
import { autoInvestPush, paymentPush, type Pusher } from './push'
import type { Cluster, Registration, Store } from './store'

export interface WatcherDeps {
  store: Store
  pusher: Pick<Pusher, 'send'>
  chains: Record<Cluster, ChainReader>
  /** The payment token watched on each cluster (USDC on mainnet, test USDC on devnet). */
  usdcMint: Record<Cluster, string>
  /** Optional local-currency text for the push title, e.g. "₦750,000". */
  localText?: (usd: number, currency: string) => Promise<string | undefined>
  /** Optional stock name for the push body, e.g. "SP500 xStock". */
  stockName?: (stockId: string) => Promise<string | undefined>
  now?: () => number
  log?: (msg: string) => void
}

export function ruleOf(reg: Registration): SaveRule {
  return {
    percentBps: reg.percentBps,
    minPayment: BigInt(reg.minPayment),
    maxSave: null,
    basket: reg.basket,
  }
}

export function watchedAccount(reg: Registration, usdcMint: string): string {
  return getAssociatedTokenAddressSync(new PublicKey(usdcMint), new PublicKey(reg.owner), true, TOKEN_PROGRAM_ID).toBase58()
}

export class Watcher {
  private subs = new Map<string, () => void>()
  private scanning = new Map<string, Promise<number>>()
  private timer: ReturnType<typeof setInterval> | null = null
  constructor(private readonly d: WatcherDeps) {}

  private now() {
    return (this.d.now ?? Date.now)()
  }

  /**
   * Start watching. On a wallet's first registration its existing history is marked seen, so we never
   * push old payments. On a re-registration (the app re-sends settings every time Home opens) nothing is
   * marked: a payment that landed seconds earlier is still unprocessed, so we scan for it right away.
   */
  async watch(reg: Registration, opts: { firstTime?: boolean } = {}): Promise<void> {
    const firstTime = opts.firstTime ?? true
    const k = `${reg.cluster}:${reg.owner}`
    const chain = this.d.chains[reg.cluster]
    const ata = watchedAccount(reg, this.d.usdcMint[reg.cluster])
    if (firstTime) for (const sig of await chain.recentSignatures(ata, 25).catch(() => [])) this.d.store.markSeen(sig, this.now())
    this.subs.get(k)?.()
    this.subs.set(
      k,
      chain.onAccountChange(ata, () => this.scanQuietly(reg.owner, reg.cluster)),
    )
    if (!firstTime) this.scanQuietly(reg.owner, reg.cluster)
  }

  /** Stop watching a wallet (after it deleted its data). */
  unwatch(owner: string) {
    for (const c of ['mainnet', 'devnet']) {
      this.subs.get(`${c}:${owner}`)?.()
      this.subs.delete(`${c}:${owner}`)
    }
  }

  unwatchAll() {
    for (const off of this.subs.values()) off()
    this.subs.clear()
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  /** Poll as a fallback for dropped websocket notifications. */
  startPolling(everyMs: number) {
    this.timer = setInterval(() => {
      for (const reg of this.d.store.all()) this.scanQuietly(reg.owner, reg.cluster)
    }, everyMs)
  }

  /** Background scans (poll, subscription): an RPC or network failure is logged and retried next poll, never fatal. */
  private scanQuietly(owner: string, cluster: Cluster) {
    this.scan(owner, cluster).catch((e: unknown) => console.warn(`scan failed (${cluster}), retrying next poll:`, e instanceof Error ? e.message : e))
  }

  /** Check a wallet's latest transactions. Returns how many payments were found. */
  scan(owner: string, cluster: Cluster): Promise<number> {
    const k = `${cluster}:${owner}`
    const running = this.scanning.get(k)
    if (running) return running
    const p = this.doScan(owner, cluster).finally(() => this.scanning.delete(k))
    this.scanning.set(k, p)
    return p
  }

  private async doScan(owner: string, cluster: Cluster): Promise<number> {
    const reg = this.d.store.get(owner, cluster)
    if (!reg) return 0
    const chain = this.d.chains[cluster]
    const mint = this.d.usdcMint[cluster]
    const ata = watchedAccount(reg, mint)
    const sigs = (await chain.recentSignatures(ata, 10)).reverse() // oldest first
    let found = 0
    for (const sig of sigs) {
      if (!this.d.store.markSeen(sig, this.now())) continue
      const tx = await chain.parsedTx(sig)
      if (!tx) continue
      if (await this.linkPayment(tx, reg, mint)) {
        found++
        continue
      }
      for (const pay of detectIncoming(tx, owner, new Set([mint]), BigInt(reg.minPayment))) {
        found++
        const save = amountToSave(pay.amount, ruleOf(reg))
        this.d.store.log({
          kind: 'payment',
          owner,
          cluster,
          signature: pay.signature,
          amount: pay.amount.toString(),
          detail: { from: pay.from, save: save.toString() },
          atMs: this.now(),
        })
        if (save === 0n || !reg.pushToken) continue
        const usd = Number(pay.amount) / 10 ** pay.decimals
        const localText = reg.currency !== 'usd' ? await this.d.localText?.(usd, reg.currency).catch(() => undefined) : undefined
        const stockId = [...reg.basket].sort((a, b) => b.weightBps - a.weightBps)[0]?.stockId
        const stockName = stockId ? await this.d.stockName?.(stockId).catch(() => undefined) : undefined
        const msg = paymentPush({
          pushToken: reg.pushToken,
          amount: pay.amount,
          decimals: pay.decimals,
          saveAmount: save,
          percentBps: reg.percentBps,
          signature: pay.signature,
          cluster,
          localText,
          stockName,
        })
        const res = await this.d.pusher.send(msg)
        this.d.store.log({ kind: 'push', owner, cluster, signature: pay.signature, detail: res, atMs: this.now() })
        this.d.log?.(`push ${cluster} ${owner.slice(0, 4)}… ${res.ok ? 'sent' : res.error}`)
      }
    }
    return found
  }

  /**
   * A payment made through the freelancer's auto-invest link (v2). Trusted only if what
   * actually landed matches what the server built: the kept USDC, and at least the
   * quoted minimum of the stock. Anything else falls back to the normal "invest?" flow.
   */
  private async linkPayment(tx: ParsedTx, reg: Registration, usdcMint: string): Promise<boolean> {
    if (tx.err) return false
    const rec = this.d.store.autopayFor(tx.accountKeys.map((k) => k.pubkey))
    if (!rec || rec.owner !== reg.owner || rec.cluster !== reg.cluster) return false
    this.d.store.dropAutopay(rec.reference)
    const usdcIn = ownerDelta(tx, reg.owner, usdcMint)
    const stockIn = rec.stockMint ? ownerDelta(tx, reg.owner, rec.stockMint) : 0n
    const landed = rec.decision === 'invest' && usdcIn >= BigInt(rec.keep) && stockIn > 0n && stockIn >= BigInt(rec.minStockOut ?? '1')
    // The payment page shows "Paid" once the client's money has landed, invested or not.
    if (rec.invoiceId && (landed || (rec.decision !== 'invest' && usdcIn >= BigInt(rec.total)))) {
      this.d.store.markInvoicePaid(rec.invoiceId, {
        signature: tx.signature,
        atMs: this.now(),
        invested: landed,
        ...(rec.paidWith ? { paidWith: rec.paidWith.symbol } : {}),
        ...(landed ? { invest: rec.invest, stockName: rec.stockName ?? rec.stockId } : {}),
      })
    }
    if (!landed) return false

    const { owner, cluster } = reg
    const total = BigInt(rec.total)
    const invest = BigInt(rec.invest)
    this.d.store.log({ kind: 'payment', owner, cluster, signature: tx.signature, amount: rec.total, detail: { via: 'link', save: rec.invest }, atMs: this.now() })
    this.d.store.log({
      kind: 'save',
      owner,
      cluster,
      signature: tx.signature,
      amount: rec.invest,
      detail: {
        stockId: rec.stockId,
        termsHash: rec.termsHash ?? '',
        from: tx.signature,
        auto: true,
        stockOut: stockIn.toString(),
        ...(rec.paidWith ? { paidWith: rec.paidWith.symbol } : {}),
      },
      atMs: this.now(),
    })
    if (reg.pushToken) {
      const localText = reg.currency !== 'usd' ? await this.d.localText?.(Number(total) / 1e6, reg.currency).catch(() => undefined) : undefined
      const res = await this.d.pusher.send(
        autoInvestPush({ pushToken: reg.pushToken, total, invest, stockName: rec.stockName ?? rec.stockId, signature: tx.signature, cluster, localText, paidWith: rec.paidWith?.symbol }),
      )
      this.d.store.log({ kind: 'push', owner, cluster, signature: tx.signature, detail: { ...res, auto: true }, atMs: this.now() })
    }
    this.d.log?.(`auto-invest ${cluster} ${owner.slice(0, 4)}… ${rec.invest} into ${rec.stockId}`)
    return true
  }
}
