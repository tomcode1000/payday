import { describe, expect, it } from 'vitest'
import { parseSaveParams, paymentAlertText, pct, percentForAction, saveFromPayment, verdictCopy } from './app-logic'

describe('paymentAlertText', () => {
  it('says how much came in and what saving means', () => {
    expect(paymentAlertText(500_000_000n, 1000, 'SPYx')).toEqual({ title: 'You got paid $500', body: 'Invest 10% ($50) in SPYx? Payday checks the price first.' })
  })
  it('keeps cents when there are any', () => {
    expect(paymentAlertText(123_450_000n, 2000, 'NVDAx').body).toBe('Invest 20% ($24.69) in NVDAx? Payday checks the price first.')
  })
})

describe('percentForAction', () => {
  it('maps the notification buttons', () => {
    expect(percentForAction('save10', 3000)).toBe(1000)
    expect(percentForAction('save20', 3000)).toBe(2000)
    expect(percentForAction('later', 3000)).toBeNull()
  })
  it('tapping the body uses the saved rule', () => {
    expect(percentForAction('expo.modules.notifications.actions.DEFAULT', 3000)).toBe(3000)
  })
})

describe('saveFromPayment', () => {
  it('takes the percent and rounds down', () => {
    expect(saveFromPayment(500_000_000n, 1000)).toBe(50_000_000n)
    expect(saveFromPayment(1n, 1000)).toBe(0n)
    expect(saveFromPayment(333n, 3333)).toBe(110n)
  })
  it('zero or negative payment saves nothing', () => {
    expect(saveFromPayment(0n, 1000)).toBe(0n)
    expect(saveFromPayment(-5n, 1000)).toBe(0n)
  })
  it('rejects bad percents', () => {
    for (const bps of [0, -1, 10_001, 1.5]) expect(() => saveFromPayment(100n, bps)).toThrow()
  })
  it('100% saves all of it', () => expect(saveFromPayment(123n, 10_000)).toBe(123n))
})

describe('parseSaveParams', () => {
  it('reads good params', () => expect(parseSaveParams({ payment: '500000000', bps: '2000' }, 1000)).toEqual({ payment: 500_000_000n, bps: 2000 }))
  it('falls back on bad bps', () => {
    for (const bps of ['0', 'x', '20000', '1.5', undefined]) expect(parseSaveParams({ bps }, 1000).bps).toBe(1000)
  })
  it('ignores bad payments', () => {
    for (const payment of ['', '0', '-5', '1.5', 'abc', '9'.repeat(16), undefined]) expect(parseSaveParams({ payment }, 1000).payment).toBeNull()
  })
})

describe('verdictCopy', () => {
  it('buy has a buy button', () => expect(verdictCopy('buy', 'SPYx', '50.00')).toEqual({ title: 'Fair price', action: 'Buy $50.00 of SPYx', tone: 'success' }))
  it('wait lets the user override', () => expect(verdictCopy('wait', 'SPYx', '5').action).toBe('Buy anyway'))
  it('block has no button', () => expect(verdictCopy('block', 'SNDKx', '5')).toMatchObject({ action: null, tone: 'danger' }))
})

describe('pct', () => {
  it('formats fractions', () => {
    expect(pct(0.0123)).toBe('+1.23%')
    expect(pct(-0.004)).toBe('-0.40%')
    expect(pct(0)).toBe('+0.00%')
  })
  it('unknown is a dash', () => {
    expect(pct(null)).toBe('—')
    expect(pct(Number.NaN)).toBe('—')
  })
})
