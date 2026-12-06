// Solana Pay transfer requests (https://docs.solanapay.com/spec), used by
// the "Get paid" screen: the payer scans the QR code (or taps by NFC) and
// their wallet fills in recipient, amount and token.

export interface TransferRequest {
  recipient: string
  /** Decimal amount as a string, e.g. "50" or "12.5". Optional: the payer can type it. */
  amount?: string
  /** SPL token mint; omit for SOL. */
  splToken?: string
  label?: string
  message?: string
  memo?: string
  /** Unique reference keys so the payment can be found on-chain. */
  references?: string[]
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

export function buildTransferRequest(r: TransferRequest): string {
  if (!BASE58.test(r.recipient)) throw new Error('Recipient must be a Solana address.')
  if (r.splToken && !BASE58.test(r.splToken)) throw new Error('Token must be a mint address.')
  const params: string[] = []
  if (r.amount != null && r.amount !== '') {
    if (!/^\d+(\.\d+)?$/.test(r.amount) || Number(r.amount) <= 0) throw new Error('Amount must be a positive number.')
    params.push(`amount=${r.amount}`)
  }
  if (r.splToken) params.push(`spl-token=${r.splToken}`)
  for (const ref of r.references ?? []) {
    if (!BASE58.test(ref)) throw new Error('Reference must be a base58 key.')
    params.push(`reference=${ref}`)
  }
  if (r.label) params.push(`label=${encodeURIComponent(r.label)}`)
  if (r.message) params.push(`message=${encodeURIComponent(r.message)}`)
  if (r.memo) params.push(`memo=${encodeURIComponent(r.memo)}`)
  return `solana:${r.recipient}${params.length ? '?' + params.join('&') : ''}`
}

export function parseTransferRequest(url: string): TransferRequest {
  const m = /^solana:([1-9A-HJ-NP-Za-km-z]{32,44})(?:\?(.*))?$/.exec(url.trim())
  if (!m) throw new Error('Not a Solana Pay transfer request.')
  const out: TransferRequest = { recipient: m[1] }
  for (const part of (m[2] ?? '').split('&').filter(Boolean)) {
    const [k, v = ''] = part.split('=')
    const val = decodeURIComponent(v)
    if (k === 'amount') out.amount = val
    else if (k === 'spl-token') out.splToken = val
    else if (k === 'reference') (out.references ??= []).push(val)
    else if (k === 'label') out.label = val
    else if (k === 'message') out.message = val
    else if (k === 'memo') out.memo = val
  }
  return out
}
