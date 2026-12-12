import type { AddressInfo } from 'node:net'
import { Keypair, Transaction } from '@solana/web3.js'
import { afterEach, describe, expect, it } from 'vitest'
import { randomBytes } from 'node:crypto'
import { createApp, isPubkey, type AppDeps } from './app'
import { makeAuth } from './auth'
import { MinuteLimiter } from './rate-limit'
import { CoinGecko } from './coingecko'
import { DailyLimiter, type JudgeConfig } from './judge'
import { Jupiter } from './jupiter'
import { Store } from './store'
import { BONK, cgRoutes, exactOutRoute, fakeFetch, jupRoutes, SPY, testWallet, tokenPriceRoute, WSOL } from './test-helpers'

const NOW = Date.parse('2026-12-07T15:00:00Z')
const OWNER = Keypair.generate()
const treasury = Keypair.generate()
const judgeCfg: JudgeConfig = {
  treasury,
  testUsdcMint: Keypair.generate().publicKey,
  testStocks: { [SPY.id]: Keypair.generate().publicKey },
}

let close: (() => void) | null = null
afterEach(() => close?.())

async function start(over: Partial<AppDeps> = {}, opts: { out?: string; impact?: string; judge?: boolean } = {}) {
  const sent: Transaction[] = []
  const watched: string[] = []
  const d: AppDeps = {
    cg: new CoinGecko({ fetch: fakeFetch([tokenPriceRoute({ [WSOL]: 200, [BONK]: 0.00002 }, Math.floor((NOW - 60_000) / 1000)), ...cgRoutes({ updatedAtSec: Math.floor((NOW - 60_000) / 1000) })]).f, now: () => NOW }),
    jup: new Jupiter(fakeFetch([exactOutRoute({ inputMint: BONK, inAmount: '2510000000000000', maxIn: '2535100000000000' }), ...jupRoutes(opts.out, opts.impact)]).f),
    decimalsOf: async () => 8,
    now: () => NOW,
    store: new Store(null),
    watcher: { watch: async (r) => void watched.push(r.owner), scan: async () => 3 },
    judge:
      opts.judge === false
        ? undefined
        : {
            cfg: judgeCfg,
            connection: { getLatestBlockhash: async () => ({ blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 1 }) },
            send: async (tx) => (sent.push(tx), 'SiG'),
            limiter: new DailyLimiter(3, () => NOW),
          },
    ...over,
  }
  const server = createApp(d)
  await new Promise<void>((r) => server.listen(0, r))
  close = () => server.close()
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const call = async (method: string, path: string, body?: unknown, headers?: Record<string, string>) => {
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })
    return { status: res.status, body: (await res.json()) as Record<string, any> }
  }
  return { call, sent, watched, d, base }
}

const owner = OWNER.publicKey.toBase58()

