import { describe, expect, it } from 'vitest'
import { checkFairPrice, DEFAULT_LIMITS, DEFAULT_PREMIUM_BPS, limitsFor, MAX_PREMIUM_BPS, PREMIUM_CHOICES_BPS, premiumLimitBps, type FairPriceInput } from './fair-price'
import type { MarketStatus } from './market-hours'

const NOW = Date.parse('2026-12-07T15:00:00Z')
const OPEN: MarketStatus = { phase: 'open', reason: null, lastCloseMs: NOW - 18 * 3600_000 }
const WEEKEND: MarketStatus = { phase: 'closed', reason: 'weekend', lastCloseMs: NOW - 40 * 3600_000 }

// $50 for 0.0682 SPYx (8 decimals) ~ $733.14 per share
const base: FairPriceInput = {
  usdcIn: 50_000_000n,
  stockOut: 6_820_000n,
  stockDecimals: 8,
  priceImpact: 0.0001,
  spotUsd: 733,
  spotUpdatedAtMs: NOW - 60_000,
  closeUsd: 735,
  market: OPEN,
  nowMs: NOW,
}

describe('price guard (user setting)', () => {
  it('defaults to the advised 1% and never goes past 3%', () => {
    expect(premiumLimitBps(50)).toBe(50)
    expect(premiumLimitBps(250)).toBe(250)
    expect(premiumLimitBps(500)).toBe(300)
    expect(MAX_PREMIUM_BPS).toBe(300)
    expect(premiumLimitBps(1)).toBe(10)
    expect(premiumLimitBps(-40)).toBe(10)
    for (const x of [undefined, null, 'lots', NaN, Infinity]) expect(premiumLimitBps(x)).toBe(DEFAULT_PREMIUM_BPS)
    expect(DEFAULT_PREMIUM_BPS / 10_000).toBe(DEFAULT_LIMITS.maxSpotPremium)
    expect(Math.max(...PREMIUM_CHOICES_BPS)).toBe(MAX_PREMIUM_BPS)
    expect(PREMIUM_CHOICES_BPS).toContain(DEFAULT_PREMIUM_BPS)
  })
  it('a stricter guard waits on a markup the default would buy', () => {
    const half = { ...base, spotUsd: 730 } // you would pay ~0.43% above CoinGecko
    expect(checkFairPrice(half, limitsFor(100)).verdict).toBe('buy')
    expect(checkFairPrice(half, limitsFor(25)).verdict).toBe('wait')
  })
  it('a looser guard (up to 3%) buys a ~1.8% markup; asking for more is capped at 3%', () => {
    const high = { ...base, spotUsd: 720 } // you would pay ~1.8% above CoinGecko
    expect(checkFairPrice(high).verdict).toBe('wait')
    expect(checkFairPrice(high, limitsFor(200)).verdict).toBe('buy')
    expect(checkFairPrice({ ...base, spotUsd: 705 }, limitsFor(1000)).verdict).toBe('wait') // ~4% stays a wait
  })
  it('only changes the markup limit, not the other safety limits', () => {
    expect({ ...limitsFor(25), maxSpotPremium: 0 }).toEqual({ ...DEFAULT_LIMITS, maxSpotPremium: 0 })
  })
})

