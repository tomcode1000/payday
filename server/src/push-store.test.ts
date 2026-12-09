import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isExpoPushToken, paymentPush, Pusher } from './push'
import { AUTOPAY_KEEP_MS, AUTOPAY_MAX, Store, type Registration } from './store'
import { fakeFetch } from './test-helpers'

const TOKEN = 'ExponentPushToken[abc123]'

describe('paymentPush', () => {
  const msg = paymentPush({
    pushToken: TOKEN,
    amount: 500_000_000n,
    decimals: 6,
    saveAmount: 50_000_000n,
    percentBps: 1000,
    signature: 'sigX',
    cluster: 'devnet',
    localText: '₦725,250',
  })
  it('titles with the amount and local currency', () => expect(msg.title).toBe('You got paid $500 (₦725,250)'))
  it('offers the amount to invest', () => expect(msg.body).toContain('Invest 10% ($50)'))
  it('uses the payday category so the Invest buttons show', () => expect(msg.categoryId).toBe('payday'))
  it('carries the signature and amounts as data', () =>
    expect(msg.data).toMatchObject({ kind: 'payment', signature: 'sigX', amount: '500000000', save: '50000000', cluster: 'devnet' }))
  it('is high priority on the payments channel', () => {
    expect(msg.priority).toBe('high')
    expect(msg.channelId).toBe('payments')
  })
  it('omits the local part when not given', () => {
    const m = paymentPush({ pushToken: TOKEN, amount: 1_000_000n, decimals: 6, saveAmount: 100_000n, percentBps: 1000, signature: 's', cluster: 'mainnet' })
    expect(m.title).toBe('You got paid $1')
    expect(m.body).toBe('Invest 10% ($0.1) in stocks? Payday checks the price first.')
  })
  it('names the stock when it is known, like the link-payment push', () => {
    const m = paymentPush({ pushToken: TOKEN, amount: 500_000_000n, decimals: 6, saveAmount: 50_000_000n, percentBps: 1000, signature: 's', cluster: 'mainnet', stockName: 'SP500 xStock' })
    expect(m.body).toBe('Invest 10% ($50) in SP500 xStock? Payday checks the price first.')
  })
})

describe('Pusher', () => {
  it('validates Expo tokens', () => {
    expect(isExpoPushToken(TOKEN)).toBe(true)
    expect(isExpoPushToken('ExpoPushToken[x]')).toBe(true)
    expect(isExpoPushToken('fcm:abc')).toBe(false)
  })
  it('refuses to send to a non-Expo token', async () => {
    const { f, calls } = fakeFetch([])
    expect(await new Pusher(f).send({ to: 'bad', title: '', body: '', data: {} })).toEqual({ ok: false, error: 'Not an Expo push token' })
    expect(calls).toHaveLength(0)
  })
  it('posts to Expo and reports success', async () => {
    const { f, calls } = fakeFetch([{ match: /exp\.host/, body: { data: { status: 'ok' } } }])
    expect(await new Pusher(f).send({ to: TOKEN, title: 't', body: 'b', data: {} })).toEqual({ ok: true })
    expect(JSON.parse(String(calls[0].init?.body)).to).toBe(TOKEN)
  })
  it('reports Expo errors', async () => {
    const { f } = fakeFetch([{ match: /exp\.host/, body: { data: { status: 'error', message: 'DeviceNotRegistered' } } }])
    expect(await new Pusher(f).send({ to: TOKEN, title: 't', body: 'b', data: {} })).toEqual({ ok: false, error: 'DeviceNotRegistered' })
  })
})

const reg = (over: Partial<Registration> = {}): Registration => ({
  owner: 'Own',
  cluster: 'devnet',
  pushToken: TOKEN,
  percentBps: 1000,
  minPayment: '0',
  currency: 'ngn',
  basket: [{ stockId: 'sp500-xstock', weightBps: 10_000 }],
  updatedAtMs: 1,
  ...over,
})

