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
