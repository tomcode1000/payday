// Looks up a freelancer's .skr name and Seeker Genesis Token on Solana mainnet, using Solana Mobile's
// own packages. Cached per wallet, time-limited, and never throws: a slow or failing RPC just means
// the page shows the short address, so it can never block a payment.

import { getPrimarySkrDomain, getSkrDomains } from '@solana-mobile/skr-domain'
import { hasSeekerGenesisToken } from '@solana-mobile/skr-genesis-token'
import { address, createSolanaRpc } from '@solana/kit'

import { NO_SEEKER_ID, pickSkrName, type SeekerId } from '../../src/core/seeker'

export type SeekerLookup = (owner: string) => Promise<SeekerId>

export interface SeekerSources {
  primary: (owner: string) => Promise<string | null>
  owned: (owner: string) => Promise<string[]>
  genesis: (owner: string) => Promise<boolean>
}

/** Solana Mobile's packages against a mainnet RPC (.skr names and Genesis Tokens live on mainnet). */
export function mainnetSeekerSources(rpcUrl: string): SeekerSources {
  const rpc = createSolanaRpc(rpcUrl)
  return {
    primary: (o) => getPrimarySkrDomain(rpc, address(o)),
    owned: (o) => getSkrDomains(rpc, address(o)),
    genesis: (o) => hasSeekerGenesisToken(rpc, address(o)),
  }
}

/** The value, or `failed` when the call errors or takes longer than `ms`. */
function within<T>(p: Promise<T>, ms: number): Promise<{ v: T } | 'failed'> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve('failed'), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve({ v })
      },
      () => {
        clearTimeout(t)
        resolve('failed')
      },
    )
  })
}

export function makeSeekerLookup(
  src: SeekerSources,
  opts: { ttlMs?: number; failTtlMs?: number; timeoutMs?: number; now?: () => number; maxEntries?: number } = {},
): SeekerLookup {
  const ttl = opts.ttlMs ?? 60 * 60 * 1000
  // A failed lookup is retried sooner, so one RPC hiccup does not hide a name for an hour.
  const failTtl = opts.failTtlMs ?? 5 * 60 * 1000
  const timeout = opts.timeoutMs ?? 3000
  const now = opts.now ?? Date.now
  const max = opts.maxEntries ?? 5000
  const cache = new Map<string, { until: number; id: SeekerId }>()

  return async (owner) => {
    const hit = cache.get(owner)
    if (hit && now() < hit.until) return hit.id
    const [primary, genesis] = await Promise.all([within(src.primary(owner), timeout), within(src.genesis(owner), timeout)])
    const p = primary === 'failed' ? null : primary.v
    // Only list every name the wallet owns when it has no primary (one more RPC call).
    const owned = p ? ({ v: [] as string[] } as const) : await within(src.owned(owner), timeout)
    const failed = primary === 'failed' || genesis === 'failed' || owned === 'failed'
    const id: SeekerId = { name: pickSkrName(p, owned === 'failed' ? [] : owned.v), genesis: genesis !== 'failed' && genesis.v === true }
    if (cache.size >= max) cache.delete(cache.keys().next().value!)
    cache.set(owner, { until: now() + (failed ? failTtl : ttl), id })
    return id
  }
}

/** For servers without a mainnet connection (and most tests): nobody has a name. */
export const noSeekerLookup: SeekerLookup = async () => NO_SEEKER_ID