describe('Store', () => {
  it('upserts and reads registrations per cluster', () => {
    const s = new Store(null)
    s.upsert(reg())
    s.upsert(reg({ cluster: 'mainnet', percentBps: 2000 }))
    expect(s.get('Own', 'devnet')?.percentBps).toBe(1000)
    expect(s.get('Own', 'mainnet')?.percentBps).toBe(2000)
    expect(s.all()).toHaveLength(2)
  })
  it('markSeen dedupes signatures', () => {
    const s = new Store(null)
    expect(s.markSeen('a', 1)).toBe(true)
    expect(s.markSeen('a', 2)).toBe(false)
  })
  it('bounds the seen table', () => {
    const s = new Store(null)
    for (let i = 0; i < 5100; i++) s.markSeen(`s${i}`, i)
    expect(s.markSeen('s0', 9999)).toBe(true) // oldest evicted
    expect(s.markSeen('s5099', 9999)).toBe(false) // newest kept
  })
  it('returns events newest first, filtered by owner and cluster', () => {
    const s = new Store(null)
    s.log({ kind: 'payment', owner: 'A', cluster: 'devnet', atMs: 1 })
    s.log({ kind: 'save', owner: 'A', cluster: 'mainnet', atMs: 2 })
    s.log({ kind: 'push', owner: 'B', cluster: 'devnet', atMs: 3 })
    expect(s.events('A').map((e) => e.atMs)).toEqual([2, 1])
    expect(s.events('A', 'devnet').map((e) => e.kind)).toEqual(['payment'])
  })
  it('persists to disk and reloads', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'payday-')), 'store.json')
    const s = new Store(path)
    s.upsert(reg())
    s.markSeen('sig', 5)
    expect(JSON.parse(readFileSync(path, 'utf8')).seen.sig).toBe(5)
    const again = new Store(path)
    expect(again.get('Own', 'devnet')?.currency).toBe('ngn')
    expect(again.markSeen('sig', 6)).toBe(false)
  })
})

describe('autoInvestPush: paid with another token', () => {
  it('says which token the client paid with', async () => {
    const { autoInvestPush } = await import('./push')
    const m = autoInvestPush({ pushToken: 'ExponentPushToken[x]', total: 500_000_000n, invest: 50_000_000n, stockName: 'SP500 xStock', signature: 's', cluster: 'mainnet', paidWith: 'BONK' })
    expect(m.body).toBe('Your client paid in BONK. $50 went into SP500 xStock on the way in, at a fair price. Nothing to do.')
    expect(autoInvestPush({ pushToken: 'ExponentPushToken[x]', total: 1n, invest: 1n, stockName: 'S', signature: 's', cluster: 'mainnet' }).body).not.toMatch(/client paid in/)
  })
})

describe('Store: link payments waiting to land', () => {
  const rec = (reference: string, atMs: number) => ({ reference, atMs }) as unknown as Parameters<Store['putAutopay']>[0]

  it('drops built payments older than an hour first (their blockhash has long expired)', () => {
    const s = new Store(null)
    const t = 10_000_000
    s.putAutopay(rec('old', t - AUTOPAY_KEEP_MS - 1), t)
    s.putAutopay(rec('fresh', t - 60_000), t)
    s.putAutopay(rec('new', t + 61_000), t + 61_000) // the next sweep, a minute later
    expect(s.autopayFor(['old'])).toBeUndefined()
    expect(s.autopayFor(['fresh'])?.reference).toBe('fresh')
  })

  it('a flood of fresh link requests stops at the hard cap, keeping the newest', () => {
    const s = new Store(null)
    const t = 10_000_000
    for (let i = 0; i <= AUTOPAY_MAX; i++) s.putAutopay(rec(`r${i}`, t - (AUTOPAY_MAX - i)), t)
    expect(s.autopayFor(['r0'])).toBeUndefined()
    expect(s.autopayFor([`r${AUTOPAY_MAX}`])).toBeDefined()
    // Thousands of inserts, each pruning the table: allow a slow CI machine more than the 5s default.
  }, 30_000)
})
