import { describe, expect, it } from 'vitest'
import { buildLedger, type LedgerPayment } from './ledger'

const P = (signature: string, atMs: number, usdc: number): LedgerPayment => ({ signature, atMs, amount: BigInt(usdc * 1e6) })

describe('buildLedger', () => {
  it('a skipped payment is valued at today\'s price', () => {
    const { items, totals } = buildLedger([P('a', 1, 500)], [], 1000, new Map([['a', 100]]), 112)
    expect(items[0]).toMatchObject({ status: 'skipped', usd: 50 })
    expect(items[0].wouldBeUsd).toBeCloseTo(56)
    expect(items[0].change).toBeCloseTo(0.12)
    expect(totals.missedUsd).toBeCloseTo(6)
  })

  it('is honest when skipping was the better call', () => {
    const { items, totals } = buildLedger([P('a', 1, 500)], [], 1000, new Map([['a', 100]]), 90)
    expect(items[0].change).toBeCloseTo(-0.1)
    expect(totals.missedUsd).toBeCloseTo(-5)
  })

  it('a payment with a linked save is saved, not skipped', () => {
    const { items, totals } = buildLedger([P('a', 1, 500)], [{ from: 'a', atMs: 2, amount: 50_000_000n }], 1000, new Map(), 100)
    expect(items[0]).toMatchObject({ status: 'saved', usd: 50, wouldBeUsd: null })
    expect(totals).toEqual({ savedUsd: 50, skippedUsd: 0, wouldBeUsd: 0, missedUsd: 0 })
  })

  it('counts "Save now" buys that are not linked to a payment', () => {
    const { totals } = buildLedger([], [{ atMs: 1, amount: 10_000_000n }, { from: 'gone', atMs: 2, amount: 5_000_000n }], 1000, new Map(), 100)
    expect(totals.savedUsd).toBe(15)
  })

  it('unknown prices leave the value out of the totals, not zero', () => {
    const { items, totals } = buildLedger([P('a', 1, 500), P('b', 2, 100)], [], 1000, new Map([['b', 100]]), 110)
    expect(items.find((i) => i.signature === 'a')!.wouldBeUsd).toBeNull()
    expect(totals.skippedUsd).toBe(60)
    expect(totals.wouldBeUsd).toBeCloseTo(11)
    expect(totals.missedUsd).toBeCloseTo(1)
  })

  it('no price now means no values', () => {
    const { items } = buildLedger([P('a', 1, 500)], [], 1000, new Map([['a', 100]]), null)
    expect(items[0].wouldBeUsd).toBeNull()
  })

  it('newest first, uses the user\'s percent, rounds down to the base unit', () => {
    const { items } = buildLedger([P('old', 1, 1), P('new', 9, 333)], [], 3333, new Map(), null)
    expect(items.map((i) => i.signature)).toEqual(['new', 'old'])
    expect(items[0].usd).toBe(110.9889)
  })

  it('rejects a bad percent', () => {
    expect(() => buildLedger([], [], 0, new Map(), 1)).toThrow()
  })
})
