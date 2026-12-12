import { describe, expect, it } from 'vitest'
import { ago, ledgerPath, parseSnapshot, snapshotFrom, widgetView, type WidgetSnapshot } from './widget'

const NOW = Date.parse('2026-12-09T18:00:00Z')
const snap: WidgetSnapshot = {
  owner: 'So11111111111111111111111111111111111111112',
  cluster: 'mainnet',
  stockId: 'sp500-xstock',
  bps: 1000,
  currency: 'usd',
  perUsd: 1,
  savedUsd: 214.5,
  skippedUsd: 58,
  lastPaymentAtMs: NOW - 2 * 86_400_000,
  updatedAtMs: NOW,
}

describe('home-screen widget', () => {
  it('shows invested, skipped and the last payday', () => {
    expect(widgetView(snap, NOW)).toEqual({
      state: 'ready',
      title: 'Payday',
      invested: '$214.50 invested',
      skipped: '$58.00 skipped',
      footer: 'Last payday 2d ago',
      testMode: false,
    })
  })

  it('shows local currency at the saved rate', () => {
    const v = widgetView({ ...snap, currency: 'ngn', perUsd: 1450, savedUsd: 100 }, NOW)
    expect(v.invested).toBe('₦145,000 invested')
  })

  it('asks to connect before there is any data', () => {
    const v = widgetView(null, NOW)
    expect(v.state).toBe('connect')
    expect(v.footer).toMatch(/connect/)
  })

  it('labels test mode, so test money never looks real', () => {
    const v = widgetView({ ...snap, cluster: 'devnet' }, NOW)
    expect(v.title).toBe('Payday · Test mode')
    expect(v.testMode).toBe(true)
  })

  it('hides the amounts for privacy when the numbers are tapped', () => {
    const v = widgetView(snap, NOW, true)
    expect(v.invested).toBe('**** invested')
    expect(v.skipped).toBe('**** skipped · tap to show')
    expect(JSON.stringify(v)).not.toMatch(/214|58/)
    expect(v.footer).toBe('Last payday 2d ago')
  })

  it('says nothing skipped and invites a first payment when empty', () => {
    const v = widgetView({ ...snap, skippedUsd: 0, lastPaymentAtMs: null }, NOW)
    expect(v.skipped).toBe('Nothing skipped')
    expect(v.footer).toBe('Share your link to get paid')
  })

  it('formats how long ago', () => {
    expect(ago(NOW - 10_000, NOW)).toBe('just now')
    expect(ago(NOW - 5 * 60_000, NOW)).toBe('5m ago')
    expect(ago(NOW - 3 * 3_600_000, NOW)).toBe('3h ago')
    expect(ago(NOW + 60_000, NOW)).toBe('just now')
  })

  it('builds a snapshot from a ledger, with the newest payment time', () => {
    const s = snapshotFrom(
      { owner: snap.owner, cluster: 'mainnet', stockId: snap.stockId, bps: 1000, currency: 'usd', perUsd: 1 },
      { items: [{ atMs: 5 }, { atMs: 9 }, { atMs: 7 }], totals: { savedUsd: 10, skippedUsd: 2 } },
      NOW,
    )
    expect(s).toMatchObject({ savedUsd: 10, skippedUsd: 2, lastPaymentAtMs: 9, updatedAtMs: NOW })
    expect(snapshotFrom(s, { items: [], totals: { savedUsd: 0, skippedUsd: 0 } }, NOW).lastPaymentAtMs).toBeNull()
  })

  it('treats a missing or broken stored snapshot as none', () => {
    expect(parseSnapshot(JSON.stringify(snap))).toEqual(snap)
    expect(parseSnapshot(undefined)).toBeNull()
    expect(parseSnapshot('{')).toBeNull()
    expect(parseSnapshot(JSON.stringify({ ...snap, cluster: 'other' }))).toBeNull()
    expect(parseSnapshot(JSON.stringify({ ...snap, savedUsd: 'lots' }))).toBeNull()
  })

  it('refreshes from the public ledger route', () => {
    expect(ledgerPath(snap)).toBe(`/ledger?owner=${snap.owner}&cluster=mainnet&stockId=sp500-xstock&bps=1000`)
  })
})
