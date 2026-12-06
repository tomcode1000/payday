// Pure analysis for the offline evals (no network). Inputs are CoinGecko
// price series: [timestampMs, priceUsd][].

import { marketStatus } from '../src/core/market-hours'

export type Series = [number, number][]

/** Last price at or before `t` (series sorted by time). */
export function priceAtOrBefore(series: Series, t: number): number | null {
  let lo = 0
  let hi = series.length - 1
  let best = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (series[mid][0] <= t) {
      best = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return best < 0 ? null : series[best][1]
}

export interface ClosedHour {
  t: number
  price: number
  lastClose: number
  /** price / lastClose - 1 */
  premium: number
  /** First price once the market has reopened, if inside the series. */
  reopenPrice: number | null
}

/** Every closed-market point that has a known last close. */
export function closedHours(series: Series): ClosedHour[] {
  const out: ClosedHour[] = []
  for (let i = 0; i < series.length; i++) {
    const [t, price] = series[i]
    const m = marketStatus(t)
    if (m.phase !== 'closed') continue
    const lastClose = priceAtOrBefore(series, m.lastCloseMs)
    if (lastClose == null || lastClose <= 0) continue
    let reopenPrice: number | null = null
    for (let j = i + 1; j < series.length; j++) {
      if (marketStatus(series[j][0]).phase === 'open') {
        reopenPrice = series[j][1]
        break
      }
    }
    out.push({ t, price, lastClose, premium: price / lastClose - 1, reopenPrice })
  }
  return out
}

export interface WaitRuleStats {
  closedHours: number
  flagged: number
  flaggedShare: number
  meanPremiumWhenFlagged: number | null
  /** Mean of (buy now - buy at reopen) / buy now, over flagged hours with a known reopen. */
  meanSavingFromWaiting: number | null
  /** Share of flagged hours where waiting for the reopen was cheaper. */
  waitingWasCheaper: number | null
  worstPremium: number | null
}

export function waitRuleStats(hours: ClosedHour[], threshold: number): WaitRuleStats {
  const flagged = hours.filter((h) => h.premium > threshold)
  const withReopen = flagged.filter((h) => h.reopenPrice != null)
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
  return {
    closedHours: hours.length,
    flagged: flagged.length,
    flaggedShare: hours.length ? flagged.length / hours.length : 0,
    meanPremiumWhenFlagged: mean(flagged.map((h) => h.premium)),
    meanSavingFromWaiting: mean(withReopen.map((h) => (h.price - (h.reopenPrice as number)) / h.price)),
    waitingWasCheaper: withReopen.length ? withReopen.filter((h) => (h.reopenPrice as number) < h.price).length / withReopen.length : null,
    worstPremium: hours.length ? Math.max(...hours.map((h) => h.premium)) : null,
  }
}

export interface HabitResult {
  payments: number
  totalPaidUsd: number
  savedUsd: number
  stockUnits: number
  endValueUsd: number
  gainUsd: number
  gainPct: number
}

/**
 * The Payday habit: on each payday, put `percent` of a `paymentUsd` payment
 * into the stock at that day's price; value everything at the end.
 */
export function habitBacktest(series: Series, paydays: number[], paymentUsd: number, percent: number): HabitResult {
  let units = 0
  let saved = 0
  let n = 0
  for (const d of paydays) {
    const p = priceAtOrBefore(series, d)
    if (p == null || p <= 0) continue
    const amt = paymentUsd * percent
    units += amt / p
    saved += amt
    n++
  }
  const last = series.length ? series[series.length - 1][1] : 0
  const end = units * last
  return {
    payments: n,
    totalPaidUsd: n * paymentUsd,
    savedUsd: saved,
    stockUnits: units,
    endValueUsd: end,
    gainUsd: end - saved,
    gainPct: saved ? end / saved - 1 : 0,
  }
}

/** Every 14 days from `start` up to `end` (ms). */
export function fortnightly(start: number, end: number): number[] {
  const out: number[] = []
  for (let t = start; t <= end; t += 14 * 86_400_000) out.push(t)
  return out
}
