import { describe, expect, it } from 'vitest'
import { formatLocal, fromBaseUnits, toBaseUnits } from './money'

describe('toBaseUnits', () => {
  it('whole numbers', () => expect(toBaseUnits('50', 6)).toBe(50_000_000n))
  it('decimals', () => expect(toBaseUnits('12.5', 6)).toBe(12_500_000n))
  it('max precision', () => expect(toBaseUnits('0.000001', 6)).toBe(1n))
  it('trims spaces', () => expect(toBaseUnits(' 3 ', 6)).toBe(3_000_000n))
  it('rejects too many decimals', () => expect(() => toBaseUnits('0.0000001', 6)).toThrow(/decimal places/))
  it('rejects negatives', () => expect(() => toBaseUnits('-1', 6)).toThrow(/Not an amount/))
  it('rejects junk', () => {
    for (const bad of ['', 'abc', '1e6', '1.', '.5', '1,000']) expect(() => toBaseUnits(bad, 6)).toThrow()
  })
  it('8-decimal stock tokens', () => expect(toBaseUnits('0.06816494', 8)).toBe(6_816_494n))
})

describe('fromBaseUnits', () => {
  it('drops trailing zeros', () => expect(fromBaseUnits(12_500_000n, 6)).toBe('12.5'))
  it('whole numbers', () => expect(fromBaseUnits(50_000_000n, 6)).toBe('50'))
  it('tiny amounts', () => expect(fromBaseUnits(1n, 6)).toBe('0.000001'))
  it('negative', () => expect(fromBaseUnits(-1_500_000n, 6)).toBe('-1.5'))
  it('round-trips', () => {
    for (const s of ['0', '1', '0.1', '123.456789', '99999999.000001']) expect(fromBaseUnits(toBaseUnits(s, 6), 6)).toBe(s)
  })
})

describe('formatLocal', () => {
  it('formats naira from a USD amount and rate', () => {
    expect(formatLocal(50, 1500, 'ngn')).toMatch(/75,000/)
    expect(formatLocal(50, 1500, 'ngn')).toMatch(/NGN|₦/)
  })
  it('keeps cents under 1000', () => expect(formatLocal(12.345, 1, 'usd')).toBe('$12.35'))
  it('falls back for unknown currency codes', () => expect(formatLocal(2, 1, 'btcx')).toBe('2.00 BTCX'))
})
