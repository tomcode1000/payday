// Ties CoinGecko, Jupiter and the fair-price rules together for one buy.

import { createHash } from 'node:crypto'
import { checkFairPrice, limitsFor, type FairPriceResult } from '../../src/core/fair-price'
import { marketStatus, type MarketStatus } from '../../src/core/market-hours'
import type { CoinGecko, Stock } from './coingecko'
import { routeLabel, USDC_MINT, type Jupiter, type JupiterQuote } from './jupiter'

export interface CheckResult extends FairPriceResult {
  stock: Pick<Stock, 'id' | 'symbol' | 'name' | 'mint'>
  usdcIn: string
  stockOut: string
  stockDecimals: number
  spotUsd: number | null
  closeUsd: number | null
  market: MarketStatus
  route: string
  quote: JupiterQuote
  /** sha256 of the terms the user is agreeing to; written into the buy's memo. */
  termsHash: string
  checkedAtMs: number
}

export interface CheckDeps {
  cg: CoinGecko
  jup: Jupiter
  decimalsOf: (mint: string) => Promise<number>
  now?: () => number
}

export class CheckError extends Error {}

export function termsHash(t: { stockId: string; usdcIn: string; minOut: string; spotUsd: number | null; verdict: string; at: number }) {
  return createHash('sha256').update(JSON.stringify(t)).digest('hex')
}

/** maxPremiumBps: the user's price guard (1% by default, never above 3%). */
export async function runCheck(deps: CheckDeps, stockId: string, usdcIn: bigint, maxPremiumBps?: unknown): Promise<CheckResult> {
  const now = (deps.now ?? Date.now)()
  const stocks = await deps.cg.listStocks()
  const stock = stocks.find((s) => s.id === stockId)
  if (!stock) throw new CheckError(`Unknown stock: ${stockId}`)

  const market = marketStatus(now)
  const [quote, spots, decimals, closeUsd] = await Promise.all([
    deps.jup.quote(USDC_MINT, stock.mint, usdcIn),
    deps.cg.spot([stock.id]),
    deps.decimalsOf(stock.mint),
    market.phase === 'closed' ? deps.cg.priceAt(stock.id, market.lastCloseMs).catch(() => null) : Promise.resolve(null),
  ])
  const spot = spots.get(stock.id) ?? null

  const result = checkFairPrice({
    usdcIn,
    stockOut: BigInt(quote.outAmount),
    stockDecimals: decimals,
    priceImpact: Number(quote.priceImpactPct) || 0,
    spotUsd: spot?.usd ?? null,
    spotUpdatedAtMs: spot?.updatedAtMs ?? null,
    closeUsd,
    market,
    nowMs: now,
  }, limitsFor(maxPremiumBps))

  return {
    ...result,
    stock: { id: stock.id, symbol: stock.symbol, name: stock.name, mint: stock.mint },
    usdcIn: usdcIn.toString(),
    stockOut: quote.outAmount,
    stockDecimals: decimals,
    spotUsd: spot?.usd ?? null,
    closeUsd,
    market,
    route: routeLabel(quote),
    quote,
    termsHash: termsHash({
      stockId: stock.id,
      usdcIn: usdcIn.toString(),
      minOut: quote.otherAmountThreshold,
      spotUsd: spot?.usd ?? null,
      verdict: result.verdict,
      at: now,
    }),
    checkedAtMs: now,
  }
}
