// Typed client for the Payday server. The app never calls CoinGecko directly:
// the API key stays on the server.

import { API_URL } from './config'
import type { Research } from '@/core/research'
import type { SeekerId } from '@/core/seeker'

export interface Stock {
  id: string
  symbol: string
  name: string
  image: string
  mint: string
  priceUsd: number
  change24h: number | null
}

export interface CheckResult {
  verdict: 'buy' | 'wait' | 'block'
  effectiveUsd: number
  premiumVsSpot: number | null
  marketMoveSinceClose: number | null
  reasons: string[]
  stock: { id: string; symbol: string; name: string; mint: string }
  usdcIn: string
  stockOut: string
  stockDecimals: number
  spotUsd: number | null
  closeUsd: number | null
  market: { phase: 'open' | 'closed'; reason: string | null }
  route: string
  termsHash: string
  attribution: string
}

export interface PaydayEvent {
  kind: 'payment' | 'save' | 'push'
  signature?: string
  amount?: string
  detail?: Record<string, unknown>
  atMs: number
}

export interface LedgerItem {
  signature: string
  atMs: number
  status: 'saved' | 'skipped'
  usd: number
  wouldBeUsd: number | null
  change: number | null
}

export interface Ledger {
  stockId: string
  priceNowUsd: number | null
  items: LedgerItem[]
  totals: { savedUsd: number; skippedUsd: number; wouldBeUsd: number; missedUsd: number }
  attribution: string
}

export interface LinkPreview {
  decision: 'invest' | 'off' | 'small' | 'wait' | 'block' | 'unavailable'
  total: string
  invest: string
  keep: string
  stockId: string
  reasons: string[]
  check: CheckResult | null
  attribution: string
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

// The wallet's session (see session.ts). Sent as a header, never a cookie.
let authToken: string | null = null
let onAuthLost: (() => void) | null = null
export function setAuthToken(t: string | null) {
  authToken = t
}
/** Called when the server refuses the session (expired, or signed in as another wallet). */
export function setOnAuthLost(fn: () => void) {
  onAuthLost = fn
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: Response
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (authToken) headers.authorization = `Bearer ${authToken}`
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(`Can't reach the Payday server at ${API_URL}.`, 0)
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (res.status === 401 && authToken) onAuthLost?.()
  if (!res.ok) throw new ApiError(data.error ?? `Server error ${res.status}`, res.status)
  return data
}

export const api = {
  health: () => call<{ ok: boolean; judgeMode: boolean }>('/health'),
  authNonce: (owner: string) => call<{ nonce: string; message: string }>('/auth/nonce', { owner }),
  authVerify: (owner: string, signature: string) => call<{ token: string; expiresAtMs: number }>('/auth/verify', { owner, signature }),
  seeker: (owner: string) => call<SeekerId>(`/seeker?owner=${encodeURIComponent(owner)}`),
  stocks: () => call<{ stocks: Stock[]; attribution: string }>('/stocks'),
  solPrice: () => call<{ usd: number }>('/price/sol'),
  rate: (currency: string) => call<{ currency: string; perUsd: number }>(`/rate?currency=${encodeURIComponent(currency)}`),
  forget: (owner: string) => call<{ deleted: Record<string, number> }>('/forget', { owner }),
  check: (stockId: string, usdc: string, maxPremiumBps?: number) => call<CheckResult>('/check', { stockId, usdc, maxPremiumBps }),
  swap: (owner: string, stockId: string, usdc: string, force = false, maxPremiumBps?: number) =>
    call<{ tx: string; check: CheckResult }>('/swap', { owner, stockId, usdc, force, maxPremiumBps }),
  register: (r: { owner: string; cluster: 'mainnet' | 'devnet'; pushToken: string | null; percentBps: number; currency: string; basket: { stockId: string; weightBps: number }[]; autoInvest?: boolean; maxPremiumBps?: number }) =>
    call<{ ok: true }>('/register', r),
  payPreview: (owner: string, cluster: 'mainnet' | 'devnet', usdc: string) =>
    call<LinkPreview>(`/pay/preview?to=${owner}&cluster=${cluster}&amount=${encodeURIComponent(usdc)}`),
  events: (owner: string, cluster: 'mainnet' | 'devnet') =>
    call<{ events: PaydayEvent[] }>(`/events?owner=${owner}&cluster=${cluster}`),
  saved: (s: { owner: string; cluster: 'mainnet' | 'devnet'; signature: string; usdc: string; stockId: string; termsHash: string; from?: string }) =>
    call<{ ok: true }>('/saved', s),
  ledger: (owner: string, cluster: 'mainnet' | 'devnet', stockId: string, bps: number) =>
    call<Ledger>(`/ledger?owner=${owner}&cluster=${cluster}&stockId=${encodeURIComponent(stockId)}&bps=${bps}`),
  /** Stock research: earned, borrowed or not rising, from CoinGecko prices. Fresh on every call. */
  research: (id: string) =>
    call<{ id: string; research: Research | null; priceUsd: number | null; priceAtMs: number | null; checkedAtMs: number; attribution: string }>(`/research?id=${encodeURIComponent(id)}`),
  history: (id: string, days: number) => call<{ id: string; days: number; prices: [number, number][] }>(`/history?id=${encodeURIComponent(id)}&days=${days}`),
  scan: (owner: string, cluster: 'mainnet' | 'devnet') => call<{ found: number }>('/scan', { owner, cluster }),
  judgeConfig: () =>
    call<{ testUsdcMint: string; testStocks: Record<string, string>; treasury: string; note: string }>('/judge/config'),
  judgePay: (owner: string, usdc = '500') => call<{ signature: string; amount: string }>('/judge/pay', { owner, usdc }),
  judgeBuy: (owner: string, stockId: string, usdc: string, force = false, maxPremiumBps?: number) =>
    call<{ tx: string; stockOut: string; check: CheckResult }>('/judge/buy', { owner, stockId, usdc, force, maxPremiumBps }),
  judgeLinkPay: (owner: string, usdc = '500', pay?: 'SOL') =>
    call<LinkPreview & { signature: string; stockOut: string; paidWith: { symbol: string; amount: string; decimals: number; priceUsd: number | null } | null }>(
      '/judge/link-pay',
      { owner, usdc, ...(pay ? { pay } : {}) },
    ),
  createInvoice: (owner: string, cluster: 'mainnet' | 'devnet', amount: string, note: string) =>
    call<{ id: string; url: string }>('/invoice', { owner, cluster, amount, note }),
  judgeSubmit: (tx: string) => call<{ signature: string }>('/judge/submit', { tx }),
}
