import { Keypair } from '@solana/web3.js'
import { describe, expect, it, vi } from 'vitest'
import type { ParsedTx } from '../../src/core/payment-detect'
import type { ChainReader } from './chain'
import type { PushMessage } from './push'
import { Store, type Registration } from './store'
import { ruleOf, watchedAccount, Watcher } from './watcher'

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const OWNER = Keypair.generate().publicKey.toBase58()
const CLIENT = Keypair.generate().publicKey.toBase58()

class FakeChain implements ChainReader {
  sigs: string[] = [] // newest first, like the RPC
  txs = new Map<string, ParsedTx>()
  listeners: (() => void)[] = []
  async recentSignatures() {
    return [...this.sigs]
  }
  async parsedTx(sig: string) {
    return this.txs.get(sig) ?? null
  }
  onAccountChange(_a: string, cb: () => void) {
    this.listeners.push(cb)
    return () => (this.listeners = this.listeners.filter((l) => l !== cb))
  }
  async decimals() {
    return 6
  }
  pay(sig: string, amount: bigint, from = CLIENT, signer = from) {
    this.sigs.unshift(sig)
    this.txs.set(sig, {
      signature: sig,
      blockTime: 1,
      err: null,
      accountKeys: [{ pubkey: signer, signer: true }],
      preTokenBalances: [
        { accountIndex: 1, mint: USDC, owner: from, uiTokenAmount: { amount: String(amount), decimals: 6 } },
        { accountIndex: 2, mint: USDC, owner: OWNER, uiTokenAmount: { amount: '0', decimals: 6 } },
      ],
      postTokenBalances: [
        { accountIndex: 1, mint: USDC, owner: from, uiTokenAmount: { amount: '0', decimals: 6 } },
        { accountIndex: 2, mint: USDC, owner: OWNER, uiTokenAmount: { amount: String(amount), decimals: 6 } },
      ],
    })
  }
}

const reg = (over: Partial<Registration> = {}): Registration => ({
  owner: OWNER,
  cluster: 'mainnet',
  pushToken: 'ExponentPushToken[t]',
  percentBps: 1000,
  minPayment: '1000000',
  currency: 'ngn',
  basket: [{ stockId: 'sp500-xstock', weightBps: 10_000 }],
  updatedAtMs: 0,
  ...over,
})

function setup(r = reg()) {
  const store = new Store(null)
  const chain = new FakeChain()
  const sent: PushMessage[] = []
  const w = new Watcher({
    store,
    pusher: { send: async (m) => (sent.push(m), { ok: true }) },
    chains: { mainnet: chain, devnet: chain },
    usdcMint: { mainnet: USDC, devnet: USDC },
    localText: async (usd) => `₦${(usd * 1450).toLocaleString('en-US')}`,
    now: () => 42,
  })
  store.upsert(r)
  return { store, chain, sent, w }
}

