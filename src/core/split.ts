// How much of an incoming payment to save, and how to split it across stocks.
// All amounts are integer base units (bigint) so nothing is lost to rounding.

export interface SaveRule {
  /** Share of each payment to save, in basis points (1000 = 10%). */
  percentBps: number
  /** Payments smaller than this are ignored (base units). */
  minPayment: bigint
  /** Never save more than this from one payment (base units); null = no cap. */
  maxSave: bigint | null
  basket: BasketItem[]
}

export interface BasketItem {
  stockId: string
  /** Weight in basis points; a basket's weights must add up to 10000. */
  weightBps: number
}

export class RuleError extends Error {}

export function validateRule(rule: SaveRule): void {
  if (!Number.isInteger(rule.percentBps) || rule.percentBps < 1 || rule.percentBps > 10_000) {
    throw new RuleError('Invest percent must be between 0.01% and 100%.')
  }
  if (rule.minPayment < 0n) throw new RuleError('Minimum payment cannot be negative.')
  if (rule.maxSave != null && rule.maxSave <= 0n) throw new RuleError('Cap must be positive.')
  if (rule.basket.length === 0) throw new RuleError('Pick at least one stock.')
  const ids = new Set<string>()
  let total = 0
  for (const item of rule.basket) {
    if (!Number.isInteger(item.weightBps) || item.weightBps <= 0) throw new RuleError('Weights must be positive.')
    if (ids.has(item.stockId)) throw new RuleError(`${item.stockId} is in the basket twice.`)
    ids.add(item.stockId)
    total += item.weightBps
  }
  if (total !== 10_000) throw new RuleError(`Basket weights add up to ${total / 100}%, not 100%.`)
}

/** Amount to save from one payment, in base units. 0n means "don't ask". */
export function amountToSave(payment: bigint, rule: SaveRule): bigint {
  validateRule(rule)
  if (payment <= 0n || payment < rule.minPayment) return 0n
  let save = (payment * BigInt(rule.percentBps)) / 10_000n
  if (rule.maxSave != null && save > rule.maxSave) save = rule.maxSave
  return save
}

/** Split an amount across the basket. Parts always add up to exactly `amount`. */
export function allocate(amount: bigint, basket: BasketItem[]): { stockId: string; amount: bigint }[] {
  if (amount < 0n) throw new RuleError('Amount cannot be negative.')
  const parts = basket.map((b) => {
    const exact = amount * BigInt(b.weightBps)
    return { stockId: b.stockId, amount: exact / 10_000n, rem: exact % 10_000n }
  })
  let left = amount - parts.reduce((s, p) => s + p.amount, 0n)
  // Largest remainder first; ties keep basket order.
  const order = parts.map((p, i) => i).sort((a, b) => (parts[b].rem > parts[a].rem ? 1 : parts[b].rem < parts[a].rem ? -1 : a - b))
  for (const i of order) {
    if (left === 0n) break
    parts[i].amount += 1n
    left -= 1n
  }
  return parts.map(({ stockId, amount }) => ({ stockId, amount }))
}