describe('routes', () => {
  it('answers CORS preflight and sends CORS headers (browser preview)', async () => {
    const { base } = await start()
    const pre = await fetch(base + '/check', { method: 'OPTIONS' })
    expect(pre.status).toBe(204)
    expect(pre.headers.get('access-control-allow-origin')).toBe('*')
    expect(pre.headers.get('access-control-allow-methods')).toContain('POST')
    const get = await fetch(base + '/health')
    expect(get.headers.get('access-control-allow-origin')).toBe('*')
  })

  it('GET /health', async () => {
    const { call } = await start()
    expect((await call('GET', '/health')).body).toEqual({ ok: true, judgeMode: true })
  })

  it('404s unknown routes', async () => {
    const { call } = await start()
    expect((await call('GET', '/nope')).status).toBe(404)
  })

  it('GET /stocks returns Solana xStocks with attribution', async () => {
    const { call } = await start()
    const r = await call('GET', '/stocks')
    expect(r.body.stocks.map((s: { id: string }) => s.id)).toContain(SPY.id)
    expect(r.body.attribution).toMatch(/CoinGecko/)
  })

  it('GET /rate converts into a local currency', async () => {
    const { call } = await start()
    expect((await call('GET', '/rate?currency=NGN')).body).toEqual({ currency: 'ngn', perUsd: 1450.5 })
  })

  it('GET /price/sol gives CoinGecko\'s SOL price for the balance', async () => {
    const { call } = await start()
    expect((await call('GET', '/price/sol')).body).toEqual({ usd: 200, attribution: 'Data by CoinGecko' })
  })

  it('GET /research judges the stock from 90 days of CoinGecko prices plus the live price', async () => {
    const DAY = 86_400_000
    const prices = Array.from({ length: 91 }, (_, i) => [NOW - (91 - i) * DAY, 600 * (1 + 0.002 * i + (i % 2 ? 0.002 : 0))])
    const f = fakeFetch([{ match: /\/market_chart\?/, body: { prices } }, ...cgRoutes({ spot: 735, updatedAtSec: Math.floor((NOW - 30_000) / 1000) })])
    const { call } = await start({ cg: new CoinGecko({ fetch: f.f, now: () => NOW }) })
    const r = await call('GET', `/research?id=${SPY.id}`)
    expect(r.status).toBe(200)
    expect(r.body.research.verdict).toBe('earned')
    expect(r.body.research.steps.at(-1).found).toBe('$2.0M traded in 24h.')
    expect(r.body.priceUsd).toBe(735)
    expect(r.body.priceAtMs).toBe(NOW - 30_000)
    expect(r.body.checkedAtMs).toBe(NOW)
    expect(r.body.attribution).toMatch(/CoinGecko/)
    // The live price is the newest point: 735 vs a first close of 600.
    expect(r.body.research.facts.changePct).toBeCloseTo(22.5, 1)
  })

  it('GET /research says nothing when history is too short, and rejects bad ids', async () => {
    const { call } = await start()
    const r = await call('GET', `/research?id=${SPY.id}`)
    expect(r.status).toBe(200)
    expect(r.body.research).toBeNull()
    expect((await call('GET', '/research?id=../etc')).status).toBe(400)
  })

  it('GET /history validates the id', async () => {
    const { call } = await start()
    expect((await call('GET', '/history?id=../etc')).status).toBe(400)
    expect((await call('GET', `/history?id=${SPY.id}&days=500`)).body.days).toBe(90)
  })

  it('POST /check returns the verdict without the raw quote', async () => {
    const { call } = await start()
    const r = await call('POST', '/check', { stockId: SPY.id, usdc: '50' })
    expect(r.status).toBe(200)
    expect(r.body.verdict).toBe('buy')
    expect(r.body.quote).toBeUndefined()
    expect(r.body.attribution).toMatch(/CoinGecko/)
  })

  it('POST /check rejects bad amounts', async () => {
    const { call } = await start()
    for (const usdc of ['-1', '0', 'abc', '1e9', '20000']) {
      expect((await call('POST', '/check', { stockId: SPY.id, usdc })).status).toBe(400)
    }
  })

  it('POST /check 400s on unknown stocks', async () => {
    const { call } = await start()
    expect((await call('POST', '/check', { stockId: 'nope', usdc: '5' })).status).toBe(400)
  })

  it('rejects invalid JSON and oversized bodies', async () => {
    const { call } = await start()
    expect((await call('POST', '/check', '{not json')).status).toBe(400)
    expect((await call('POST', '/check', '[]')).status).toBe(400)
    expect((await call('POST', '/check', JSON.stringify({ pad: 'x'.repeat(70_000) }))).status).toBe(413)
  })

  it('POST /swap returns a wallet transaction when the price is fair', async () => {
    const { call } = await start()
    const r = await call('POST', '/swap', { owner, stockId: SPY.id, usdc: '50' })
    expect(r.status).toBe(200)
    expect(r.body.tx).toBe('BASE64TX')
  })

  it('POST /swap refuses a blocked buy (409)', async () => {
    const { call } = await start({}, { impact: '0.2' })
    const r = await call('POST', '/swap', { owner, stockId: SPY.id, usdc: '50' })
    expect(r.status).toBe(409)
    expect(r.body.error).toMatch(/smaller amount/)
  })

  it('POST /swap needs force for a "wait" verdict', async () => {
    const { call } = await start({}, { out: '6000000' }) // ~$833/share vs $733 spot
    expect((await call('POST', '/swap', { owner, stockId: SPY.id, usdc: '50' })).status).toBe(409)
    expect((await call('POST', '/swap', { owner, stockId: SPY.id, usdc: '50', force: true })).status).toBe(200)
  })

  it('POST /swap validates the owner', async () => {
    const { call } = await start()
    expect((await call('POST', '/swap', { owner: 'nope', stockId: SPY.id, usdc: '5' })).status).toBe(400)
  })

  it('POST /register validates and starts watching', async () => {
    const { call, watched, d } = await start()
    const r = await call('POST', '/register', {
      owner,
      cluster: 'devnet',
      pushToken: 'ExponentPushToken[x]',
      percentBps: 1500,
      minPayment: '5',
      currency: 'NGN',
    })
    expect(r.status).toBe(200)
    expect(watched).toEqual([owner])
    expect(d.store.get(owner, 'devnet')).toMatchObject({ percentBps: 1500, minPayment: '5000000', currency: 'ngn' })
  })

  it('POST /register stores the price guard, capped at 3%', async () => {
    const { call, d } = await start()
    await call('POST', '/register', { owner, cluster: 'devnet', percentBps: 1000, maxPremiumBps: 50 })
    expect(d.store.get(owner, 'devnet')?.maxPremiumBps).toBe(50)
    await call('POST', '/register', { owner, cluster: 'devnet', percentBps: 1000, maxPremiumBps: 900 })
    expect(d.store.get(owner, 'devnet')?.maxPremiumBps).toBe(300)
  })

  it('POST /forget deletes everything kept about a wallet, and only that wallet', async () => {
    const { call, d } = await start()
    const other = Keypair.generate().publicKey.toBase58()
    await call('POST', '/register', { owner, cluster: 'devnet', percentBps: 1000 })
    await call('POST', '/register', { owner, cluster: 'mainnet', percentBps: 1000 })
    await call('POST', '/register', { owner: other, cluster: 'devnet', percentBps: 1000 })
    d.store.log({ kind: 'payment', owner, cluster: 'devnet', atMs: 1 })
    d.store.log({ kind: 'payment', owner: other, cluster: 'devnet', atMs: 2 })
    d.store.putInvoice({ id: 'pg1', owner, cluster: 'devnet', amount: '5', note: '', createdAtMs: 1 })
    const r = await call('POST', '/forget', { owner })
    expect(r.status).toBe(200)
    expect(r.body.deleted).toMatchObject({ registrations: 2, events: 1, pages: 1 })
    expect(d.store.get(owner, 'devnet')).toBeUndefined()
    expect(d.store.get(owner, 'mainnet')).toBeUndefined()
    expect(d.store.events(owner)).toHaveLength(0)
    expect(d.store.getInvoice('pg1')).toBeUndefined()
    expect(d.store.get(other, 'devnet')).toBeDefined()
    expect(d.store.events(other)).toHaveLength(1)
    expect((await call('POST', '/forget', { owner: 'nope' })).status).toBe(400)
  })

  it('POST /register rejects bad input', async () => {
    const { call } = await start()
    const ok = { owner, cluster: 'devnet', percentBps: 1000 }
    expect((await call('POST', '/register', { ...ok, cluster: 'testnet' })).status).toBe(400)
    expect((await call('POST', '/register', { ...ok, pushToken: 'fcm-token' })).status).toBe(400)
    expect((await call('POST', '/register', { ...ok, percentBps: 0 })).status).toBe(400)
    expect((await call('POST', '/register', { ...ok, currency: 'naira!' })).status).toBe(400)
    expect((await call('POST', '/register', { ...ok, basket: [{ stockId: 'a', weightBps: 5000 }] })).status).toBe(400)
    expect((await call('POST', '/register', { ...ok, minPayment: 'lots' })).status).toBe(400)
  })

  it('GET /events and POST /saved record a save', async () => {
    const { call } = await start()
    const sig = '5'.repeat(88)
    expect((await call('POST', '/saved', { owner, cluster: 'mainnet', signature: sig, usdc: '50', stockId: SPY.id, termsHash: 'h' })).status).toBe(200)
    const ev = (await call('GET', `/events?owner=${owner}&cluster=mainnet`)).body.events
    expect(ev[0]).toMatchObject({ kind: 'save', signature: sig, amount: '50000000' })
  })

  it('GET /ledger: skipped payments are valued at CoinGecko prices, linked saves count as saved', async () => {
    const { call, d } = await start()
    d.cg.priceAt = async () => 600 // price at payment time; spot now is 733 (test helpers)
    const paySkipped = '6'.repeat(88)
    const paySaved = '7'.repeat(88)
    d.store.log({ kind: 'payment', owner, cluster: 'mainnet', signature: paySkipped, amount: '500000000', atMs: NOW - 86_400_000 })
    d.store.log({ kind: 'payment', owner, cluster: 'mainnet', signature: paySaved, amount: '200000000', atMs: NOW - 3_600_000 })
    await call('POST', '/saved', { owner, cluster: 'mainnet', signature: '8'.repeat(88), usdc: '20', stockId: SPY.id, termsHash: 'h', from: paySaved })
    const r = await call('GET', `/ledger?owner=${owner}&cluster=mainnet&stockId=${SPY.id}&bps=1000`)
    expect(r.status).toBe(200)
    const skipped = r.body.items.find((i: any) => i.signature === paySkipped)
    expect(skipped).toMatchObject({ status: 'skipped', usd: 50 })
    expect(skipped.wouldBeUsd).toBeCloseTo((50 * 733) / 600)
    expect(r.body.items.find((i: any) => i.signature === paySaved)).toMatchObject({ status: 'saved', usd: 20 })
    expect(r.body.totals.savedUsd).toBe(20)
    expect(r.body.attribution).toMatch(/CoinGecko/)
  })

  it('GET /ledger validates input', async () => {
    const { call } = await start()
    expect((await call('GET', '/ledger?owner=nope&cluster=mainnet')).status).toBe(400)
    expect((await call('GET', `/ledger?owner=${owner}&cluster=mainnet&bps=0`)).status).toBe(400)
    expect((await call('GET', `/ledger?owner=${owner}&cluster=mainnet&stockId=BAD!`)).status).toBe(400)
    expect((await call('GET', `/ledger?owner=${owner}&cluster=moon`)).status).toBe(400)
  })

  it('POST /saved keeps a valid payment link and drops a junk one', async () => {
    const { call } = await start()
    await call('POST', '/saved', { owner, cluster: 'mainnet', signature: '5'.repeat(88), usdc: '1', from: 'junk' })
    await call('POST', '/saved', { owner, cluster: 'mainnet', signature: '4'.repeat(88), usdc: '1', from: '3'.repeat(88) })
    const ev = (await call('GET', `/events?owner=${owner}&cluster=mainnet`)).body.events
    expect(ev.find((e: any) => e.signature === '5'.repeat(88)).detail.from).toBeUndefined()
    expect(ev.find((e: any) => e.signature === '4'.repeat(88)).detail.from).toBe('3'.repeat(88))
  })

  it('POST /saved rejects junk signatures', async () => {
    const { call } = await start()
    expect((await call('POST', '/saved', { owner, cluster: 'mainnet', signature: 'xyz', usdc: '1' })).status).toBe(400)
  })

  it('POST /scan triggers a scan', async () => {
    const { call } = await start()
    expect((await call('POST', '/scan', { owner, cluster: 'devnet' })).body).toEqual({ found: 3 })
  })
})

