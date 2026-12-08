// The Skipped ledger. Every payment either led to a save or it didn't.
// For skipped ones we ask an honest question with real prices: if you had
// saved your usual share into the stock then, what would it be worth now?
// The money you kept stayed in USDC (dollars), so that is the comparison.

export interface LedgerPayment {
  signature: string
  atMs: number
  /** Payment amount, USDC base units. */
  amount: bigint
}

export interface LedgerSave {
  /** Signature of the payment this save came from, when known. */
  from?: string
  atMs: number
  /** USDC base units spent. */
  amount: bigint
}

export interface LedgerItem {
  signature: string
  atMs: number
  status: 'saved' | 'skipped'
  /** USDC (dollars) saved, or that would have been saved. */
  usd: number
  /** Skipped only: what that money would be worth in the stock today, in USD. null if no price. */
  wouldBeUsd: number | null
  /** Skipped only: wouldBeUsd / usd - 1. Negative means skipping was the better call. */
  change: number | null
}

export interface LedgerTotals {
  savedUsd: number
  skippedUsd: number
  wouldBeUsd: number
  /** wouldBeUsd - skippedUsd over items that have a price. */
  missedUsd: number
}

const usd = (base: bigint) => Number(base) / 1e6

/**
 * @param bps      the user's save share (basis points), used for skipped payments
 * @param priceAt  stock price in USD at each payment's time (by signature); missing = unknown
 * @param priceNow stock price in USD now
 */
export function buildLedger(
  payments: LedgerPayment[],
  saves: LedgerSave[],
  bps: number,
  priceAt: Map<string, number>,
  priceNow: number | null,
): { items: LedgerItem[]; totals: LedgerTotals } {
  if (!Number.isInteger(bps) || bps < 1 || bps > 10_000) throw new Error('Invest percent must be between 0.01% and 100%.')
  const savedFrom = new Map<string, bigint>()
  for (const s of saves) if (s.from) savedFrom.set(s.from, (savedFrom.get(s.from) ?? 0n) + s.amount)

  const items: LedgerItem[] = payments
    .slice()
    .sort((a, b) => b.atMs - a.atMs)
    .map((p) => {
      const saved = savedFrom.get(p.signature)
      if (saved != null) return { signature: p.signature, atMs: p.atMs, status: 'saved', usd: usd(saved), wouldBeUsd: null, change: null }
      const share = usd((p.amount * BigInt(bps)) / 10_000n)
      const then = priceAt.get(p.signature)
      const ok = then != null && then > 0 && priceNow != null && priceNow > 0
      const wouldBe = ok ? share * (priceNow! / then!) : null
      return { signature: p.signature, atMs: p.atMs, status: 'skipped', usd: share, wouldBeUsd: wouldBe, change: wouldBe == null || share === 0 ? null : wouldBe / share - 1 }
    })

  // Buys not linked to a payment ("Invest now") still count as invested money.
  const paid = new Set(payments.map((p) => p.signature))
  const unlinked = saves.filter((s) => !s.from || !paid.has(s.from))
  const savedUsd = items.filter((i) => i.status === 'saved').reduce((t, i) => t + i.usd, 0) + unlinked.reduce((t, s) => t + usd(s.amount), 0)
  const skipped = items.filter((i) => i.status === 'skipped')
  const priced = skipped.filter((i) => i.wouldBeUsd != null)
  const wouldBeUsd = priced.reduce((t, i) => t + i.wouldBeUsd!, 0)
  return {
    items,
    totals: {
      savedUsd,
      skippedUsd: skipped.reduce((t, i) => t + i.usd, 0),
      wouldBeUsd,
      missedUsd: wouldBeUsd - priced.reduce((t, i) => t + i.usd, 0),
    },
  }
}