describe('checkFairPrice', () => {
  it('computes the effective price per whole token', () => {
    const r = checkFairPrice(base)
    expect(r.effectiveUsd).toBeCloseTo(733.137, 2)
  })

  it('buys when the quote matches the market', () => {
    const r = checkFairPrice(base)
    expect(r.verdict).toBe('buy')
    expect(r.premiumVsSpot).toBeCloseTo(0.000187, 5)
    expect(r.premiumVsClose).toBeNull() // market open: close is irrelevant
  })

  it('waits when the quote is more than 1% over CoinGecko', () => {
    const r = checkFairPrice({ ...base, spotUsd: 720 })
    expect(r.verdict).toBe('wait')
    expect(r.reasons.join(' ')).toMatch(/above CoinGecko/)
  })

  it('exactly at the limit still buys', () => {
    const spot = 733.137 / (1 + DEFAULT_LIMITS.maxSpotPremium) + 0.001
    expect(checkFairPrice({ ...base, spotUsd: spot }).verdict).toBe('buy')
  })

  it('a discount to CoinGecko is fine', () => {
    expect(checkFairPrice({ ...base, spotUsd: 760 }).verdict).toBe('buy')
  })

  it('a weekend move since the close is explained but does not hold the buy back (eval: waiting loses on average)', () => {
    const r = checkFairPrice({ ...base, market: WEEKEND, spotUsd: 733, closeUsd: 715 })
    expect(r.verdict).toBe('buy')
    expect(r.premiumVsClose).toBeCloseTo(0.0254, 3)
    expect(r.reasons.join(' ')).toMatch(/up 2.52% since Friday's close/)
    expect(r.reasons.join(' ')).toMatch(/not a markup/)
  })

  it('explains a weekend drop too', () => {
    const r = checkFairPrice({ ...base, market: WEEKEND, closeUsd: 760 })
    expect(r.reasons.join(' ')).toMatch(/down 3.55%/)
  })

  it('small moves since the close are not mentioned', () => {
    const r = checkFairPrice({ ...base, market: WEEKEND, closeUsd: 732 })
    expect(r.reasons).toEqual(['Price is in line with the market.'])
  })

  it('buys on the weekend when the price is below the last close', () => {
    const r = checkFairPrice({ ...base, market: WEEKEND, closeUsd: 750 })
    expect(r.verdict).toBe('buy')
    expect(r.premiumVsClose!).toBeLessThan(0)
  })

  it('weekend with no known close falls back to the spot check only', () => {
    const r = checkFairPrice({ ...base, market: WEEKEND, closeUsd: null })
    expect(r.verdict).toBe('buy')
    expect(r.premiumVsClose).toBeNull()
  })

  it('overnight closures name the last close, not Friday', () => {
    const r = checkFairPrice({ ...base, market: { ...WEEKEND, reason: 'overnight' }, closeUsd: 700 })
    expect(r.reasons.join(' ')).toMatch(/since the last close/)
  })

  it('blocks when CoinGecko has no price', () => {
    const r = checkFairPrice({ ...base, spotUsd: null })
    expect(r.verdict).toBe('block')
    expect(r.premiumVsSpot).toBeNull()
  })

  it('blocks on a zero price', () => {
    expect(checkFairPrice({ ...base, spotUsd: 0 }).verdict).toBe('block')
  })

  it('blocks on stale CoinGecko data', () => {
    const r = checkFairPrice({ ...base, spotUpdatedAtMs: NOW - 30 * 60_000 })
    expect(r.verdict).toBe('block')
    expect(r.reasons.join(' ')).toMatch(/30 min old/)
  })

  it('blocks when the buy moves the pool too much', () => {
    const r = checkFairPrice({ ...base, priceImpact: 0.05 })
    expect(r.verdict).toBe('block')
    expect(r.reasons.join(' ')).toMatch(/smaller amount/)
  })

  it('block beats wait when both apply', () => {
    const r = checkFairPrice({ ...base, spotUsd: 700, priceImpact: 0.05 })
    expect(r.verdict).toBe('block')
    expect(r.reasons).toHaveLength(2)
  })

  it('blocks an empty quote', () => {
    expect(checkFairPrice({ ...base, stockOut: 0n }).verdict).toBe('block')
    expect(checkFairPrice({ ...base, usdcIn: 0n }).verdict).toBe('block')
  })

  it('respects custom limits', () => {
    const strict = { ...DEFAULT_LIMITS, maxSpotPremium: 0.0001 }
    expect(checkFairPrice({ ...base, spotUsd: 732 }, strict).verdict).toBe('wait')
  })

  it('blocks a broken pool even when CoinGecko data is stale (live SNDKX case, 2026-12-06)', () => {
    const r = checkFairPrice({
      ...base,
      usdcIn: 50_000_000n,
      stockOut: 5_935_421n, // $50 -> 0.0594 tokens = $842.40 each
      spotUsd: 98.43,
      spotUpdatedAtMs: NOW - 314 * 60_000,
      closeUsd: 102.1975,
      market: WEEKEND,
    })
    expect(r.verdict).toBe('block')
    expect(r.reasons[0]).toMatch(/pool's price is broken/)
    // A broken pool is never described as "the market moving" (bug found in the 25-stock live run).
    expect(r.reasons.join(' ')).not.toMatch(/market moving/)
  })

  it('the market-move note uses CoinGecko vs the close, not the quote (STRCX: 12% markup, market flat)', () => {
    const r = checkFairPrice({ ...base, usdcIn: 50_000_000n, stockOut: 50_638_000n, spotUsd: 87.95, closeUsd: 87.1, market: WEEKEND })
    expect(r.verdict).toBe('wait')
    expect(r.marketMoveSinceClose!).toBeCloseTo(0.0098, 3)
    expect(r.reasons.join(' ')).not.toMatch(/market moving/)
  })

  it('no market-move note when the CoinGecko price is stale', () => {
    const r = checkFairPrice({ ...base, market: WEEKEND, closeUsd: 600, spotUpdatedAtMs: NOW - 3600_000 })
    expect(r.marketMoveSinceClose).toBeNull()
    expect(r.reasons.join(' ')).not.toMatch(/market moving/)
  })

  it('blocks a broken pool while the market is open', () => {
    const r = checkFairPrice({ ...base, spotUsd: 500 })
    expect(r.verdict).toBe('block')
    expect(r.reasons[0]).toMatch(/broken: 46.6/)
  })

  it('a big premium over CoinGecko under the broken-pool gap is a wait (live STRCX case, 12.9%)', () => {
    const r = checkFairPrice({ ...base, usdcIn: 50_000_000n, stockOut: 50_338_000n, stockDecimals: 8, spotUsd: 87.97, closeUsd: 87.103, market: WEEKEND })
    expect(r.verdict).toBe('wait')
    expect(r.premiumVsSpot!).toBeCloseTo(0.129, 2)
  })

  it('reproduces the live Sunday quote from 2026-12-06 (0.83% over CoinGecko: under the 1% limit)', () => {
    const r = checkFairPrice({
      ...base,
      usdcIn: 50_000_000n,
      stockOut: 6_816_494n,
      spotUsd: 727.46,
      closeUsd: null,
      market: WEEKEND,
    })
    expect(r.premiumVsSpot!).toBeCloseTo(0.0083, 3)
    expect(r.verdict).toBe('buy')
  })
})