describe('judge routes', () => {
  it('404 when judge mode is off', async () => {
    const { call } = await start({}, { judge: false })
    expect((await call('GET', '/judge/config')).status).toBe(404)
  })

  it('GET /judge/config exposes only public keys', async () => {
    const { call } = await start()
    const r = (await call('GET', '/judge/config')).body
    expect(r.treasury).toBe(treasury.publicKey.toBase58())
    expect(JSON.stringify(r)).not.toContain(Buffer.from(treasury.secretKey).toString('hex'))
  })

  it('POST /judge/pay sends a demo payment', async () => {
    const { call, sent } = await start()
    const r = await call('POST', '/judge/pay', { owner, usdc: '500' })
    expect(r.body).toMatchObject({ signature: 'SiG', cluster: 'devnet', amount: '500000000' })
    expect(sent).toHaveLength(1)
  })

  it('POST /judge/pay caps the amount', async () => {
    const { call } = await start()
    expect((await call('POST', '/judge/pay', { owner, usdc: '6000' })).status).toBe(400)
  })

  it('POST /judge/buy returns a partially signed tx priced at CoinGecko', async () => {
    const { call } = await start()
    const r = await call('POST', '/judge/buy', { owner, stockId: SPY.id, usdc: '50' })
    expect(r.status).toBe(200)
    const tx = Transaction.from(Buffer.from(r.body.tx, 'base64'))
    expect(tx.feePayer?.equals(treasury.publicKey)).toBe(true)
    expect(r.body.stockOut).toBe(String((50_000_000n * 10n ** 8n) / 733_000_000n))
  })

  it('POST /judge/buy refuses stocks without a test token', async () => {
    const { call } = await start()
    expect((await call('POST', '/judge/buy', { owner, stockId: 'gold-xstock', usdc: '5' })).status).toBe(400)
  })

  it('POST /judge/submit verifies and relays a wallet-signed buy', async () => {
    const { call, sent } = await start()
    const b = await call('POST', '/judge/buy', { owner, stockId: SPY.id, usdc: '50' })
    const tx = Transaction.from(Buffer.from(b.body.tx, 'base64'))
    tx.partialSign(OWNER)
    const r = await call('POST', '/judge/submit', { tx: tx.serialize().toString('base64') })
    expect(r.body).toEqual({ signature: 'SiG', cluster: 'devnet' })
    expect(sent).toHaveLength(1)
  })

  it('POST /judge/submit rejects unsigned or foreign transactions', async () => {
    const { call } = await start()
    const b = await call('POST', '/judge/buy', { owner, stockId: SPY.id, usdc: '50' })
    expect((await call('POST', '/judge/submit', { tx: b.body.tx })).status).toBe(400)
    expect((await call('POST', '/judge/submit', { tx: 'bm90IGEgdHg=' })).status).toBe(400)
  })

  it('rate-limits judge actions per wallet', async () => {
    const { call } = await start()
    for (let i = 0; i < 3; i++) expect((await call('POST', '/judge/pay', { owner })).status).toBe(200)
    expect((await call('POST', '/judge/pay', { owner })).status).toBe(429)
  })
})

