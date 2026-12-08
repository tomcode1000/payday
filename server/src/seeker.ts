// Looks up a freelancer's .skr name and Seeker Genesis Token on Solana mainnet, using Solana Mobile's
// own packages. Cached per wallet, time-limited, rate-capped, and never throws: a slow or failing RPC
// just means the page shows the short address, so it can never block a payment.
//
// Security:
// - The primary name is verified by the package: the name must still be owned by the wallet.
// - The fallback (a wallet's only name) must also be non-transferable and owned by the wallet, so a
//   name someone sent to the wallet can never be shown as the freelancer's.
// - Names are cleaned (lowercase letters, digits, hyphens) and HTML-escaped wherever they are shown.
// - Fresh lookups are capped per minute, so random addresses cannot make this server flood the RPC.

import { decodeNameRecordHeader, getPrimarySkrDomain, getSkrDomains, getSkrNameAddress } from '@solana-mobile/skr-domain'
import { hasSeekerGenesisToken } from '@solana-mobile/skr-genesis-token'
import { address, createSolanaRpc, getBase64Encoder } from '@solana/kit'

import { cleanSkrName, NO_SEEKER_ID, pickSkrName, type SeekerId } from '../../src/core/seeker'

export type SeekerLookup = (owner: string) => Promise<SeekerId>

export interface SeekerSources {
  primary: (owner: string) => Promise<string | null>
  owned: (owner: string) => Promise<string[]>
  /** The name is bound to this owner: owned by them and non-transferable (it was not sent to them). */
  bound: (name: string, owner: string) => Promise<boolean>
  genesis: (owner: string) => Promise<boolean>
}

/** Solana Mobile's packages against a mainnet RPC (.skr names and Genesis Tokens live on mainnet). */
export function mainnetSeekerSources(rpcUrl: string): SeekerSources {
  const rpc = createSolanaRpc(rpcUrl)
  return {
    primary: (o) => getPrimarySkrDomain(rpc, address(o)),
    owned: (o) => getSkrDomains(rpc, address(o)),
    bound: async (name, o) => {
      const { value } = await rpc.getAccountInfo(await getSkrNameAddress(name), { encoding: 'base64' }).send()
      const h = value ? decodeNameRecordHeader(getBase64Encoder().encode(value.data[0])) : null
      return Boolean(h && h.nonTransferable && h.owner === o)
    },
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

export interface SeekerLookupOptions {
  ttlMs?: number
  failTtlMs?: number
  timeoutMs?: number
  now?: () => number
  maxEntries?: number
  /** Most uncached lookups per minute; beyond it a wallet shows no name (not cached) until the next minute. */
  maxFreshPerMinute?: number
}

export function makeSeekerLookup(src: SeekerSources, opts: SeekerLookupOptions = {}): SeekerLookup {
  const ttl = opts.ttlMs ?? 60 * 60 * 1000
  // A failed lookup is retried sooner, so one RPC hiccup does not hide a name for an hour.
  const failTtl = opts.failTtlMs ?? 5 * 60 * 1000
  const timeout = opts.timeoutMs ?? 3000
  const now = opts.now ?? Date.now
  const max = opts.maxEntries ?? 5000
  const perMinute = opts.maxFreshPerMinute ?? 60
  const cache = new Map<string, { until: number; id: SeekerId }>()
  const inflight = new Map<string, Promise<SeekerId>>()
  let window = { start: 0, used: 0 }

  async function fresh(owner: string): Promise<SeekerId> {
    const [primary, genesis] = await Promise.all([within(src.primary(owner), timeout), within(src.genesis(owner), timeout)])
    const p = primary === 'failed' ? null : primary.v
    let name = pickSkrName(p, [])
    let failed = primary === 'failed' || genesis === 'failed'
    if (!name && primary !== 'failed') {
      // No primary: the wallet's only name, if it is bound to the wallet (not sent to it).
      const owned = await within(src.owned(owner), timeout)
      const only = owned === 'failed' ? null : pickSkrName(null, owned.v)
      if (owned === 'failed') failed = true
      if (only) {
        const ok = await within(src.bound(only, owner), timeout)
        if (ok === 'failed') failed = true
        else if (ok.v) name = only
      }
    }
    const id: SeekerId = { name: cleanSkrName(name), genesis: genesis !== 'failed' && genesis.v === true }
    if (cache.size >= max) cache.delete(cache.keys().next().value!)
    cache.set(owner, { until: now() + (failed ? failTtl : ttl), id })
    return id
  }

  return async (owner) => {
    const hit = cache.get(owner)
    if (hit && now() < hit.until) return hit.id
    const running = inflight.get(owner)
    if (running) return running
    const t = now()
    if (t - window.start >= 60_000) window = { start: t, used: 0 }
    if (window.used >= perMinute) return NO_SEEKER_ID
    window.used++
    const job = fresh(owner).finally(() => inflight.delete(owner))
    inflight.set(owner, job)
    return job
  }
}

/** For servers without a mainnet connection (and most tests): nobody has a name. */
export const noSeekerLookup: SeekerLookup = async () => NO_SEEKER_ID
