// Pay with any token (Payday v2.1). The client pays a Payday link with whatever
// Solana token they hold: SOL, BONK, JUP, or any other token CoinGecko prices.
// In the same transaction it is converted to exactly the USDC amount the
// freelancer asked for, and the usual split follows (most as USDC, the saved
// share into a stock).
//
// Before converting, the swap price is checked against CoinGecko's price for
// that token, so the client is never charged a bad rate without knowing it.

/** Wrapped-SOL mint; a link with `pay=` this mint means "pay with SOL". */
export const WSOL_MINT = 'So11111111111111111111111111111111111111112'

export interface PayToken {
  symbol: string
  mint: string
}

/** Quick picks on the payment page. Any other Solana token CoinGecko prices is accepted too. */
export const PAY_TOKENS: PayToken[] = [
  { symbol: 'SOL', mint: WSOL_MINT },
  { symbol: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' },
  { symbol: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
  { symbol: 'WIF', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm' },
  { symbol: 'JTO', mint: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL' },
]

/** Tokens a devnet (test mode) link can be paid with: devnet SOL, free from any faucet. */
export const DEVNET_PAY_TOKENS: PayToken[] = [{ symbol: 'SOL', mint: WSOL_MINT }]

export function symbolOf(mint: string): string {
  return PAY_TOKENS.find((t) => t.mint === mint)?.symbol ?? `${mint.slice(0, 4)}…`
}

export interface ConversionLimits {
  /** Most the client may pay over CoinGecko's price for the token (0.02 = 2%). */
  maxPremium: number
  /** Most price impact the conversion swap may have. */
  maxImpact: number
  /** CoinGecko data older than this is not trusted. */
  maxStaleMs: number
  /** A gap this big either way means the price data or the pool is broken. */
  brokenGap: number
}

export const CONVERSION_LIMITS: ConversionLimits = {
  maxPremium: 0.02,
  maxImpact: 0.02,
  maxStaleMs: 10 * 60_000,
  brokenGap: 0.25,
}

export interface ConversionInput {
  /** USDC (base units, 6 decimals) the conversion must produce: the whole payment. */
  usdcOut: bigint
  /** Token the client is quoted to spend (base units), and the most they can spend after slippage. */
  inAmount: bigint
  maxIn: bigint
  decimals: number
  /** Jupiter price impact as a fraction; 0 when there is no swap (test mode). */
  priceImpact: number
  /** CoinGecko's USD price for the token, and when CoinGecko last updated it. */
  priceUsd: number | null
  updatedAtMs: number | null
  nowMs: number
}

export interface ConversionResult {
  ok: boolean
  /** What the client pays at CoinGecko's price, in USD, at the quoted and the worst-case amount. */
  costUsd: number | null
  maxCostUsd: number | null
  /** Quoted cost vs the payment (0.012 = the client pays 1.2% more than CoinGecko's price says). */
  premium: number | null
  reasons: string[]
}

const pct = (x: number) => `${(x * 100).toFixed(2)}%`

/** Is converting this token into the payment fair to the client right now? */
export function checkConversion(i: ConversionInput, limits: ConversionLimits = CONVERSION_LIMITS): ConversionResult {
  const reasons: string[] = []
  if (i.usdcOut <= 0n || i.inAmount <= 0n || i.maxIn < i.inAmount) {
    return { ok: false, costUsd: null, maxCostUsd: null, premium: null, reasons: ['Bad conversion quote.'] }
  }
  if (i.priceUsd == null || !(i.priceUsd > 0) || i.updatedAtMs == null) {
    return { ok: false, costUsd: null, maxCostUsd: null, premium: null, reasons: ['CoinGecko has no price for this token, so Payday cannot check the rate.'] }
  }
  const units = (v: bigint) => Number(v) / 10 ** i.decimals
  const usd = Number(i.usdcOut) / 1e6
  const costUsd = units(i.inAmount) * i.priceUsd
  const maxCostUsd = units(i.maxIn) * i.priceUsd
  const premium = costUsd / usd - 1
  if (i.nowMs - i.updatedAtMs > limits.maxStaleMs) reasons.push('CoinGecko price for this token is stale.')
  if (Math.abs(premium) >= limits.brokenGap) reasons.push(`The swap rate is ${pct(premium)} off CoinGecko's price: something is broken.`)
  else if (premium > limits.maxPremium) reasons.push(`Converting would cost ${pct(premium)} more than CoinGecko's price.`)
  if (i.priceImpact > limits.maxImpact) reasons.push(`Price impact ${pct(i.priceImpact)} is too high for this token.`)
  return { ok: reasons.length === 0, costUsd, maxCostUsd, premium, reasons: reasons.length ? reasons : [`Rate within ${pct(Math.max(premium, 0))} of CoinGecko's price.`] }
}

/**
 * Test mode has no swap venue, so devnet SOL converts at CoinGecko's live SOL price:
 * the lamports worth `usdcOut`, rounded up so the payment is always covered.
 */
export function lamportsFor(usdcOut: bigint, solPriceUsd: number): bigint {
  if (!(solPriceUsd > 0)) throw new Error('No SOL price.')
  const priceMicro = BigInt(Math.round(solPriceUsd * 1e6))
  return (usdcOut * 1_000_000_000n + priceMicro - 1n) / priceMicro
}

/** Memo for the conversion, so its checked terms can be read back on-chain. */
export function conversionMemo(termsHash: string): string {
  if (!/^[0-9a-f]{64}$/.test(termsHash)) throw new Error('Bad terms hash.')
  return `payday:paywith:v1:${termsHash}`
}

/** Display an amount of a token, trimmed to a sensible number of digits. */
export function formatTokenAmount(v: bigint, decimals: number): string {
  const n = Number(v) / 10 ** decimals
  if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 })
  if (n >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 4 })
  return n.toPrecision(4)
}
