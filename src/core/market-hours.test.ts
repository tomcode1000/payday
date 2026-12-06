import { describe, expect, it } from 'vitest'
import { etWallToUtc, isTradingDay, marketStatus } from './market-hours'

const at = (isoUtc: string) => Date.parse(isoUtc)

describe('etWallToUtc', () => {
  it('converts winter (EST, UTC-5) times', () => {
    expect(new Date(etWallToUtc(2026, 12, 4, 16, 0)).toISOString()).toBe('2026-12-04T21:00:00.000Z')
  })
  it('converts summer (EDT, UTC-4) times', () => {
    expect(new Date(etWallToUtc(2026, 7, 6, 9, 30)).toISOString()).toBe('2026-07-06T13:30:00.000Z')
  })
  it('handles the day DST starts (2026-03-08)', () => {
    expect(new Date(etWallToUtc(2026, 3, 9, 9, 30)).toISOString()).toBe('2026-03-09T13:30:00.000Z')
    expect(new Date(etWallToUtc(2026, 3, 6, 16, 0)).toISOString()).toBe('2026-03-06T21:00:00.000Z')
  })
})

describe('isTradingDay', () => {
  it('weekdays are trading days', () => expect(isTradingDay('2026-12-07')).toBe(true))
  it('Saturday and Sunday are not', () => {
    expect(isTradingDay('2026-12-05')).toBe(false)
    expect(isTradingDay('2026-12-06')).toBe(false)
  })
  it('NYSE holidays are not', () => {
    expect(isTradingDay('2026-12-25')).toBe(false)
    expect(isTradingDay('2026-11-26')).toBe(false)
    expect(isTradingDay('2026-07-03')).toBe(false)
    expect(isTradingDay('2027-03-26')).toBe(false)
  })
})

describe('marketStatus', () => {
  it('open mid-session on a weekday', () => {
    const s = marketStatus(at('2026-12-07T15:00:00Z')) // Mon 10:00 ET
    expect(s.phase).toBe('open')
    expect(s.reason).toBeNull()
    expect(new Date(s.lastCloseMs).toISOString()).toBe('2026-12-04T21:00:00.000Z')
  })
  it('opens exactly at 9:30 ET', () => {
    expect(marketStatus(at('2026-12-07T14:30:00Z')).phase).toBe('open')
    expect(marketStatus(at('2026-12-07T14:29:59Z')).phase).toBe('closed')
  })
  it('closes exactly at 16:00 ET', () => {
    const s = marketStatus(at('2026-12-07T21:00:00Z'))
    expect(s.phase).toBe('closed')
    expect(s.reason).toBe('overnight')
    expect(new Date(s.lastCloseMs).toISOString()).toBe('2026-12-07T21:00:00.000Z')
  })
  it('closed on the weekend, anchored to Friday close', () => {
    const s = marketStatus(at('2026-12-06T12:00:00Z')) // Sunday
    expect(s).toMatchObject({ phase: 'closed', reason: 'weekend' })
    expect(new Date(s.lastCloseMs).toISOString()).toBe('2026-12-04T21:00:00.000Z')
  })
  it('closed on a weekday holiday, anchored to the previous trading day', () => {
    const s = marketStatus(at('2026-12-25T16:00:00Z')) // Christmas, Friday
    expect(s).toMatchObject({ phase: 'closed', reason: 'holiday' })
    expect(new Date(s.lastCloseMs).toISOString()).toBe('2026-12-24T18:00:00.000Z') // 13:00 ET early close
  })
  it('early close day shuts at 13:00 ET', () => {
    expect(marketStatus(at('2026-11-27T17:59:00Z')).phase).toBe('open')
    expect(marketStatus(at('2026-11-27T18:00:00Z')).phase).toBe('closed')
  })
  it('Monday pre-market still anchors to Friday close', () => {
    const s = marketStatus(at('2026-12-07T12:00:00Z')) // Mon 07:00 ET
    expect(s).toMatchObject({ phase: 'closed', reason: 'overnight' })
    expect(new Date(s.lastCloseMs).toISOString()).toBe('2026-12-04T21:00:00.000Z')
  })
  it('after Thanksgiving anchors across the holiday', () => {
    const s = marketStatus(at('2026-11-26T15:00:00Z')) // Thanksgiving
    expect(new Date(s.lastCloseMs).toISOString()).toBe('2026-11-25T21:00:00.000Z')
  })
  it('summer close uses EDT', () => {
    const s = marketStatus(at('2026-07-04T12:00:00Z')) // Saturday
    expect(new Date(s.lastCloseMs).toISOString()).toBe('2026-07-02T20:00:00.000Z') // Jul 3 is a holiday
  })
})