describe('isPubkey', () => {
  it('accepts wallet addresses and rejects junk', () => {
    expect(isPubkey(owner)).toBe(true)
    for (const bad of ['', 'abc', 42, null, '0'.repeat(44)]) expect(isPubkey(bad)).toBe(false)
  })
})

describe('auto-invest link routes (v2)', () => {
  const client = Keypair.generate()
  const linkPath = (amount = '500', c = 'devnet', to = owner) => `/pay?to=${to}&amount=${amount}&cluster=${c}`
  const autoOn = (d: AppDeps, c: 'devnet' | 'mainnet' = 'devnet') =>
    d.store.upsert({ owner, cluster: c, pushToken: null, percentBps: 1000, minPayment: '0', currency: 'usd', basket: [{ stockId: SPY.id, weightBps: 10_000 }], autoInvest: true, updatedAtMs: 0 })

  it('GET /pay gives the label and icon wallets show', async () => {
    const { call } = await start()
    const r = (await call('GET', linkPath())).body
    expect(r.label).toBe('Payday')
    expect(r.icon).toMatch(/^https?:\/\/.+\/icon\.png$/)
  })

  it('GET /seeker gives the app the verified .skr name and Genesis Token', async () => {
    const { call } = await start({ seeker: async () => ({ name: 'tolu.skr', genesis: true }) })
    expect((await call('GET', `/seeker?owner=${owner}`)).body).toEqual({ name: 'tolu.skr', genesis: true })
    expect((await call('GET', '/seeker?owner=nope')).status).toBe(400)
  })

  it('GET /seeker without a lookup configured names nobody', async () => {
    const { call } = await start()
    expect((await call('GET', `/seeker?owner=${owner}`)).body).toEqual({ name: null, genesis: false })
  })

  it('GET /pay names the freelancer by .skr name, so the client sees who they pay before connecting', async () => {
    const { call } = await start({ seeker: async () => ({ name: 'tolu.skr', genesis: true }) })
    expect((await call('GET', linkPath())).body.label).toBe('Pay tolu.skr · Payday')
  })

  it('POST /pay puts the .skr name in the message the client signs against', async () => {
    const { call, d } = await start({ seeker: async () => ({ name: 'tolu.skr', genesis: true }) })
    autoOn(d)
    const r = await call('POST', linkPath(), { account: client.publicKey.toBase58() })
    expect(r.status).toBe(200)
    expect(r.body.message).toContain('to tolu.skr')
  })

  it('the payment page shows the .skr name and the verified Seeker badge', async () => {
    const s = await start({ seeker: async () => ({ name: 'tolu.skr', genesis: true }) })
    autoOn(s.d)
    const made = (await s.call('POST', '/invoice', { owner, cluster: 'devnet', amount: '25' })).body
    const html = await (await fetch(`${s.base}/i/${made.id}`, { headers: { 'x-forwarded-proto': 'https' } })).text()
    expect(html).toContain('tolu.skr')
    expect(html).toContain('Verified Seeker owner')
  })

  it('POST /pay (devnet) builds the split payment for the client to sign, and remembers it', async () => {
    const { call, d } = await start()
    autoOn(d)
    const r = await call('POST', linkPath(), { account: client.publicKey.toBase58() })
    expect(r.status).toBe(200)
    expect(r.body.message).toContain('$50 into SP500 xStock')
    const tx = Transaction.from(Buffer.from(r.body.transaction, 'base64'))
    expect(tx.feePayer?.equals(treasury.publicKey)).toBe(true)
    expect(tx.signatures.some((s) => s.publicKey.equals(client.publicKey))).toBe(true)
    const rec = d.store.autopayFor(tx.instructions[1].keys.map((k) => k.pubkey.toBase58()))
    expect(rec).toMatchObject({ owner, decision: 'invest', invest: '50000000', keep: '450000000' })
  })

  it('POST /pay with auto-invest off is a plain USDC payment', async () => {
    const { call } = await start()
    const r = await call('POST', linkPath(), { account: client.publicKey.toBase58() })
    expect(r.body.message).toBe(`Pay $500 USDC to ${owner.slice(0, 4)}…${owner.slice(-4)}.`)
  })

  it('POST /pay rejects bad input', async () => {
    const { call } = await start()
    const acct = { account: client.publicKey.toBase58() }
    expect((await call('POST', linkPath(), { account: 'nope' })).status).toBe(400)
    expect((await call('POST', linkPath(), { account: owner })).status).toBe(400) // paying yourself
    expect((await call('POST', linkPath('0'), acct)).status).toBe(400)
    expect((await call('POST', linkPath('20000'), acct)).status).toBe(400)
    expect((await call('POST', linkPath('5', 'testnet'), acct)).status).toBe(400)
    expect((await call('POST', linkPath('5', 'devnet', 'junk'), acct)).status).toBe(400)
  })

  it('POST /pay on mainnet needs the mainnet tools', async () => {
    const { call } = await start()
    expect((await call('POST', linkPath('500', 'mainnet'), { account: client.publicKey.toBase58() })).status).toBe(503)
  })

  it('POST /pay on devnet needs judge mode', async () => {
    const { call } = await start({}, { judge: false })
    expect((await call('POST', linkPath(), { account: client.publicKey.toBase58() })).status).toBe(404)
  })

  it('caps how often one link can build transactions', async () => {
    const { call } = await start({ linkLimiter: new DailyLimiter(2, () => NOW) })
    const acct = { account: client.publicKey.toBase58() }
    expect((await call('POST', linkPath(), acct)).status).toBe(200)
    expect((await call('POST', linkPath(), acct)).status).toBe(200)
    expect((await call('POST', linkPath(), acct)).status).toBe(429)
  })

  it('GET /pay/preview shows what a payment would do right now, read-only', async () => {
    const { call, d } = await start()
    autoOn(d)
    const r = (await call('GET', `/pay/preview?to=${owner}&amount=500&cluster=devnet`)).body
    expect(r).toMatchObject({ decision: 'invest', invest: '50000000', keep: '450000000', attribution: 'Price data by CoinGecko' })
    expect(r.check.quote).toBeUndefined()
  })

  it('POST /judge/link-pay: the demo client pays through the link and the stock is minted', async () => {
    const { call, d, sent } = await start()
    autoOn(d)
    const r = await call('POST', '/judge/link-pay', { owner, usdc: '500' })
    expect(r.body).toMatchObject({ signature: 'SiG', decision: 'invest', invest: '50000000' })
    expect(BigInt(r.body.stockOut)).toBeGreaterThan(0n)
    expect(sent).toHaveLength(1)
    expect(sent[0].verifySignatures(true)).toBe(true)
  })

  it('POST /register stores the auto-invest switch', async () => {
    const { call, d } = await start()
    await call('POST', '/register', { owner, cluster: 'devnet', autoInvest: true })
    expect(d.store.get(owner, 'devnet')?.autoInvest).toBe(true)
    await call('POST', '/register', { owner, cluster: 'devnet' })
    expect(d.store.get(owner, 'devnet')?.autoInvest).toBe(false)
  })
})

