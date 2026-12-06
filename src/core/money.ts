// Money formatting and unit conversion.

export const USDC_DECIMALS = 6

/** "12.5" -> 12500000n for 6 decimals. Rejects anything that is not a plain positive decimal. */
export function toBaseUnits(text: string, decimals: number): bigint {
  const s = text.trim()
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`Not an amount: "${text}"`)
  const [whole, frac = ''] = s.split('.')
  if (frac.length > decimals) throw new Error(`Too many decimal places (max ${decimals}).`)
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, '0') || '0')
}

/** 12500000n -> "12.5" for 6 decimals. */
export function fromBaseUnits(amount: bigint, decimals: number): string {
  const neg = amount < 0n
  const a = neg ? -amount : amount
  const base = 10n ** BigInt(decimals)
  const whole = a / base
  const frac = (a % base).toString().padStart(decimals, '0').replace(/0+$/, '')
  return `${neg ? '-' : ''}${whole}${frac ? '.' + frac : ''}`
}

/**
 * Format a USD amount in the user's own currency using a CoinGecko rate
 * (units of that currency per 1 USD).
 */
export function formatLocal(usd: number, ratePerUsd: number, currency: string, locale = 'en-US'): string {
  const value = usd * ratePerUsd
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currency.toUpperCase(),
      currencyDisplay: 'narrowSymbol',
      maximumFractionDigits: value >= 1000 ? 0 : 2,
    }).format(value)
  } catch {
    return `${value.toFixed(2)} ${currency.toUpperCase()}`
  }
}
