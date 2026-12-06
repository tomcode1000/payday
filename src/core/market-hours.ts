// US stock market (NYSE/Nasdaq) regular-session clock.
// xStocks trade on Solana 24/7, but the real shares behind them only trade
// in the regular session. Outside it, the on-chain price can drift away from
// the last real price; this module tells us when that is happening.

export type MarketPhase = 'open' | 'closed'

export interface MarketStatus {
  phase: MarketPhase
  /** Why the market is closed, if it is. */
  reason: 'session' | 'weekend' | 'holiday' | 'overnight' | null
  /** UTC ms of the most recent regular-session close at or before `now`. */
  lastCloseMs: number
}

// NYSE full-day holidays (source: nyse.com/markets/hours-calendars), ET dates.
export const NYSE_HOLIDAYS = new Set<string>([
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25',
  '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31',
  '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
])

// Early closes at 13:00 ET.
export const NYSE_EARLY_CLOSES = new Set<string>(['2026-11-27', '2026-12-24', '2027-11-26'])

const ET = 'America/New_York'
const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: ET,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short',
})

interface EtParts {
  y: number
  m: number
  d: number
  hh: number
  mm: number
  ss: number
  weekday: string
}

export function etParts(ms: number): EtParts {
  const p: Record<string, string> = {}
  for (const part of fmt.formatToParts(new Date(ms))) p[part.type] = part.value
  return {
    y: Number(p.year),
    m: Number(p.month),
    d: Number(p.day),
    hh: Number(p.hour),
    mm: Number(p.minute),
    ss: Number(p.second),
    weekday: p.weekday,
  }
}

/** Convert an ET wall-clock time to UTC ms (handles daylight saving). */
export function etWallToUtc(y: number, m: number, d: number, hh: number, mm: number): number {
  let guess = Date.UTC(y, m - 1, d, hh, mm) + 5 * 3600_000
  for (let i = 0; i < 3; i++) {
    const p = etParts(guess)
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm)
    const want = Date.UTC(y, m - 1, d, hh, mm)
    const diff = want - asUtc
    if (diff === 0) break
    guess += diff
  }
  return guess
}

const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`

export function isTradingDay(isoDate: string): boolean {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  if (dow === 0 || dow === 6) return false
  return !NYSE_HOLIDAYS.has(isoDate)
}

function sessionFor(isoDate: string): { openMs: number; closeMs: number } {
  const [y, m, d] = isoDate.split('-').map(Number)
  const closeHour = NYSE_EARLY_CLOSES.has(isoDate) ? 13 : 16
  return { openMs: etWallToUtc(y, m, d, 9, 30), closeMs: etWallToUtc(y, m, d, closeHour, 0) }
}

function shiftIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + days))
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())
}

export function marketStatus(nowMs: number): MarketStatus {
  const p = etParts(nowMs)
  const today = iso(p.y, p.m, p.d)

  // Most recent close at or before now.
  let lastCloseMs = 0
  for (let i = 0; i < 15; i++) {
    const day = shiftIso(today, -i)
    if (!isTradingDay(day)) continue
    const { closeMs } = sessionFor(day)
    if (closeMs <= nowMs) {
      lastCloseMs = closeMs
      break
    }
  }

  if (isTradingDay(today)) {
    const { openMs, closeMs } = sessionFor(today)
    if (nowMs >= openMs && nowMs < closeMs) return { phase: 'open', reason: null, lastCloseMs }
    return { phase: 'closed', reason: 'overnight', lastCloseMs }
  }
  const dow = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()
  return { phase: 'closed', reason: dow === 0 || dow === 6 ? 'weekend' : 'holiday', lastCloseMs }
}