describe('payment pages (shareable https link)', () => {
  const client = Keypair.generate()
  const https = { 'x-forwarded-proto': 'https' }
  async function withPage(over: Partial<AppDeps> = {}) {
    const s = await start(over)
    s.d.store.upsert({ owner, cluster: 'devnet', pushToken: null, percentBps: 1000, minPayment: '0', currency: 'usd', basket: [{ stockId: SPY.id, weightBps: 10_000 }], autoInvest: true, updatedAtMs: 0 })
    const created = await fetch(s.base + '/invoice', { method: 'POST', headers: https, body: JSON.stringify({ owner, cluster: 'devnet', amount: '500', note: 'Logo <b>design</b>' }) })
    return { ...s, created: (await created.json()) as { id: string; url: string } }
  }

  it('POST /invoice returns an https page URL on this server', async () => {
    const { created } = await withPage()
    expect(created.url).toMatch(new RegExp(`^https://127\\.0\\.0\\.1:\\d+/i/${created.id}$`))
  })

  it('the page is HTML with the amount, the escaped note and the Solana Pay link carrying the page id', async () => {
    const { base, created } = await withPage()
    const res = await fetch(`${base}/i/${created.id}`, { headers: https })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/html')
    expect(res.headers.get('x-frame-options')).toBe('DENY')
    const html = await res.text()
    expect(html).toContain('$500.00')
    expect(html).toContain('Logo &lt;b&gt;design&lt;/b&gt;')
    expect(html).toContain('10% of this payment is invested for them')
    expect(html).toContain(encodeURIComponent(`&invoice=${created.id}`))
  })

  it('unknown pages are a 404 page', async () => {
    const { base } = await start()
    expect((await fetch(`${base}/i/ZZZZZZZZZZZZ`)).status).toBe(404)
  })

  it('POST /invoice rejects bad input', async () => {
    const { call } = await start()
    expect((await call('POST', '/invoice', { owner: 'x', cluster: 'devnet', amount: '5' })).status).toBe(400)
    expect((await call('POST', '/invoice', { owner, cluster: 'devnet', amount: '0' })).status).toBe(400)
    expect((await call('POST', '/invoice', { owner, cluster: 'nope', amount: '5' })).status).toBe(400)
  })

  it('status starts unpaid; a link payment for the page is accepted only if it matches the page', async () => {
    const { call, created } = await withPage()
    expect((await call('GET', `/invoice/status?id=${created.id}`)).body).toEqual({ paid: false })
    const acct = { account: client.publicKey.toBase58() }
    expect((await call('POST', `/pay?to=${owner}&amount=500&cluster=devnet&invoice=${created.id}`, acct)).status).toBe(200)
    expect((await call('POST', `/pay?to=${owner}&amount=499&cluster=devnet&invoice=${created.id}`, acct)).status).toBe(400)
    expect((await call('POST', `/pay?to=${owner}&amount=500&cluster=devnet&invoice=ZZZZZZZZZZZZ`, acct)).status).toBe(400)
  })

  it('the record for a page payment remembers the page', async () => {
    const { call, created, d } = await withPage()
    const r = await call('POST', `/pay?to=${owner}&amount=500&cluster=devnet&invoice=${created.id}`, { account: client.publicKey.toBase58() })
    const tx = Transaction.from(Buffer.from(r.body.transaction, 'base64'))
    expect(d.store.autopayFor(tx.instructions[1].keys.map((k) => k.pubkey.toBase58()))?.invoiceId).toBe(created.id)
  })

  it('serves the icon wallets show, and GET /pay points at it', async () => {
    const { base, call } = await start()
    const res = await fetch(`${base}/icon.png`)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(1000)
    expect((await call('GET', `/pay?to=${owner}&amount=5&cluster=devnet`)).body.icon).toMatch(/\/icon\.png$/)
  })

  it('serves the landing page and its files, and nothing outside site/', async () => {
    const { base } = await start()
    const home = await fetch(`${base}/`)
    expect(home.headers.get('content-type')).toMatch(/text\/html/)
    expect(await home.text()).toMatch(/Already invested/)
    expect((await fetch(`${base}/assets/dayo/paid.webp`)).headers.get('content-type')).toBe('image/webp')
    expect((await fetch(`${base}/dayo.js`)).status).toBe(200)
    for (const p of ['/../package.json', '/%2e%2e/server/.env', '/assets/../../README.md']) expect((await fetch(`${base}${p}`)).status).not.toBe(200)
  })

  it('answers HEAD like GET for the site and links (the dApp Store portal checks links with HEAD)', async () => {
    const { base } = await start({ apkUrl: 'https://expo.dev/artifacts/eas/x.apk' })
    for (const p of ['/', '/privacy.html', '/terms.html', '/.well-known/assetlinks.json', '/icon.png']) {
      const res = await fetch(`${base}${p}`, { method: 'HEAD' })
      expect(res.status, p).toBe(200)
      expect(await res.text(), p).toBe('')
    }
    expect((await fetch(`${base}/download/android`, { method: 'HEAD', redirect: 'manual' })).status).toBe(302)
    expect((await fetch(`${base}/nope.html`, { method: 'HEAD' })).status).toBe(404)
  })

  it('/download/android sends people to the newest APK', async () => {
    const { base } = await start({ apkUrl: 'https://expo.dev/artifacts/eas/x.apk' })
    const res = await fetch(`${base}/download/android`, { redirect: 'manual' })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://expo.dev/artifacts/eas/x.apk')
  })

  it('serves assetlinks.json so wallets can verify the Payday app, plus any extra signing key', async () => {
    const { base } = await start({ androidCerts: ['AA:BB'] })
    const res = await fetch(`${base}/.well-known/assetlinks.json`)
    expect(res.headers.get('content-type')).toBe('application/json')
    const [link] = (await res.json()) as { target: { package_name: string; sha256_cert_fingerprints: string[] } }[]
    expect(link.target.package_name).toBe('com.toleexxzy.payday')
    expect(link.target.sha256_cert_fingerprints).toHaveLength(2)
    for (const f of link.target.sha256_cert_fingerprints.slice(0, 1)) expect(f).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/)
  })
})

