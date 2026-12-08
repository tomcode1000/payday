// Pay with any token: plan the conversion of the client's token into the exact
// USDC payment, checked against CoinGecko's price for that token.
//
//   mainnet: Jupiter ExactOut quote (token -> exactly the payment in USDC)
//   devnet : test mode has no swap venue, so devnet SOL converts at CoinGecko's live SOL price

import { createHash } from 'node:crypto'
import { checkConversion, lamportsFor, symbolOf, WSOL_MINT, type ConversionResult } from '../../src/core/pay-with'
import type { CoinGecko } from './coingecko'
import { USDC_MINT, type Jupiter, type JupiterQuote } from './jupiter'
import type { Cluster } from './store'

export class ConvertError extends Error {}

export interface ConversionPlan {
  cluster: Cluster
  mint: string
  symbol: string
  decimals: number
  usdcOut: bigint
  /** Token the client is quoted to spend, and the most they can spend (slippage included). */
  inAmount: bigint
  maxIn: bigint
  priceUsd: number | null
  result: ConversionResult
  /** Mainnet only: the ExactOut quote the swap is built from. */
  quote?: JupiterQuote
  /** sha256 of the checked terms; written into the payment's memo. */
  termsHash: string
  checkedAtMs: number
}

export interface ConvertDeps {
  cg: Pick<CoinGecko, 'tokenPrices'>
  jup: Pick<Jupiter, 'quote'>
  decimalsOf: (mint: string) => Promise<number>
  now?: () => number
}

/** Slippage on the conversion: the client signs for at most this much over the quote. */
export const CONVERT_SLIPPAGE_BPS = 100
/** Keeps the conversion route small enough to share one transaction with the invest swap. */
export const CONVERT_MAX_ACCOUNTS = 20

export function conversionTermsHash(t: { mint: string; usdcOut: string; inAmount: string; maxIn: string; priceUsd: number | null; ok: boolean; at: number }) {
  return createHash('sha256').update(JSON.stringify(t)).digest('hex')
}

export async function planConversion(deps: ConvertDeps, cluster: Cluster, mint: string, usdcOut: bigint, maxAccounts = CONVERT_MAX_ACCOUNTS): Promise<ConversionPlan> {
  const now = (deps.now ?? Date.now)()
  if (mint === USDC_MINT) throw new ConvertError('This is USDC already: use the plain link.')
  let inAmount: bigint
  let maxIn: bigint
  let decimals: number
  let impact = 0
  let quote: JupiterQuote | undefined
  const prices = deps.cg.tokenPrices([mint])
  if (cluster === 'devnet') {
    if (mint !== WSOL_MINT) throw new ConvertError('In test mode a link can be paid with devnet SOL or test USDC.')
    const sol = (await prices).get(WSOL_MINT)
    if (!sol) throw new ConvertError('CoinGecko has no SOL price right now.')
    decimals = 9
    inAmount = maxIn = lamportsFor(usdcOut, sol.usd)
  } else {
    const [q, d] = await Promise.all([
      deps.jup.quote(mint, USDC_MINT, usdcOut, CONVERT_SLIPPAGE_BPS, { exactOut: true, maxAccounts }),
      deps.decimalsOf(mint),
    ])
    if (BigInt(q.outAmount) < usdcOut) throw new ConvertError('No route delivers the full payment for this token.')
    quote = q
    decimals = d
    inAmount = BigInt(q.inAmount)
    maxIn = BigInt(q.otherAmountThreshold)
    impact = Number(q.priceImpactPct) || 0
  }
  const spot = (await prices).get(mint) ?? null
  const result = checkConversion({ usdcOut, inAmount, maxIn, decimals, priceImpact: impact, priceUsd: spot?.usd ?? null, updatedAtMs: spot?.updatedAtMs ?? null, nowMs: now })
  return {
    cluster,
    mint,
    symbol: symbolOf(mint),
    decimals,
    usdcOut,
    inAmount,
    maxIn,
    priceUsd: spot?.usd ?? null,
    result,
    quote,
    termsHash: conversionTermsHash({ mint, usdcOut: usdcOut.toString(), inAmount: inAmount.toString(), maxIn: maxIn.toString(), priceUsd: spot?.usd ?? null, ok: result.ok, at: now }),
    checkedAtMs: now,
  }
}

/** One hash over the link payment's own memo (invest terms) and the conversion terms. */
export function combinedTermsHash(paymentMemo: string, conversionTermsHash: string): string {
  return createHash('sha256').update(`${paymentMemo}|${conversionTermsHash}`).digest('hex')
}
