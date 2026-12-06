// Watches registered wallets for incoming payments and sends the
// "You got paid, save some?" push.

import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { PublicKey } from '@solana/web3.js'
import { detectIncoming } from '../../src/core/payment-detect'
import { amountToSave, type SaveRule } from '../../src/core/split'
import type { ChainReader } from './chain'
import { paymentPush, type Pusher } from './push'
import type { Cluster, Registration, Store } from './store'

export interface WatcherDeps {
  store: Store
  pusher: Pick<Pusher, 'send'>
  chains: Record<Cluster, ChainReader>
  /** The payment token watched on each cluster (USDC on mainnet, test USDC on devnet). */
  usdcMint: Record<Cluster, string>
  /** Optional local-currency text for the push title, e.g. "₦750,000". */
  localText?: (usd: number, currency: string) => Promise<string | undefined>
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

  /** Start watching; existing history is marked seen so we never push old payments. */
  async watch(reg: Registration): Promise<void> {
    const k = `${reg.cluster}:${reg.owner}`
    const chain = this.d.chains[reg.cluster]
    const ata = watchedAccount(reg, this.d.usdcMint[reg.cluster])
    for (const sig of await chain.recentSignatures(ata, 25).catch(() => [])) this.d.store.markSeen(sig, this.now())
    this.subs.get(k)?.()
    this.subs.set(
      k,
      chain.onAccountChange(ata, () => this.scanQuietly(reg.owner, reg.cluster)),
    )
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
        const msg = paymentPush({
          pushToken: reg.pushToken,
          amount: pay.amount,
          decimals: pay.decimals,
          saveAmount: save,
          percentBps: reg.percentBps,
          signature: pay.signature,
          cluster,
          localText,
        })
        const res = await this.d.pusher.send(msg)
        this.d.store.log({ kind: 'push', owner, cluster, signature: pay.signature, detail: res, atMs: this.now() })
        this.d.log?.(`push ${cluster} ${owner.slice(0, 4)}… ${res.ok ? 'sent' : res.error}`)
      }
    }
    return found
  }
}