describe('pay with any token (routes)', () => {
  const client = Keypair.generate()
  const acct = { account: client.publicKey.toBase58() }
  const regAuto = (s: Awaited<ReturnType<typeof start>>) =>
    s.d.store.upsert({ owner, cluster: 'devnet', pushToken: null, percentBps: 1000, minPayment: '0', currency: 'usd', basket: [{ stockId: SPY.id, weightBps: 10_000 }], autoInvest: true, updatedAtMs: 0 })

  it('test mode: a link paid with devnet SOL at CoinGecko’s SOL price', async () => {
    const s = await start()
    regAuto(s)
    const r = await s.call('POST', `/pay?to=${owner}&amount=500&cluster=devnet&pay=${WSOL}`, acct)
    expect(r.status).toBe(200)
    expect(r.body.message).toMatch(/^Pay about 2\.5 SOL \(\$500 at a rate checked against CoinGecko\)/)
    const tx = Transaction.from(Buffer.from(r.body.transaction, 'base64'))
    expect(tx.instructions[0].programId.toBase58()).toBe('11111111111111111111111111111111')
    expect(tx.instructions[0].data.readBigUInt64LE(4)).toBe(2_500_000_000n)
    const ref = tx.instructions.flatMap((i) => i.keys.map((k) => k.pubkey.toBase58()))
    expect(s.d.store.autopayFor(ref)?.paidWith).toMatchObject({ symbol: 'SOL', inAmount: '2500000000' })
  })

  it('pay=SOL is accepted as a shorthand; pay=USDC is the plain link', async () => {
    const s = await start()
    regAuto(s)
    expect((await s.call('POST', `/pay?to=${owner}&amount=500&cluster=devnet&pay=SOL`, acct)).body.message).toMatch(/SOL/)
    expect((await s.call('POST', `/pay?to=${owner}&amount=500&cluster=devnet&pay=USDC`, acct)).body.message).not.toMatch(/SOL/)
  })

  it('test mode refuses other tokens; junk tokens are a 400', async () => {
    const s = await start()
    regAuto(s)
    expect((await s.call('POST', `/pay?to=${owner}&amount=500&cluster=devnet&pay=${BONK}`, acct)).status).toBe(400)
    expect((await s.call('POST', `/pay?to=${owner}&amount=500&cluster=devnet&pay=nope`, acct)).status).toBe(400)
  })

  it('mainnet token payments need the mainnet tools', async () => {
    const s = await start()
    expect((await s.call('POST', `/pay?to=${owner}&amount=500&cluster=mainnet&pay=${BONK}`, acct)).status).toBe(503)
  })

  it('judge mode: simulate the client paying in SOL', async () => {
    const s = await start()
    regAuto(s)
    const r = await s.call('POST', '/judge/link-pay', { owner, usdc: '500', pay: 'SOL' })
    expect(r.status).toBe(200)
    expect(r.body.decision).toBe('invest')
    expect(r.body.paidWith).toEqual({ symbol: 'SOL', amount: '2500000000', decimals: 9, priceUsd: 200 })
    expect(s.sent).toHaveLength(1)
  })

  it('the payment page offers USDC plus quick-pick tokens, each with its own link', async () => {
    const s = await start()
    regAuto(s)
    const created = (await s.call('POST', '/invoice', { owner, cluster: 'devnet', amount: '500', note: '' })).body
    const html = await (await fetch(`${s.base}/i/${created.id}`, { headers: { 'x-forwarded-proto': 'https' } })).text()
    expect(html).toContain('aria-label="Pay with"')
    expect(html).toContain('>USDC</button>')
    expect(html).toContain('>SOL</button>')
    expect(html).toContain(encodeURIComponent(`&pay=${WSOL}`))
    expect(html).toContain('converted to exactly $500.00 in USDC in the same payment')
  })

  it('status reports the token a page was paid with', async () => {
    const s = await start()
    const created = (await s.call('POST', '/invoice', { owner, cluster: 'devnet', amount: '5', note: '' })).body
    s.d.store.markInvoicePaid(created.id, { signature: 'S', atMs: 1, invested: false, paidWith: 'SOL' })
    expect((await s.call('GET', `/invoice/status?id=${created.id}`)).body).toMatchObject({ paid: true, paidWith: 'SOL' })
  })
})

