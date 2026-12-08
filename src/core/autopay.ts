// Auto-invest links (Payday v2). The freelancer shares a Solana Pay
// transaction-request link. When the client pays through it, Payday's server
// builds one transaction: most of the payment lands as USDC, and the saved
// share is swapped into a stock token delivered straight to the freelancer's
// wallet, only if the fair-price check passes at that second. Otherwise the
// whole payment lands as USDC and the normal "invest?" notification follows.
//
// All amounts are integer base units (bigint).

export type Cluster = 'mainnet' | 'devnet'

export class AutopayError extends Error {}

/** Smallest share worth swapping (0.50 USDC): below this, fees and rounding beat the point. */
export const MIN_INVEST = 500_000n
/** Largest payment an auto-invest link accepts (10,000 USDC), matching the server's cap. */
export const MAX_PAYMENT = 10_000n * 1_000_000n

export interface Split {
  /** USDC (base units) swapped into the stock. 0n = no investing this time. */
  invest: bigint
  /** USDC (base units) that lands as USDC. */
  keep: bigint
}

/** invest + keep always equals total exactly. */
export function splitPayment(total: bigint, percentBps: number): Split {
  if (total <= 0n) throw new AutopayError('Amount must be positive.')
  if (total > MAX_PAYMENT) throw new AutopayError('Amount too large.')
  if (!Number.isInteger(percentBps) || percentBps < 0 || percentBps > 10_000) {
    throw new AutopayError('Percent must be between 0% and 100%.')
  }
  const invest = (total * BigInt(percentBps)) / 10_000n
  if (invest < MIN_INVEST) return { invest: 0n, keep: total }
  return { invest, keep: total - invest }
}

export interface AutopayLink {
  server: string
  owner: string
  cluster: Cluster
  /** Decimal USDC, e.g. "500" or "12.5". Required: a transaction request can't ask the payer for an amount. */
  amount: string
  /** Optional payment-page id, so the page can show "Paid" once this payment lands. */
  invoice?: string
  /** Optional token mint the client pays with (converted to USDC in the same transaction). Omitted = USDC. */
  pay?: string
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const AMOUNT = /^\d+(\.\d{1,6})?$/
const INVOICE = /^[1-9A-HJ-NP-Za-km-z]{10,16}$/

/** The HTTPS endpoint a wallet calls (GET for label, POST for the transaction). */
export function autopayEndpoint(l: AutopayLink): string {
  if (!/^https:\/\/[^/?#]+/.test(l.server)) throw new AutopayError('Server must be an https URL.')
  if (!BASE58.test(l.owner)) throw new AutopayError('Recipient must be a Solana address.')
  if (l.cluster !== 'mainnet' && l.cluster !== 'devnet') throw new AutopayError('Bad cluster.')
  if (!AMOUNT.test(l.amount) || Number(l.amount) <= 0) throw new AutopayError('Amount must be a positive number.')
  if (l.invoice != null && !INVOICE.test(l.invoice)) throw new AutopayError('Bad invoice id.')
  if (l.pay != null && !BASE58.test(l.pay)) throw new AutopayError('Bad payment token.')
  const base = l.server.replace(/\/+$/, '')
  return `${base}/pay?to=${l.owner}&amount=${l.amount}&cluster=${l.cluster}${l.invoice ? `&invoice=${l.invoice}` : ''}${l.pay ? `&pay=${l.pay}` : ''}`
}

/** Solana Pay transaction request URL: `solana:` + the URL-encoded endpoint (the spec requires encoding when it has a query). */
export function autopayLink(l: AutopayLink): string {
  return `solana:${encodeURIComponent(autopayEndpoint(l))}`
}

export function parseAutopayLink(url: string): AutopayLink {
  if (!url.startsWith('solana:')) throw new AutopayError('Not a Solana Pay link.')
  let endpoint: URL
  try {
    endpoint = new URL(decodeURIComponent(url.slice('solana:'.length)))
  } catch {
    throw new AutopayError('Not a transaction request link.')
  }
  if (endpoint.protocol !== 'https:' || endpoint.pathname.replace(/\/+$/, '').split('/').pop() !== 'pay') {
    throw new AutopayError('Not a Payday link.')
  }
  const out: AutopayLink = {
    server: `${endpoint.origin}${endpoint.pathname.replace(/\/pay\/?$/, '')}`,
    owner: endpoint.searchParams.get('to') ?? '',
    cluster: (endpoint.searchParams.get('cluster') ?? '') as Cluster,
    amount: endpoint.searchParams.get('amount') ?? '',
  }
  const invoice = endpoint.searchParams.get('invoice')
  if (invoice != null) out.invoice = invoice
  const pay = endpoint.searchParams.get('pay')
  if (pay != null) out.pay = pay
  autopayEndpoint(out) // validates
  return out
}

/** Memo written into every link payment, so the decision can be read back on-chain. */
export function autopayMemo(d: { invested: boolean; termsHash?: string; reason?: string }): string {
  if (d.invested) {
    if (!d.termsHash || !/^[0-9a-f]{64}$/.test(d.termsHash)) throw new AutopayError('An invested payment needs its terms hash.')
    return `payday:auto:v1:${d.termsHash}`
  }
  const reason = (d.reason ?? 'not-invested').replace(/[^a-z0-9-]/gi, '-').slice(0, 40).toLowerCase()
  return `payday:auto:skip:${reason}`
}
