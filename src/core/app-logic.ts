// Pure decisions the app screens make, kept here so they are tested
// without a phone: which button was tapped, how much to save, and how to
// word the fair-price verdict.

export type Verdict = 'buy' | 'wait' | 'block'

/** Save percent (basis points) for a notification action; null means "Not now". */
export function percentForAction(action: string, fallbackBps: number): number | null {
  if (action === 'later') return null
  if (action === 'save10') return 1000
  if (action === 'save20') return 2000
  // Tapping the notification body uses the user's own rule.
  return fallbackBps
}

/** Amount to save from a payment (both USDC base units). Rounds down. */
export function saveFromPayment(payment: bigint, bps: number): bigint {
  if (!Number.isInteger(bps) || bps < 1 || bps > 10_000) throw new Error('Invest percent must be between 0.01% and 100%.')
  if (payment <= 0n) return 0n
  return (payment * BigInt(bps)) / 10_000n
}

/** Parse the save screen's route params. Bad input falls back to no amount. */
export function parseSaveParams(p: { payment?: string; bps?: string }, defaultBps: number): { payment: bigint | null; bps: number } {
  const bpsNum = Number(p.bps)
  const bps = Number.isInteger(bpsNum) && bpsNum >= 1 && bpsNum <= 10_000 ? bpsNum : defaultBps
  const payment = p.payment && /^\d{1,15}$/.test(p.payment) && p.payment !== '0' ? BigInt(p.payment) : null
  return { payment, bps }
}

export interface VerdictCopy {
  title: string
  action: string | null
  tone: 'success' | 'warning' | 'danger'
}

/** Words for the verdict card. A blocked buy has no action button. */
export function verdictCopy(verdict: Verdict, symbol: string, usd: string): VerdictCopy {
  if (verdict === 'buy') return { title: 'Fair price', action: `Buy $${usd} of ${symbol}`, tone: 'success' }
  if (verdict === 'wait') return { title: 'Price is high right now', action: `Buy anyway`, tone: 'warning' }
  return { title: 'Payday stopped this buy', action: null, tone: 'danger' }
}

/** "+1.23%" / "-0.40%" for a fraction; "—" when unknown. */
export function pct(x: number | null | undefined, digits = 2): string {
  if (x == null || !Number.isFinite(x)) return '—'
  return `${x >= 0 ? '+' : ''}${(x * 100).toFixed(digits)}%`
}

/** Words for the "You got paid" alert (payment amount in USDC base units). */
export function paymentAlertText(payment: bigint, bps: number, symbol: string): { title: string; body: string } {
  const save = saveFromPayment(payment, bps)
  const dollars = (b: bigint) => {
    const s = (Number(b) / 1e6).toFixed(2)
    return s.endsWith('.00') ? s.slice(0, -3) : s
  }
  return {
    title: `You got paid $${dollars(payment)}`,
    body: `Invest ${bps / 100}% ($${dollars(save)}) in ${symbol}? Payday checks the price first.`,
  }
}

export const PERCENT_CHOICES = [500, 1000, 2000, 3000] as const
export const CURRENCY_CHOICES = ['usd', 'ngn', 'kes', 'ghs', 'zar', 'inr', 'php', 'brl', 'eur', 'gbp'] as const
