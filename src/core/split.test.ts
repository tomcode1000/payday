import { describe, expect, it } from 'vitest'
import { allocate, amountToSave, RuleError, validateRule, type SaveRule } from './split'

const rule: SaveRule = {
  percentBps: 1000,
  minPayment: 5_000_000n,
  maxSave: null,
  basket: [{ stockId: 'sp500-xstock', weightBps: 10_000 }],
}

describe('amountToSave', () => {
  it('saves 10% of a $500 payment', () => expect(amountToSave(500_000_000n, rule)).toBe(50_000_000n))
  it('rounds down to the base unit', () => expect(amountToSave(333n * 1_000_000n + 7n, rule)).toBe(33_300_000n))
  it('ignores payments under the minimum', () => expect(amountToSave(4_999_999n, rule)).toBe(0n))
  it('saves on a payment exactly at the minimum', () => expect(amountToSave(5_000_000n, rule)).toBe(500_000n))
  it('ignores zero and negative amounts', () => {
    expect(amountToSave(0n, rule)).toBe(0n)
    expect(amountToSave(-10n, rule)).toBe(0n)
  })
  it('applies the cap', () => expect(amountToSave(10_000_000_000n, { ...rule, maxSave: 100_000_000n })).toBe(100_000_000n))
  it('100% saves the whole payment', () => expect(amountToSave(42_000_000n, { ...rule, percentBps: 10_000 })).toBe(42_000_000n))
  it('throws on an invalid rule', () => expect(() => amountToSave(1n, { ...rule, percentBps: 0 })).toThrow(RuleError))
})

describe('validateRule', () => {
  it('accepts a valid rule', () => expect(() => validateRule(rule)).not.toThrow())
  it('rejects percent over 100%', () => expect(() => validateRule({ ...rule, percentBps: 10_001 })).toThrow(/between/))
  it('rejects fractional basis points', () => expect(() => validateRule({ ...rule, percentBps: 10.5 })).toThrow(RuleError))
  it('rejects an empty basket', () => expect(() => validateRule({ ...rule, basket: [] })).toThrow(/at least one/))
  it('rejects weights not summing to 100%', () =>
    expect(() =>
      validateRule({ ...rule, basket: [{ stockId: 'a', weightBps: 5000 }, { stockId: 'b', weightBps: 4000 }] }),
    ).toThrow(/90%/))
  it('rejects duplicate stocks', () =>
    expect(() =>
      validateRule({ ...rule, basket: [{ stockId: 'a', weightBps: 5000 }, { stockId: 'a', weightBps: 5000 }] }),
    ).toThrow(/twice/))
  it('rejects zero weights', () =>
    expect(() =>
      validateRule({ ...rule, basket: [{ stockId: 'a', weightBps: 10_000 }, { stockId: 'b', weightBps: 0 }] }),
    ).toThrow(/positive/))
  it('rejects a negative minimum', () => expect(() => validateRule({ ...rule, minPayment: -1n })).toThrow(RuleError))
  it('rejects a zero cap', () => expect(() => validateRule({ ...rule, maxSave: 0n })).toThrow(RuleError))
})

describe('allocate', () => {
  const sum = (xs: { amount: bigint }[]) => xs.reduce((s, x) => s + x.amount, 0n)

  it('one stock gets everything', () => {
    expect(allocate(50_000_000n, rule.basket)).toEqual([{ stockId: 'sp500-xstock', amount: 50_000_000n }])
  })
  it('70/30 split', () => {
    const r = allocate(50_000_000n, [
      { stockId: 'sp500-xstock', weightBps: 7000 },
      { stockId: 'gold-xstock', weightBps: 3000 },
    ])
    expect(r).toEqual([
      { stockId: 'sp500-xstock', amount: 35_000_000n },
      { stockId: 'gold-xstock', amount: 15_000_000n },
    ])
  })
  it('thirds never lose a unit', () => {
    const basket = [
      { stockId: 'a', weightBps: 3334 },
      { stockId: 'b', weightBps: 3333 },
      { stockId: 'c', weightBps: 3333 },
    ]
    for (const amt of [1n, 2n, 10n, 100n, 999_999n, 1_000_000n]) expect(sum(allocate(amt, basket))).toBe(amt)
  })
  it('zero allocates zero', () => expect(sum(allocate(0n, rule.basket))).toBe(0n))
  it('rejects negative amounts', () => expect(() => allocate(-1n, rule.basket)).toThrow(RuleError))
  it('random baskets always add up exactly', () => {
    let seed = 7
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    for (let t = 0; t < 200; t++) {
      const n = 1 + Math.floor(rnd() * 5)
      const ws = Array.from({ length: n }, () => 1 + Math.floor(rnd() * 100))
      const total = ws.reduce((a, b) => a + b, 0)
      const bps = ws.map((w) => Math.floor((w / total) * 10_000))
      bps[0] += 10_000 - bps.reduce((a, b) => a + b, 0)
      if (bps.some((b) => b <= 0)) continue
      const basket = bps.map((weightBps, i) => ({ stockId: `s${i}`, weightBps }))
      const amt = BigInt(Math.floor(rnd() * 1e12))
      expect(sum(allocate(amt, basket))).toBe(amt)
    }
  })
})
