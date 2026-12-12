// Home-screen widget: what it shows, from a small snapshot the app keeps on the phone.
// Plain functions so the widget's words are tested like everything else.

import { formatLocal } from './money'

export interface WidgetSnapshot {
  owner: string
  cluster: 'mainnet' | 'devnet'
  stockId: string
  bps: number
  currency: string
  /** Units of `currency` per USD when the snapshot was taken. */
  perUsd: number
  savedUsd: number
  skippedUsd: number
  /** When the newest payment arrived, or null if none yet. */
  lastPaymentAtMs: number | null
  updatedAtMs: number
}

export interface WidgetView {
  state: 'connect' | 'ready'
  title: string
  invested: string
  skipped: string
  footer: string
  testMode: boolean
}

/** "just now", "5m ago", "3h ago", "2d ago". */
export function ago(thenMs: number, nowMs: number): string {
  const m = Math.max(0, Math.floor((nowMs - thenMs) / 60_000))
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

/** What a hidden amount shows: tap the numbers on the widget to hide or show them. */
export const HIDDEN = '****'

export function widgetView(s: WidgetSnapshot | null, nowMs: number, hidden = false): WidgetView {
  if (!s) {
    return { state: 'connect', title: 'Payday', invested: 'Get paid.', skipped: 'Already invested.', footer: 'Tap to connect your wallet', testMode: false }
  }
  const rate = s.currency === 'usd' ? 1 : s.perUsd
  const money = (usd: number) => formatLocal(usd, rate, s.currency)
  return {
    state: 'ready',
    title: s.cluster === 'devnet' ? 'Payday · Test mode' : 'Payday',
    invested: `${hidden ? HIDDEN : money(s.savedUsd)} invested`,
    skipped: hidden ? `${HIDDEN} skipped · tap to show` : s.skippedUsd > 0 ? `${money(s.skippedUsd)} skipped` : 'Nothing skipped',
    footer: s.lastPaymentAtMs ? `Last payday ${ago(s.lastPaymentAtMs, nowMs)}` : 'Share your link to get paid',
    testMode: s.cluster === 'devnet',
  }
}

/** Build a snapshot from the ledger the app (or the widget's own refresh) just read. */
export function snapshotFrom(
  base: Pick<WidgetSnapshot, 'owner' | 'cluster' | 'stockId' | 'bps' | 'currency' | 'perUsd'>,
  ledger: { items: { atMs: number }[]; totals: { savedUsd: number; skippedUsd: number } },
  nowMs: number,
): WidgetSnapshot {
  const last = ledger.items.reduce<number | null>((m, i) => (m == null || i.atMs > m ? i.atMs : m), null)
  return { ...base, savedUsd: ledger.totals.savedUsd, skippedUsd: ledger.totals.skippedUsd, lastPaymentAtMs: last, updatedAtMs: nowMs }
}

/** Read a stored snapshot; anything malformed counts as none. */
export function parseSnapshot(raw: string | undefined | null): WidgetSnapshot | null {
  if (!raw) return null
  try {
    const s = JSON.parse(raw) as WidgetSnapshot
    const ok =
      typeof s.owner === 'string' &&
      (s.cluster === 'mainnet' || s.cluster === 'devnet') &&
      typeof s.stockId === 'string' &&
      Number.isFinite(s.bps) &&
      typeof s.currency === 'string' &&
      Number.isFinite(s.perUsd) &&
      Number.isFinite(s.savedUsd) &&
      Number.isFinite(s.skippedUsd)
    return ok ? s : null
  } catch {
    return null
  }
}

/** The ledger request the widget makes to refresh itself (public data, no sign-in). */
export function ledgerPath(s: WidgetSnapshot): string {
  return `/ledger?owner=${s.owner}&cluster=${s.cluster}&stockId=${encodeURIComponent(s.stockId)}&bps=${s.bps}`
}
