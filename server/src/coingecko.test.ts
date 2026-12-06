import { describe, expect, it } from 'vitest'
import { CoinGecko, CoinGeckoError } from './coingecko'
import { cgRoutes, fakeFetch, GLD, SPY } from './test-helpers'

describe('CoinGecko client', () => {
  it('uses the Pro base URL and header for Analyst keys', async () => {
    const { f, calls } = fakeFetch(cgRoutes())
    await new CoinGecko({ apiKey: 'k1', keyType: 'pro', fetch: f }).fiatRate('ngn')
    expect(calls[0].url).toMatch(/^https:\/\/pro-api\.coingecko\.com\/api\/v3\//)
    expect((calls[0].init?.headers as Record<string, string>)['x-cg-pro-api-key']).toBe('k1')
  })

  it('uses the demo header for Demo keys', async () => {
    const { f, calls } = fakeFetch(cgRoutes())
    await new CoinGecko({ apiKey: 'k2', keyType: 'demo', fetch: f }).fiatRate('ngn')
    expect(calls[0].url).toMatch(/^https:\/\/api\.coingecko\.com/)
    expect((calls[0].init?.headers as Record<string, string>)['x-cg-demo-api-key']).toBe('k2')
  })

  it('works keyless with no key header', async () => {
    const { f, calls } = fakeFetch(cgRoutes())
    await new CoinGecko({ fetch: f }).fiatRate('ngn')
    const h = calls[0].init?.headers as Record<string, string>
    expect(h['x-cg-pro-api-key']).toBeUndefined()
    expect(h['x-cg-demo-api-key']).toBeUndefined()
  })

  it('lists only stocks that have a Solana mint, with mints attached', async () => {
    const { f } = fakeFetch(cgRoutes())
    const stocks = await new CoinGecko({ fetch: f }).listStocks()
    expect(stocks.map((s) => s.id)).toEqual([SPY.id, GLD.id])
    expect(stocks[0]).toMatchObject({ symbol: 'SPYX', mint: SPY.mint, priceUsd: 733 })
    expect(stocks[1].volume24h).toBe(0)
  })

  it('caches within the TTL and refetches after it', async () => {
    let t = 0
    const { f, calls } = fakeFetch(cgRoutes())
    const cg = new CoinGecko({ fetch: f, now: () => t })
    await cg.fiatRate('ngn')
    await cg.fiatRate('ngn')
    expect(calls).toHaveLength(1)
    t += 11 * 60_000
    await cg.fiatRate('ngn')
    expect(calls).toHaveLength(2)
  })

  it('serves stale data when rate-limited', async () => {
    let t = 0
    let limited = false
    const ok = fakeFetch(cgRoutes())
    const f = (async (u: string | URL | Request, i?: RequestInit) =>
      limited ? new Response('{}', { status: 429 }) : ok.f(u, i)) as typeof fetch
    const cg = new CoinGecko({ fetch: f, now: () => t })
    expect(await cg.fiatRate('ngn')).toBe(1450.5)
    limited = true
    t += 60 * 60_000
    expect(await cg.fiatRate('ngn')).toBe(1450.5)
  })

  it('throws on errors with no cached copy', async () => {
    const f = (async () => new Response('{}', { status: 500 })) as typeof fetch
    await expect(new CoinGecko({ fetch: f }).fiatRate('ngn')).rejects.toBeInstanceOf(CoinGeckoError)
  })

  it('backs off and retries when rate-limited with nothing cached', async () => {
    let n = 0
    const waits: number[] = []
    const ok = fakeFetch(cgRoutes())
    const f = (async (u: string | URL | Request, i?: RequestInit) =>
      ++n <= 2 ? new Response('{}', { status: 429 }) : ok.f(u, i)) as typeof fetch
    const cg = new CoinGecko({ fetch: f, sleep: async (ms) => void waits.push(ms) })
    expect(await cg.fiatRate('ngn')).toBe(1450.5)
    expect(waits).toEqual([2000, 4000])
  })

  it('honours Retry-After', async () => {
    let n = 0
    const waits: number[] = []
    const ok = fakeFetch(cgRoutes())
    const f = (async (u: string | URL | Request, i?: RequestInit) =>
      ++n === 1 ? new Response('{}', { status: 429, headers: { 'retry-after': '7' } }) : ok.f(u, i)) as typeof fetch
    await new CoinGecko({ fetch: f, sleep: async (ms) => void waits.push(ms) }).fiatRate('ngn')
    expect(waits).toEqual([7000])
  })

  it('gives up after the retry budget', async () => {
    const f = (async () => new Response('{}', { status: 429 })) as typeof fetch
    const cg = new CoinGecko({ fetch: f, retries: 2, sleep: async () => {} })
    await expect(cg.fiatRate('ngn')).rejects.toMatchObject({ status: 429 })
  })

  it('returns spot price with CoinGecko update time in ms', async () => {
    const { f } = fakeFetch(cgRoutes({ spot: 729.5, updatedAtSec: 1_765_000_000 }))
    const s = await new CoinGecko({ fetch: f }).spot([SPY.id])
    expect(s.get(SPY.id)).toEqual({ usd: 729.5, updatedAtMs: 1_765_000_000_000 })
  })

  it('priceAt picks the last point at or before the moment', async () => {
    const { f } = fakeFetch(cgRoutes({ close: 736.2 }))
    const p = await new CoinGecko({ fetch: f }).priceAt(SPY.id, Date.parse('2026-12-04T21:00:00Z'))
    expect(p).toBe(736.2)
  })

  it('priceAt returns null with no data', async () => {
    const { f } = fakeFetch([{ match: /range/, body: { prices: [] } }])
    expect(await new CoinGecko({ fetch: f }).priceAt(SPY.id, 0)).toBeNull()
  })

  it('rejects bad currency codes before calling CoinGecko', async () => {
    const { f, calls } = fakeFetch(cgRoutes())
    await expect(new CoinGecko({ fetch: f }).fiatRate('ng n')).rejects.toThrow(/Bad currency/)
    expect(calls).toHaveLength(0)
  })

  it('errors when CoinGecko has no rate for a currency', async () => {
    const { f } = fakeFetch(cgRoutes())
    await expect(new CoinGecko({ fetch: f }).fiatRate('xyz')).rejects.toThrow(/no XYZ rate/)
  })
})
