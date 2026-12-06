import { describe, expect, it } from 'vitest'
import { CheckError, runCheck, termsHash } from './check'
import { CoinGecko } from './coingecko'
import { Jupiter, JupiterError, routeLabel } from './jupiter'
import { cgRoutes, fakeFetch, jupRoutes, SPY } from './test-helpers'

const MON_OPEN = Date.parse('2026-12-07T15:00:00Z')
const SUNDAY = Date.parse('2026-12-06T15:00:00Z')

function deps(opts: { now?: number; spot?: number; close?: number; out?: string; impact?: string; updatedAtSec?: number } = {}) {
  const now = opts.now ?? MON_OPEN
  const cgF = fakeFetch(cgRoutes({ spot: opts.spot, close: opts.close, updatedAtSec: opts.updatedAtSec ?? Math.floor((now - 60_000) / 1000) }))
  const jupF = fakeFetch(jupRoutes(opts.out, opts.impact))
  return {
    d: { cg: new CoinGecko({ fetch: cgF.f, now: () => now }), jup: new Jupiter(jupF.f), decimalsOf: async () => 8, now: () => now },
    cgCalls: cgF.calls,
    jupCalls: jupF.calls,
  }
}

describe('runCheck', () => {
  it('returns a buy verdict with the stock, route and terms hash', async () => {
    const { d } = deps()
    const r = await runCheck(d, SPY.id, 50_000_000n)
    expect(r.verdict).toBe('buy')
    expect(r.stock.mint).toBe(SPY.mint)
    expect(r.route).toBe('Byreal')
    expect(r.termsHash).toMatch(/^[0-9a-f]{64}$/)
    expect(r.market.phase).toBe('open')
    expect(r.closeUsd).toBeNull()
  })

  it('asks Jupiter for USDC -> the stock mint, for the exact amount', async () => {
    const { d, jupCalls } = deps()
    await runCheck(d, SPY.id, 50_000_000n)
    expect(jupCalls[0].url).toContain('inputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')
    expect(jupCalls[0].url).toContain(`outputMint=${SPY.mint}`)
    expect(jupCalls[0].url).toContain('amount=50000000')
  })

  it("on a weekend, fetches Friday's close and explains the move without blocking", async () => {
    const { d, cgCalls } = deps({ now: SUNDAY, spot: 733, close: 715 })
    const r = await runCheck(d, SPY.id, 50_000_000n)
    expect(cgCalls.some((c) => c.url.includes('/market_chart/range'))).toBe(true)
    expect(r.closeUsd).toBe(715)
    expect(r.verdict).toBe('buy')
    expect(r.reasons.join(' ')).toMatch(/since Friday's close/)
  })

  it('does not fetch the close while the market is open', async () => {
    const { d, cgCalls } = deps()
    await runCheck(d, SPY.id, 50_000_000n)
    expect(cgCalls.some((c) => c.url.includes('/market_chart/range'))).toBe(false)
  })

  it('blocks on stale CoinGecko data', async () => {
    const { d } = deps({ updatedAtSec: Math.floor((MON_OPEN - 3600_000) / 1000) })
    expect((await runCheck(d, SPY.id, 50_000_000n)).verdict).toBe('block')
  })

  it('blocks on high price impact', async () => {
    const { d } = deps({ impact: '0.08' })
    expect((await runCheck(d, SPY.id, 50_000_000n)).verdict).toBe('block')
  })

  it('rejects unknown stocks', async () => {
    const { d } = deps()
    await expect(runCheck(d, 'dogecoin', 1n)).rejects.toBeInstanceOf(CheckError)
  })

  it('terms hash changes when any term changes', () => {
    const t = { stockId: 'a', usdcIn: '1', minOut: '2', spotUsd: 3, verdict: 'buy', at: 4 }
    const h = termsHash(t)
    expect(termsHash({ ...t })).toBe(h)
    for (const k of Object.keys(t) as (keyof typeof t)[]) {
      expect(termsHash({ ...t, [k]: k === 'spotUsd' || k === 'at' ? 99 : 'x' })).not.toBe(h)
    }
  })
})

describe('Jupiter client', () => {
  it('rejects non-positive amounts', async () => {
    await expect(new Jupiter(fakeFetch([]).f).quote('a', 'b', 0n)).rejects.toBeInstanceOf(JupiterError)
  })
  it('surfaces Jupiter errors', async () => {
    const { f } = fakeFetch([{ match: /quote/, status: 400, body: { error: 'No routes found' } }])
    await expect(new Jupiter(f).quote('a', 'b', 1n)).rejects.toThrow('No routes found')
  })
  it('builds a swap for the user', async () => {
    const { f, calls } = fakeFetch(jupRoutes())
    const j = new Jupiter(f)
    const q = await j.quote('a', 'b', 1n)
    const s = await j.swapTransaction(q, 'Owner111')
    expect(s.tx).toBe('BASE64TX')
    expect(JSON.parse(String(calls[1].init?.body)).userPublicKey).toBe('Owner111')
  })
  it('surfaces swap failures', async () => {
    const { f } = fakeFetch([...jupRoutes().slice(0, 1), { match: /\/swap$/, status: 500, body: {} }])
    const j = new Jupiter(f)
    await expect(j.swapTransaction(await j.quote('a', 'b', 1n), 'o')).rejects.toThrow(/swap failed/)
  })
  it('labels routes', () => {
    expect(routeLabel({ routePlan: [{ swapInfo: { label: 'A' } }, { swapInfo: { label: 'B' } }] } as never)).toBe('A > B')
    expect(routeLabel({ routePlan: [] } as never)).toBe('unknown')
  })
})
