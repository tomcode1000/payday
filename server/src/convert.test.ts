import { describe, expect, it } from 'vitest'
import { CoinGecko } from './coingecko'
import { combinedTermsHash, CONVERT_MAX_ACCOUNTS, CONVERT_SLIPPAGE_BPS, ConvertError, planConversion } from './convert'
import { Jupiter, USDC_MINT } from './jupiter'
import { BONK, exactOutRoute, fakeFetch, tokenPriceRoute, WSOL } from './test-helpers'

const NOW = Date.parse('2026-12-07T15:00:00Z')
const fresh = Math.floor((NOW - 60_000) / 1000)
const $500 = 500_000_000n

function deps(o: { prices?: Record<string, number>; updatedAtSec?: number; inAmount?: string; maxIn?: string; outAmount?: string; impact?: string; decimals?: number } = {}) {
  const cg = fakeFetch([tokenPriceRoute(o.prices ?? { [WSOL]: 200 }, o.updatedAtSec ?? fresh)])
  const jup = fakeFetch([exactOutRoute({ inAmount: o.inAmount ?? '2510000000', maxIn: o.maxIn ?? '2535100000', outAmount: o.outAmount, impact: o.impact })])
  return {
    d: { cg: new CoinGecko({ fetch: cg.f, now: () => NOW }), jup: new Jupiter(jup.f), decimalsOf: async () => o.decimals ?? 9, now: () => NOW },
    cgCalls: cg.calls,
    jupCalls: jup.calls,
  }
}

describe('planConversion (mainnet)', () => {
  it('quotes exactly the payment out, checks it against CoinGecko and hashes the terms', async () => {
    const { d, jupCalls, cgCalls } = deps()
    const c = await planConversion(d, 'mainnet', WSOL, $500)
    expect(c).toMatchObject({ symbol: 'SOL', decimals: 9, inAmount: 2_510_000_000n, maxIn: 2_535_100_000n, priceUsd: 200, usdcOut: $500 })
    expect(c.result.ok).toBe(true)
    expect(c.termsHash).toMatch(/^[0-9a-f]{64}$/)
    expect(jupCalls[0].url).toContain(`inputMint=${WSOL}`)
    expect(jupCalls[0].url).toContain(`outputMint=${USDC_MINT}`)
    expect(jupCalls[0].url).toContain('amount=500000000')
    expect(jupCalls[0].url).toContain('swapMode=ExactOut')
    expect(jupCalls[0].url).toContain(`slippageBps=${CONVERT_SLIPPAGE_BPS}`)
    expect(jupCalls[0].url).toContain(`maxAccounts=${CONVERT_MAX_ACCOUNTS}`)
    expect(cgCalls[0].url).toContain('/simple/token_price/solana?contract_addresses=')
  })
  it('passes a smaller route size when asked (to fit one transaction)', async () => {
    const { d, jupCalls } = deps()
    await planConversion(d, 'mainnet', WSOL, $500, 12)
    expect(jupCalls[0].url).toContain('maxAccounts=12')
  })
  it('flags a rate more than 2% over CoinGecko', async () => {
    const { d } = deps({ inAmount: '2600000000', maxIn: '2650000000' })
    const c = await planConversion(d, 'mainnet', WSOL, $500)
    expect(c.result.ok).toBe(false)
  })
  it('flags a token CoinGecko does not price', async () => {
    const { d } = deps({ prices: {} })
    const c = await planConversion(d, 'mainnet', BONK, $500)
    expect(c.result.ok).toBe(false)
    expect(c.priceUsd).toBeNull()
  })
  it('flags a stale CoinGecko price', async () => {
    const { d } = deps({ updatedAtSec: fresh - 3600 })
    expect((await planConversion(d, 'mainnet', WSOL, $500)).result.ok).toBe(false)
  })
  it('refuses a route that delivers less than the payment', async () => {
    const { d } = deps({ outAmount: '499000000' })
    await expect(planConversion(d, 'mainnet', WSOL, $500)).rejects.toBeInstanceOf(ConvertError)
  })
  it('refuses to "convert" USDC', async () => {
    const { d } = deps()
    await expect(planConversion(d, 'mainnet', USDC_MINT, $500)).rejects.toThrow(/USDC already/)
  })
  it('the same terms give the same hash; different terms do not', async () => {
    const a = await planConversion(deps().d, 'mainnet', WSOL, $500)
    const b = await planConversion(deps().d, 'mainnet', WSOL, $500)
    const c = await planConversion(deps({ inAmount: '2520000000' }).d, 'mainnet', WSOL, $500)
    expect(a.termsHash).toBe(b.termsHash)
    expect(a.termsHash).not.toBe(c.termsHash)
  })
})

describe('planConversion (test mode)', () => {
  it('prices devnet SOL at CoinGecko’s live SOL price, no swap', async () => {
    const { d, jupCalls } = deps({ prices: { [WSOL]: 250 } })
    const c = await planConversion(d, 'devnet', WSOL, $500)
    expect(c).toMatchObject({ symbol: 'SOL', decimals: 9, inAmount: 2_000_000_000n, maxIn: 2_000_000_000n, quote: undefined })
    expect(c.result.ok).toBe(true)
    expect(jupCalls).toHaveLength(0)
  })
  it('only SOL in test mode', async () => {
    await expect(planConversion(deps().d, 'devnet', BONK, $500)).rejects.toThrow(/devnet SOL/)
  })
  it('needs a SOL price', async () => {
    await expect(planConversion(deps({ prices: {} }).d, 'devnet', WSOL, $500)).rejects.toThrow(/no SOL price/)
  })
})

describe('combinedTermsHash', () => {
  it('binds the invest memo and the conversion terms together', () => {
    const h = combinedTermsHash('payday:auto:v1:aa', 'bb')
    expect(h).toMatch(/^[0-9a-f]{64}$/)
    expect(h).toBe(combinedTermsHash('payday:auto:v1:aa', 'bb'))
    expect(h).not.toBe(combinedTermsHash('payday:auto:v1:aa', 'bc'))
    expect(h).not.toBe(combinedTermsHash('payday:auto:skip:wait', 'bb'))
  })
})