describe('security: wallet sign-in, limits, page policy', () => {
  const secured = () => start({ auth: makeAuth(randomBytes(32)), ipLimiter: new MinuteLimiter(1000) })
  const reg = (o: string) => ({ owner: o, cluster: 'devnet', pushToken: null, percentBps: 1000, autoInvest: true })

  async function signIn(s: Awaited<ReturnType<typeof start>>, w: ReturnType<typeof testWallet>) {
    const n = await s.call('POST', '/auth/nonce', { owner: w.owner })
    expect(n.status).toBe(200)
    const v = await s.call('POST', '/auth/verify', { owner: w.owner, signature: w.sign(n.body.message).toString('base64') })
    expect(v.status).toBe(200)
    return { authorization: `Bearer ${v.body.token}` }
  }

  it('nobody can change a wallet’s settings without signing in as that wallet', async () => {
    const s = await secured()
    const victim = testWallet()
    const attacker = testWallet()
    expect((await s.call('POST', '/register', reg(victim.owner))).status).toBe(401)
    const attackerSession = await signIn(s, attacker)
    expect((await s.call('POST', '/register', reg(victim.owner), attackerSession)).status).toBe(403)
    expect(s.d.store.get(victim.owner, 'devnet')).toBeUndefined()
    const mine = await signIn(s, victim)
    expect((await s.call('POST', '/register', reg(victim.owner), mine)).status).toBe(200)
  })

  it('recording a buy, scanning, payment pages, test-mode payments and deleting data also need the wallet’s session', async () => {
    const s = await secured()
    const w = testWallet()
    const sig = '5'.repeat(88)
    const writes: [string, Record<string, unknown>][] = [
      ['/saved', { owner: w.owner, cluster: 'devnet', signature: sig, usdc: '10', stockId: SPY.id }],
      ['/scan', { owner: w.owner, cluster: 'devnet' }],
      ['/invoice', { owner: w.owner, cluster: 'devnet', amount: '25' }],
      ['/judge/pay', { owner: w.owner }],
      ['/judge/link-pay', { owner: w.owner }],
      ['/judge/buy', { owner: w.owner, stockId: SPY.id, usdc: '10' }],
      ['/forget', { owner: w.owner }],
    ]
    for (const [path, body] of writes) expect((await s.call('POST', path, body)).status, path).toBe(401)
    const session = await signIn(s, w)
    expect((await s.call('POST', '/saved', writes[0][1], session)).status).toBe(200)
    expect((await s.call('POST', '/invoice', writes[2][1], session)).status).toBe(200)
  })

  it('a forged or tampered session is refused', async () => {
    const s = await secured()
    const w = testWallet()
    const { authorization } = await signIn(s, w)
    const tampered = authorization.slice(0, -2) + (authorization.endsWith('A') ? 'BB' : 'AA')
    expect((await s.call('POST', '/register', reg(w.owner), { authorization: tampered })).status).toBe(401)
    expect((await s.call('POST', '/register', reg(w.owner), { authorization: 'Bearer v1.' + w.owner + '.9999999999999.forged' })).status).toBe(401)
  })

  it('rejects a malformed stock basket (ids end up in CoinGecko request paths)', async () => {
    const s = await start()
    for (const basket of [[{ stockId: '../../coins/list?x=', weightBps: 10_000 }], [null], 'x', [], Array.from({ length: 11 }, (_, i) => ({ stockId: `s${i}x`, weightBps: 1 }))]) {
      expect((await s.call('POST', '/register', { owner, cluster: 'devnet', pushToken: null, basket })).status).toBe(400)
    }
  })

  it('the client’s payment route stays open (their wallet calls it, it moves nothing by itself)', async () => {
    const s = await secured()
    expect((await s.call('GET', `/pay?to=${owner}&amount=5&cluster=devnet`)).status).toBe(200)
  })

  it('limits requests per client per minute', async () => {
    const s = await start({ ipLimiter: new MinuteLimiter(2) })
    expect((await s.call('GET', '/stocks')).status).toBe(200)
    expect((await s.call('GET', '/stocks')).status).toBe(200)
    expect((await s.call('GET', '/stocks')).status).toBe(429)
    expect((await s.call('GET', '/health')).status).toBe(200) // health checks are never limited
  })

  it('caps test-mode payments across all wallets, so fresh wallets cannot drain the treasury', async () => {
    const s = await start()
    s.d.judge!.globalLimiter = new DailyLimiter(2, () => NOW)
    const pay = (o: string) => s.call('POST', '/judge/pay', { owner: o, usdc: '1' })
    expect((await pay(Keypair.generate().publicKey.toBase58())).status).toBe(200)
    expect((await pay(Keypair.generate().publicKey.toBase58())).status).toBe(200)
    expect((await pay(Keypair.generate().publicKey.toBase58())).status).toBe(429)
  })

  it('the payment page only runs its own script (Content-Security-Policy with a fresh nonce)', async () => {
    const s = await start()
    const made = (await s.call('POST', '/invoice', { owner, cluster: 'devnet', amount: '5' })).body
    const res = await fetch(`${s.base}/i/${made.id}`, { headers: { 'x-forwarded-proto': 'https' } })
    const csp = res.headers.get('content-security-policy')!
    const nonce = /'nonce-([^']+)'/.exec(csp)![1]
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain("frame-ancestors 'none'")
    const html = await res.text()
    expect(html).toContain(`<script nonce="${nonce}">`)
    const again = await fetch(`${s.base}/i/${made.id}`, { headers: { 'x-forwarded-proto': 'https' } })
    expect(again.headers.get('content-security-policy')).not.toContain(nonce)
  })
})
