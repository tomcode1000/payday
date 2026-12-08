// Spot a payment that landed in the user's wallet, from a parsed Solana
// transaction (getTransaction with jsonParsed encoding).

export interface TokenBalance {
  accountIndex: number
  mint: string
  owner?: string
  uiTokenAmount: { amount: string; decimals: number }
}

export interface ParsedTx {
  signature: string
  blockTime?: number | null
  err: unknown
  /** Account keys with signer flags, in transaction order. */
  accountKeys: { pubkey: string; signer: boolean }[]
  preTokenBalances: TokenBalance[]
  postTokenBalances: TokenBalance[]
}

export interface IncomingPayment {
  signature: string
  mint: string
  amount: bigint
  decimals: number
  /** Wallet that sent it, when we can tell. */
  from: string | null
  blockTime: number | null
}

/**
 * Payments into `owner` for the given mints. Ignored:
 * - failed transactions;
 * - transactions the owner signed (their own swaps and transfers, including
 *   Payday's own buys, so a buy never triggers another "invest?" prompt);
 * - amounts below `minAmount`.
 */
export function detectIncoming(
  tx: ParsedTx,
  owner: string,
  mints: ReadonlySet<string>,
  minAmount: bigint = 0n,
): IncomingPayment[] {
  if (tx.err) return []
  if (tx.accountKeys.some((k) => k.pubkey === owner && k.signer)) return []

  const key = (b: TokenBalance) => `${b.accountIndex}`
  const pre = new Map(tx.preTokenBalances.map((b) => [key(b), b]))
  const deltas = new Map<string, { mint: string; owner?: string; delta: bigint; decimals: number }>()
  const seen = new Set<string>()
  for (const post of tx.postTokenBalances) {
    seen.add(key(post))
    const before = pre.get(key(post))
    const delta = BigInt(post.uiTokenAmount.amount) - BigInt(before?.uiTokenAmount.amount ?? '0')
    deltas.set(key(post), { mint: post.mint, owner: post.owner, delta, decimals: post.uiTokenAmount.decimals })
  }
  // Accounts closed in this transaction (present before, gone after).
  for (const [k, before] of pre) {
    if (seen.has(k)) continue
    deltas.set(k, {
      mint: before.mint,
      owner: before.owner,
      delta: -BigInt(before.uiTokenAmount.amount),
      decimals: before.uiTokenAmount.decimals,
    })
  }

  const totals = new Map<string, { amount: bigint; decimals: number }>()
  for (const d of deltas.values()) {
    if (d.owner !== owner || !mints.has(d.mint)) continue
    const t = totals.get(d.mint) ?? { amount: 0n, decimals: d.decimals }
    t.amount += d.delta
    totals.set(d.mint, t)
  }

  const out: IncomingPayment[] = []
  for (const [mint, t] of totals) {
    if (t.amount <= 0n || t.amount < minAmount) continue
    // Sender: the other owner whose balance of this mint fell the most.
    let from: string | null = null
    let biggest = 0n
    for (const d of deltas.values()) {
      if (d.mint === mint && d.owner && d.owner !== owner && d.delta < biggest) {
        biggest = d.delta
        from = d.owner
      }
    }
    out.push({ signature: tx.signature, mint, amount: t.amount, decimals: t.decimals, from, blockTime: tx.blockTime ?? null })
  }
  return out
}

/** Net change of `owner`'s balance of `mint` in a transaction (base units; negative = sent). */
export function ownerDelta(tx: ParsedTx, owner: string, mint: string): bigint {
  const pre = new Map(tx.preTokenBalances.map((b) => [b.accountIndex, b]))
  let sum = 0n
  const seen = new Set<number>()
  for (const post of tx.postTokenBalances) {
    seen.add(post.accountIndex)
    if (post.owner !== owner || post.mint !== mint) continue
    sum += BigInt(post.uiTokenAmount.amount) - BigInt(pre.get(post.accountIndex)?.uiTokenAmount.amount ?? '0')
  }
  for (const [i, b] of pre) {
    if (!seen.has(i) && b.owner === owner && b.mint === mint) sum -= BigInt(b.uiTokenAmount.amount)
  }
  return sum
}
