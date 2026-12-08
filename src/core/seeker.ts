// Seeker identity: the freelancer's .skr name and whether their wallet holds a Seeker Genesis Token
// (the token every Seeker phone mints, so it proves a real Seeker owner). Both are read from Solana
// mainnet, never typed in by the user, so a payment page can show them as verified.

export interface SeekerId {
  /** The wallet's .skr name, e.g. "tolu.skr", or null. */
  name: string | null
  /** The wallet holds a Seeker Genesis Token. */
  genesis: boolean
}

export const NO_SEEKER_ID: SeekerId = { name: null, genesis: false }

const SKR_NAME = /^[a-z0-9][a-z0-9-]{0,62}\.skr$/

/** A .skr name safe to show, or null. Labels are lowercase letters, digits and hyphens. */
export function cleanSkrName(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const n = v.trim().toLowerCase()
  const full = n.endsWith('.skr') ? n : `${n}.skr`
  return SKR_NAME.test(full) ? full : null
}

/**
 * Which name to show. The wallet's chosen primary name wins. Without one, a wallet that owns exactly
 * one .skr name shows it. Several names and no primary: show none, because anyone can send a name to
 * a wallet, so we never pick one for the owner.
 */
export function pickSkrName(primary: string | null | undefined, owned: readonly string[] | null | undefined): string | null {
  const p = cleanSkrName(primary)
  if (p) return p
  const names = [...new Set((owned ?? []).map(cleanSkrName).filter((n): n is string => n !== null))]
  return names.length === 1 ? names[0] : null
}

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`

/** How to name the freelancer to their client: "tolu.skr", or the short address. */
export function payeeLabel(owner: string, id: SeekerId | null | undefined): string {
  return id?.name ?? short(owner)
}
