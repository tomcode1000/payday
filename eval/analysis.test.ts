import { describe, expect, it } from 'vitest'
import { closedHours, fortnightly, habitBacktest, priceAtOrBefore, waitRuleStats, type Series } from './analysis'

const H = 3600_000
const FRI_CLOSE = Date.parse('2026-12-04T21:00:00Z')
const MON_OPEN = Date.parse('2026-12-07T14:30:00Z')

describe('priceAtOrBefore', () => {
  const s: Series = [[10, 1], [20, 2], [30, 3]]
  it('exact hit', () => expect(priceAtOrBefore(s, 20)).toBe(2))
  it('between points takes the earlier', () => expect(priceAtOrBefore(s, 25)).toBe(2))
  it('before the series is null', () => expect(priceAtOrBefore(s, 5)).toBeNull())
  it('after the series takes the last', () => expect(priceAtOrBefore(s, 99)).toBe(3))
  it('empty series is null', () => expect(priceAtOrBefore([], 1)).toBeNull())
})

// Friday close at 100, weekend drifts to 103, Monday opens at 101.
const weekend: Series = [
  [FRI_CLOSE - H, 99],
  [FRI_CLOSE, 100],
  [FRI_CLOSE + 24 * H, 103], // Saturday
  [FRI_CLOSE + 48 * H, 102], // Sunday
  [MON_OPEN + H / 2, 101], // Monday, open
]

describe('closedHours', () => {
  const hours = closedHours(weekend)
  it('finds the closed points after Friday close', () => {
    expect(hours.map((h) => h.price)).toEqual([100, 103, 102])
  })
  it('measures the premium over the last close', () => {
    expect(hours[1].premium).toBeCloseTo(0.03, 6)
  })
  it('finds the reopen price', () => expect(hours[1].reopenPrice).toBe(101))
  it('skips open-market points', () => expect(closedHours([[MON_OPEN + H, 5]])).toEqual([]))
})

describe('waitRuleStats', () => {
  it('flags only premiums over the threshold and measures what waiting saved', () => {
    const s = waitRuleStats(closedHours(weekend), 0.015)
    expect(s.closedHours).toBe(3)
    expect(s.flagged).toBe(2) // 103 and 102
    expect(s.meanPremiumWhenFlagged).toBeCloseTo(0.025, 6)
    expect(s.waitingWasCheaper).toBe(1)
    expect(s.meanSavingFromWaiting).toBeCloseTo(((103 - 101) / 103 + (102 - 101) / 102) / 2, 6)
    expect(s.worstPremium).toBeCloseTo(0.03, 6)
  })
  it('reports when waiting would have cost more', () => {
    const up: Series = [...weekend.slice(0, 4), [MON_OPEN + H / 2, 110]]
    const s = waitRuleStats(closedHours(up), 0.015)
    expect(s.waitingWasCheaper).toBe(0)
    expect(s.meanSavingFromWaiting!).toBeLessThan(0)
  })
  it('handles no data', () => {
    expect(waitRuleStats([], 0.01)).toMatchObject({ closedHours: 0, flagged: 0, flaggedShare: 0, meanSavingFromWaiting: null, worstPremium: null })
  })
})

describe('habitBacktest', () => {
  const s: Series = [[0, 100], [10, 50], [20, 200]]
  it('buys at each payday price and values at the end', () => {
    const r = habitBacktest(s, [0, 10], 500, 0.1)
    expect(r.payments).toBe(2)
    expect(r.savedUsd).toBe(100)
    expect(r.stockUnits).toBeCloseTo(0.5 + 1, 9)
    expect(r.endValueUsd).toBeCloseTo(300, 9)
    expect(r.gainPct).toBeCloseTo(2, 9)
    expect(r.totalPaidUsd).toBe(1000)
  })
  it('skips paydays before the series starts', () => {
    expect(habitBacktest([[100, 1]], [0, 100], 10, 0.5).payments).toBe(1)
  })
  it('no paydays means nothing saved', () => {
    expect(habitBacktest(s, [], 500, 0.1)).toMatchObject({ payments: 0, savedUsd: 0, gainPct: 0 })
  })
})

describe('fortnightly', () => {
  it('steps 14 days inclusive', () => {
    const d = 86_400_000
    expect(fortnightly(0, 28 * d)).toEqual([0, 14 * d, 28 * d])
  })
})
