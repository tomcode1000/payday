// The fair-price check: before every buy, compare what the swap would really
// cost (the Jupiter quote) with CoinGecko's market price for the same stock
// token, and with its price at the last real US market close.

import type { MarketStatus } from './market-hours'

export interface FairPriceInput {
  /** USDC paid, in base units (6 decimals). */
  usdcIn: bigint
  /** Stock tokens received, in base units. */
  stockOut: bigint
  stockDecimals: number
  /** Jupiter's price impact, as a fraction (0.01 = 1%). */
  priceImpact: number
  /** CoinGecko price in USD, and when CoinGecko last updated it (ms). */
  spotUsd: number | null
  spotUpdatedAtMs: number | null
  /** CoinGecko price at the last regular-session close, if known. */
  closeUsd: number | null
  market: MarketStatus
  nowMs: number
}

export interface FairPriceLimits {
  /** Max premium of the quote over CoinGecko's price. */
  maxSpotPremium: number
  /**
   * Moves since the last close bigger than this are explained to the user
   * while the US market is shut. Information only: our 90-day eval
   * (docs/eval.md) found waiting for the reopen was cheaper only 42.5% of the
   * time and cost 1.9% more on average, so Payday does not hold buys back.
   */
  closedMoveNote: number
  /** Max Jupiter price impact before we refuse. */
  maxImpact: number
  /** CoinGecko data older than this is not trusted. */
  maxStaleMs: number
  /** A gap this big to any known real price means the pool itself is broken. */
  brokenPoolGap: number
}

export const DEFAULT_LIMITS: FairPriceLimits = {
  maxSpotPremium: 0.01,
  closedMoveNote: 0.015,
  maxImpact: 0.02,
  maxStaleMs: 10 * 60_000,
  brokenPoolGap: 0.25,
}

/**
 * The price guard each user can set: the most Payday may pay above CoinGecko's price. The advised
 * default is 1% (DEFAULT_LIMITS.maxSpotPremium); users can go stricter, or accept up to 3%.
 */
export const DEFAULT_PREMIUM_BPS = 100
export const MAX_PREMIUM_BPS = 300
export const MIN_PREMIUM_BPS = 10
export const PREMIUM_CHOICES_BPS = [25, 50, 100, 200, 300] as const

/** Any input becomes a guard between 0.1% and 3%; missing or invalid means the advised 1%. */
export function premiumLimitBps(bps: unknown): number {
  const n = Math.round(Number(bps))
  if (bps == null || !Number.isFinite(n)) return DEFAULT_PREMIUM_BPS
  return Math.min(MAX_PREMIUM_BPS, Math.max(MIN_PREMIUM_BPS, n))
}

/** The fair-price limits with the user's price guard applied. */
export function limitsFor(maxPremiumBps?: unknown): FairPriceLimits {
  return { ...DEFAULT_LIMITS, maxSpotPremium: premiumLimitBps(maxPremiumBps) / 10_000 }
}

export type Verdict = 'buy' | 'wait' | 'block'

export interface FairPriceResult {
  verdict: Verdict
  /** USD per whole stock token you would actually pay. */
  effectiveUsd: number
  /** Effective price vs CoinGecko price (0.008 = you pay 0.8% more). */
  premiumVsSpot: number | null
  /** Effective price vs the last close; only set while the market is closed. */
  premiumVsClose: number | null
  /** The market's own move since the last close (CoinGecko price vs close); closed market + fresh price only. */
  marketMoveSinceClose: number | null
  reasons: string[]
}

const pct = (x: number) => `${(x * 100).toFixed(2)}%`

export function checkFairPrice(input: FairPriceInput, limits: FairPriceLimits = DEFAULT_LIMITS): FairPriceResult {
  const reasons: string[] = []
  let verdict: Verdict = 'buy'
  const raise = (v: Verdict) => {
    const rank = { buy: 0, wait: 1, block: 2 }
    if (rank[v] > rank[verdict]) verdict = v
  }

  if (input.usdcIn <= 0n || input.stockOut <= 0n) {
    return { verdict: 'block', effectiveUsd: 0, premiumVsSpot: null, premiumVsClose: null, marketMoveSinceClose: null, reasons: ['Empty quote.'] }
  }

  const effectiveUsd = Number(input.usdcIn) / 1e6 / (Number(input.stockOut) / 10 ** input.stockDecimals)

  let premiumVsSpot: number | null = null
  if (input.spotUsd == null || input.spotUsd <= 0 || input.spotUpdatedAtMs == null) {
    raise('block')
    reasons.push('No CoinGecko price for this stock, so the price cannot be checked.')
  } else if (input.nowMs - input.spotUpdatedAtMs > limits.maxStaleMs) {
    raise('block')
    reasons.push(`CoinGecko price is ${Math.round((input.nowMs - input.spotUpdatedAtMs) / 60_000)} min old; not trusting it.`)
  } else {
    premiumVsSpot = effectiveUsd / input.spotUsd - 1
    if (premiumVsSpot > limits.maxSpotPremium) {
      raise('wait')
      reasons.push(`You would pay ${pct(premiumVsSpot)} above CoinGecko's price.`)
    }
  }

  if (input.priceImpact > limits.maxImpact) {
    raise('block')
    reasons.push(`This buy moves the pool price by ${pct(input.priceImpact)}; try a smaller amount.`)
  }

  const closed = input.market.phase === 'closed' && input.closeUsd != null && input.closeUsd > 0
  const premiumVsClose = closed ? effectiveUsd / (input.closeUsd as number) - 1 : null

  // Broken pool: compare against any real price we have, even a stale one or
  // the last close. A gap this large is never a fair price.
  const refs = [input.spotUsd, input.closeUsd].filter((x): x is number => x != null && x > 0)
  const worst = refs.length ? Math.max(...refs.map((r) => effectiveUsd / r - 1)) : null
  const broken = worst != null && worst > limits.brokenPoolGap
  if (broken) {
    raise('block')
    reasons.unshift(`This pool's price is broken: ${pct(worst as number)} above the real price. Don't buy here.`)
  }

  // The market's own move while the US market is shut: CoinGecko's fresh price
  // vs the last close. The quote is not used here, so a pool markup is never
  // mistaken for a market move.
  let marketMoveSinceClose: number | null = null
  if (closed && premiumVsSpot != null && input.spotUsd != null) {
    marketMoveSinceClose = input.spotUsd / (input.closeUsd as number) - 1
    if (!broken && Math.abs(marketMoveSinceClose) > limits.closedMoveNote) {
      const since = input.market.reason === 'weekend' ? "Friday's close" : 'the last close'
      const dir = marketMoveSinceClose > 0 ? 'up' : 'down'
      reasons.push(`US market is shut; this stock is ${dir} ${pct(Math.abs(marketMoveSinceClose))} since ${since}. That is the market moving, not a markup.`)
    }
  }

  if (verdict === 'buy') reasons.push('Price is in line with the market.')
  return { verdict, effectiveUsd, premiumVsSpot, premiumVsClose, marketMoveSinceClose, reasons }
}