describe('Watcher', () => {
  it('pushes when a payment lands', async () => {
    const { chain, sent, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    chain.pay('sig1', 500_000_000n)
    expect(await w.scan(OWNER, 'mainnet')).toBe(1)
    expect(sent).toHaveLength(1)
    expect(sent[0].title).toBe('You got paid $500 (₦725,000)')
    expect(sent[0].data.save).toBe('50000000')
  })

  it('reacts to the account-change subscription', async () => {
    const { chain, sent, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    chain.pay('sig1', 2_000_000n)
    chain.listeners.forEach((l) => l())
    await new Promise((r) => setTimeout(r, 10))
    expect(sent).toHaveLength(1)
  })

  it('a re-registration right after a payment does not swallow it (the app re-registers when Home opens)', async () => {
    const { chain, sent, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    chain.pay('fresh', 500_000_000n) // lands; no scan has run yet
    await w.watch(store.get(OWNER, 'mainnet')!, { firstTime: false })
    await new Promise((r) => setTimeout(r, 10))
    expect(sent).toHaveLength(1)
    expect(await w.scan(OWNER, 'mainnet')).toBe(0) // and never twice
    expect(sent).toHaveLength(1)
  })

  it('a first registration still ignores older history', async () => {
    const { chain, sent, w, store } = setup()
    chain.pay('before-signup', 500_000_000n)
    await w.watch(store.get(OWNER, 'mainnet')!, { firstTime: true })
    expect(await w.scan(OWNER, 'mainnet')).toBe(0)
    expect(sent).toHaveLength(0)
  })

  it('never pushes for payments that happened before watching started', async () => {
    const { chain, sent, w, store } = setup()
    chain.pay('old', 500_000_000n)
    await w.watch(store.get(OWNER, 'mainnet')!)
    expect(await w.scan(OWNER, 'mainnet')).toBe(0)
    expect(sent).toHaveLength(0)
  })

  it('pushes once per payment even if scanned repeatedly', async () => {
    const { chain, sent, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    chain.pay('sig1', 5_000_000n)
    await w.scan(OWNER, 'mainnet')
    await w.scan(OWNER, 'mainnet')
    expect(sent).toHaveLength(1)
  })

  it('concurrent scans share one run', async () => {
    const { chain, sent, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    chain.pay('sig1', 5_000_000n)
    await Promise.all([w.scan(OWNER, 'mainnet'), w.scan(OWNER, 'mainnet')])
    expect(sent).toHaveLength(1)
  })

  it('handles several payments oldest first', async () => {
    const { chain, sent, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    chain.pay('a', 2_000_000n)
    chain.pay('b', 3_000_000n)
    await w.scan(OWNER, 'mainnet')
    expect(sent.map((m) => m.data.signature)).toEqual(['a', 'b'])
  })

  it('ignores payments below the minimum', async () => {
    const { chain, sent, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    chain.pay('dust', 999_999n)
    expect(await w.scan(OWNER, 'mainnet')).toBe(0)
    expect(sent).toHaveLength(0)
  })

  it("ignores the owner's own transactions (their buys)", async () => {
    const { chain, sent, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    chain.pay('mine', 9_000_000n, CLIENT, OWNER)
    await w.scan(OWNER, 'mainnet')
    expect(sent).toHaveLength(0)
  })

  it('logs the payment even with no push token', async () => {
    const { chain, sent, w, store } = setup(reg({ pushToken: null }))
    await w.watch(store.get(OWNER, 'mainnet')!)
    chain.pay('sig1', 5_000_000n)
    await w.scan(OWNER, 'mainnet')
    expect(sent).toHaveLength(0)
    expect(store.events(OWNER).map((e) => e.kind)).toEqual(['payment'])
  })

  it('logs payment then push events with the sender', async () => {
    const { chain, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    chain.pay('sig1', 5_000_000n)
    await w.scan(OWNER, 'mainnet')
    const ev = store.events(OWNER).reverse()
    expect(ev.map((e) => e.kind)).toEqual(['payment', 'push'])
    expect(ev[0].detail).toMatchObject({ from: CLIENT, save: '500000' })
  })

  it('skips the local-currency text for USD users', async () => {
    const { chain, sent, w, store } = setup(reg({ currency: 'usd' }))
    await w.watch(store.get(OWNER, 'mainnet')!)
    chain.pay('sig1', 5_000_000n)
    await w.scan(OWNER, 'mainnet')
    expect(sent[0].title).toBe('You got paid $5')
  })

  it('scanning an unknown wallet finds nothing', async () => {
    const { w } = setup()
    expect(await w.scan('Unknown', 'devnet')).toBe(0)
  })

  it('unwatchAll removes subscriptions', async () => {
    const { chain, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    expect(chain.listeners).toHaveLength(1)
    w.unwatchAll()
    expect(chain.listeners).toHaveLength(0)
  })

  it('re-watching replaces the old subscription', async () => {
    const { chain, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    await w.watch(store.get(OWNER, 'mainnet')!)
    expect(chain.listeners).toHaveLength(1)
  })

  it('a network failure during background polling is logged, not fatal', async () => {
    const { chain, w } = setup()
    chain.recentSignatures = async () => {
      throw new TypeError('fetch failed')
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    w.startPolling(5)
    await new Promise((r) => setTimeout(r, 30))
    w.unwatchAll()
    expect(warn).toHaveBeenCalled()
    expect(String(warn.mock.calls[0][0])).toContain('retrying next poll')
    warn.mockRestore()
  })

  it('a failed scan from the subscription is logged, not fatal', async () => {
    const { chain, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    chain.recentSignatures = async () => {
      throw new TypeError('fetch failed')
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    chain.listeners.forEach((l) => l())
    await new Promise((r) => setTimeout(r, 10))
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('watches the USDC associated token account', () => {
    expect(watchedAccount(reg(), USDC)).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/)
  })

  it('ruleOf maps a registration to a save rule', () => {
    expect(ruleOf(reg())).toMatchObject({ percentBps: 1000, minPayment: 1_000_000n, maxSave: null })
  })
})

describe('Watcher: auto-invest link payments (v2)', () => {
  const STOCK = Keypair.generate().publicKey.toBase58()
  const REF = Keypair.generate().publicKey.toBase58()
  const rec = (over: Record<string, unknown> = {}) => ({
    reference: REF,
    owner: OWNER,
    cluster: 'mainnet' as const,
    total: '500000000',
    invest: '50000000',
    keep: '450000000',
    stockId: 'sp500-xstock',
    stockName: 'SP500 xStock',
    stockMint: STOCK,
    minStockOut: '6800000',
    decision: 'invest' as const,
    termsHash: 'h'.repeat(64),
    atMs: 1,
    ...over,
  })
  /** A link payment: client keeps-transfer + stock arriving, with the reference among the account keys. */
  function linkPay(chain: FakeChain, sig: string, opts: { keep?: bigint; stockIn?: bigint; ref?: string } = {}) {
    const keep = opts.keep ?? 450_000_000n
    chain.sigs.unshift(sig)
    chain.txs.set(sig, {
      signature: sig,
      blockTime: 1,
      err: null,
      accountKeys: [
        { pubkey: CLIENT, signer: true },
        { pubkey: opts.ref ?? REF, signer: false },
      ],
      preTokenBalances: [
        { accountIndex: 2, mint: USDC, owner: CLIENT, uiTokenAmount: { amount: '500000000', decimals: 6 } },
        { accountIndex: 3, mint: USDC, owner: OWNER, uiTokenAmount: { amount: '0', decimals: 6 } },
      ],
      postTokenBalances: [
        { accountIndex: 2, mint: USDC, owner: CLIENT, uiTokenAmount: { amount: '0', decimals: 6 } },
        { accountIndex: 3, mint: USDC, owner: OWNER, uiTokenAmount: { amount: String(keep), decimals: 6 } },
        { accountIndex: 4, mint: STOCK, owner: OWNER, uiTokenAmount: { amount: String(opts.stockIn ?? 6_850_000n), decimals: 8 } },
      ],
    })
  }

  it('recognises the link payment, logs payment + save, and sends the "already invested" push', async () => {
    const { chain, sent, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    store.putAutopay(rec())
    linkPay(chain, 'L1')
    expect(await w.scan(OWNER, 'mainnet')).toBe(1)
    expect(sent).toHaveLength(1)
    expect(sent[0].title).toBe('You got paid $500 (₦725,000)')
    expect(sent[0].body).toBe('$50 went into SP500 xStock on the way in, at a fair price. Nothing to do.')
    expect(sent[0].data.kind).toBe('autoinvest')
    expect(sent[0].categoryId).toBeUndefined() // no Invest buttons: there is nothing to do
    const ev = store.events(OWNER, 'mainnet')
    const save = ev.find((e) => e.kind === 'save')!
    expect(save).toMatchObject({ amount: '50000000', signature: 'L1' })
    expect(save.detail).toMatchObject({ from: 'L1', auto: true, stockOut: '6850000' })
    expect(ev.find((e) => e.kind === 'payment')).toMatchObject({ amount: '500000000' })
  })

  it('a reference is spent once matched: it can never vouch for a second transaction', async () => {
    const { chain, sent, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    store.putAutopay(rec())
    linkPay(chain, 'L1')
    linkPay(chain, 'L2')
    await w.scan(OWNER, 'mainnet')
    expect(sent.map((m) => m.data.kind)).toEqual(['autoinvest', 'payment'])
  })

  it('falls back to the normal "save?" push if less stock arrived than quoted', async () => {
    const { chain, sent, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    store.putAutopay(rec())
    linkPay(chain, 'L1', { stockIn: 6_000_000n })
    await w.scan(OWNER, 'mainnet')
    expect(sent).toHaveLength(1)
    expect(sent[0].data.kind).toBe('payment')
    expect(store.events(OWNER, 'mainnet').some((e) => e.kind === 'save')).toBe(false)
  })

  it('falls back if the kept USDC is short (a tampered transaction)', async () => {
    const { chain, sent, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    store.putAutopay(rec())
    linkPay(chain, 'L1', { keep: 100_000_000n })
    await w.scan(OWNER, 'mainnet')
    expect(sent[0].data.kind).toBe('payment')
  })

  it('a link payment that was not invested (price check said wait) gets the normal push', async () => {
    const { chain, sent, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    store.putAutopay(rec({ decision: 'wait', invest: '0', keep: '500000000' }))
    linkPay(chain, 'L1', { keep: 500_000_000n, stockIn: 0n })
    await w.scan(OWNER, 'mainnet')
    expect(sent[0].data.kind).toBe('payment')
    expect(sent[0].data.save).toBe('50000000')
  })

  it("ignores a reference recorded for someone else's link", async () => {
    const { chain, sent, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    store.putAutopay(rec({ owner: CLIENT }))
    linkPay(chain, 'L1')
    await w.scan(OWNER, 'mainnet')
    expect(sent[0].data.kind).toBe('payment')
  })
})

describe('Watcher: payment pages', () => {
  const STOCK = Keypair.generate().publicKey.toBase58()
  const REF = Keypair.generate().publicKey.toBase58()
  function page(store: Store) {
    store.putInvoice({ id: 'AbCdEfGh12', owner: OWNER, cluster: 'mainnet', amount: '500', note: '', createdAtMs: 1 })
  }
  function pay(chain: FakeChain, usdc: bigint, stock: bigint) {
    chain.sigs.unshift('P1')
    chain.txs.set('P1', {
      signature: 'P1',
      blockTime: 1,
      err: null,
      accountKeys: [{ pubkey: CLIENT, signer: true }, { pubkey: REF, signer: false }],
      preTokenBalances: [],
      postTokenBalances: [
        { accountIndex: 3, mint: USDC, owner: OWNER, uiTokenAmount: { amount: String(usdc), decimals: 6 } },
        ...(stock > 0n ? [{ accountIndex: 4, mint: STOCK, owner: OWNER, uiTokenAmount: { amount: String(stock), decimals: 8 } }] : []),
      ],
    })
  }
  const rec = (decision: 'invest' | 'wait') => ({
    reference: REF, owner: OWNER, cluster: 'mainnet' as const, total: '500000000',
    invest: decision === 'invest' ? '50000000' : '0', keep: decision === 'invest' ? '450000000' : '500000000',
    stockId: 'sp500-xstock', stockName: 'SP500 xStock', stockMint: STOCK, minStockOut: '6800000', decision, invoiceId: 'AbCdEfGh12', atMs: 1,
  })

  it('marks the page paid and invested when the invested payment lands', async () => {
    const { chain, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    page(store)
    store.putAutopay(rec('invest'))
    pay(chain, 450_000_000n, 6_850_000n)
    await w.scan(OWNER, 'mainnet')
    expect(store.getInvoice('AbCdEfGh12')?.paid).toMatchObject({ signature: 'P1', invested: true, invest: '50000000' })
  })

  it('marks the page paid (not invested) when the price check said wait and all USDC landed', async () => {
    const { chain, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    page(store)
    store.putAutopay(rec('wait'))
    pay(chain, 500_000_000n, 0n)
    await w.scan(OWNER, 'mainnet')
    expect(store.getInvoice('AbCdEfGh12')?.paid).toMatchObject({ signature: 'P1', invested: false })
  })

  it('a short payment does not mark the page paid', async () => {
    const { chain, w, store } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    page(store)
    store.putAutopay(rec('wait'))
    pay(chain, 100_000_000n, 0n)
    await w.scan(OWNER, 'mainnet')
    expect(store.getInvoice('AbCdEfGh12')?.paid).toBeUndefined()
  })
})

describe('Watcher: paid with another token', () => {
  it('the push and the payment page say which token the client paid with', async () => {
    const STOCK = Keypair.generate().publicKey.toBase58()
    const REF = Keypair.generate().publicKey.toBase58()
    const { chain, w, store, sent } = setup()
    await w.watch(store.get(OWNER, 'mainnet')!)
    store.putInvoice({ id: 'AbCdEfGh12', owner: OWNER, cluster: 'mainnet', amount: '500', note: '', createdAtMs: 1 })
    store.putAutopay({
      reference: REF, owner: OWNER, cluster: 'mainnet', total: '500000000', invest: '50000000', keep: '450000000',
      stockId: 'sp500-xstock', stockName: 'SP500 xStock', stockMint: STOCK, minStockOut: '6800000', decision: 'invest', invoiceId: 'AbCdEfGh12', atMs: 1,
      paidWith: { mint: 'So11111111111111111111111111111111111111112', symbol: 'SOL', inAmount: '2510000000', maxIn: '2535100000', termsHash: 'c'.repeat(64), memo: 'payday:paywith:v1:x' },
    })
    chain.sigs.unshift('P2')
    chain.txs.set('P2', {
      signature: 'P2',
      blockTime: 1,
      err: null,
      accountKeys: [{ pubkey: CLIENT, signer: true }, { pubkey: REF, signer: false }],
      preTokenBalances: [],
      postTokenBalances: [
        { accountIndex: 3, mint: USDC, owner: OWNER, uiTokenAmount: { amount: '450000000', decimals: 6 } },
        { accountIndex: 4, mint: STOCK, owner: OWNER, uiTokenAmount: { amount: '6850000', decimals: 8 } },
      ],
    })
    await w.scan(OWNER, 'mainnet')
    expect(store.getInvoice('AbCdEfGh12')?.paid).toMatchObject({ invested: true, paidWith: 'SOL' })
    expect(sent.at(-1)?.body).toBe('Your client paid in SOL. $50 went into SP500 xStock on the way in, at a fair price. Nothing to do.')
    expect(store.events(OWNER, 'mainnet').find((e) => e.kind === 'save')?.detail).toMatchObject({ paidWith: 'SOL', auto: true })
  })
})
