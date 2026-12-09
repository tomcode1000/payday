// Tiny JSON-file store: who to watch, what we've seen, and an event log.
// Only public data lives here: wallet addresses, push tokens, rules.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { AutopayRecord } from './autopay'
import type { Invoice } from './invoice'

export const AUTOPAY_KEEP_MS = 60 * 60 * 1000
export const AUTOPAY_MAX = 5_000

export type Cluster = 'mainnet' | 'devnet'

export interface Registration {
  owner: string
  cluster: Cluster
  pushToken: string | null
  /** Save percent in basis points. */
  percentBps: number
  /** Ignore payments below this (USDC base units, as string). */
  minPayment: string
  currency: string
  basket: { stockId: string; weightBps: number }[]
  /** v2: invest the saved share automatically when a client pays through the Payday link. */
  autoInvest?: boolean
  /** The user's price guard: the most to pay above CoinGecko, in bps (1% default, at most 300 = 3%). */
  maxPremiumBps?: number
  updatedAtMs: number
}

export interface PaydayEvent {
  kind: 'payment' | 'save' | 'push'
  owner: string
  cluster: Cluster
  signature?: string
  amount?: string
  detail?: Record<string, unknown>
  atMs: number
}

interface Data {
  registrations: Record<string, Registration>
  seen: Record<string, number>
  events: PaydayEvent[]
  /** Link payments built but not yet seen on-chain, by Solana Pay reference. */
  autopays?: Record<string, AutopayRecord>
  /** Shareable payment pages, by id. */
  invoices?: Record<string, Invoice>
}

const key = (owner: string, cluster: Cluster) => `${cluster}:${owner}`

export class Store {
  private autopaySweptAt = 0
  private data: Data = { registrations: {}, seen: {}, events: [] }
  private seenCount: number | undefined

  constructor(private readonly path: string | null) {
    if (path && existsSync(path)) this.data = JSON.parse(readFileSync(path, 'utf8'))
  }

  private save() {
    if (!this.path) return
    mkdirSync(dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, JSON.stringify(this.data, null, 1))
    renameSync(tmp, this.path)
  }

  upsert(reg: Registration) {
    this.data.registrations[key(reg.owner, reg.cluster)] = reg
    this.save()
  }

  get(owner: string, cluster: Cluster): Registration | undefined {
    return this.data.registrations[key(owner, cluster)]
  }

  all(): Registration[] {
    return Object.values(this.data.registrations)
  }

  /** True the first time a signature is seen; false after (dedupe). */
  markSeen(signature: string, atMs: number): boolean {
    if (this.data.seen[signature]) return false
    this.data.seen[signature] = atMs
    // Keep the dedupe table bounded: past 5000, drop the oldest down to 4000,
    // so the sort runs once per ~1000 inserts instead of on every insert.
    this.seenCount = (this.seenCount ?? Object.keys(this.data.seen).length - 1) + 1
    if (this.seenCount > 5000) {
      const entries = Object.entries(this.data.seen).sort((a, b) => a[1] - b[1])
      for (const [sig] of entries.slice(0, entries.length - 4000)) delete this.data.seen[sig]
      this.seenCount = 4000
    }
    this.save()
    return true
  }

  log(e: PaydayEvent) {
    this.data.events.push(e)
    if (this.data.events.length > 2000) this.data.events.splice(0, this.data.events.length - 2000)
    this.save()
  }

  /**
   * A built link payment, waiting for the client's wallet to send it. Its blockhash expires within about
   * two minutes, so after an hour it can never land: those are dropped first. A flood of link requests
   * therefore cannot push out a payment that is still in flight (hard cap: the newest 5,000).
   */
  putAutopay(r: AutopayRecord, now = Date.now()) {
    const all = (this.data.autopays ??= {})
    // Sweeping expired records is O(n), so do it at most once a minute (or when over the cap).
    let n = Object.keys(all).length + 1
    if (now - this.autopaySweptAt > 60_000 || n > AUTOPAY_MAX) {
      this.autopaySweptAt = now
      for (const k of Object.keys(all)) if (now - all[k].atMs > AUTOPAY_KEEP_MS) delete all[k]
      n = Object.keys(all).length + 1
    }
    all[r.reference] = r
    if (n > AUTOPAY_MAX) {
      const keys = Object.keys(all)
      for (const k of keys.sort((a, b) => all[a].atMs - all[b].atMs).slice(0, keys.length - AUTOPAY_MAX)) delete all[k]
    }
    this.save()
  }

  /** The link payment a transaction belongs to, if any of its account keys is one of our references. */
  autopayFor(accountKeys: string[]): AutopayRecord | undefined {
    const all = this.data.autopays ?? {}
    for (const k of accountKeys) if (all[k]) return all[k]
    return undefined
  }

  /** Once matched to a landed payment, a reference is spent: it can never match twice. */
  dropAutopay(reference: string) {
    if (this.data.autopays?.[reference]) {
      delete this.data.autopays[reference]
      this.save()
    }
  }

  putInvoice(inv: Invoice) {
    const all = (this.data.invoices ??= {})
    all[inv.id] = inv
    const ids = Object.keys(all)
    if (ids.length > 5000) {
      for (const k of ids.sort((a, b) => all[a].createdAtMs - all[b].createdAtMs).slice(0, ids.length - 4000)) delete all[k]
    }
    this.save()
  }

  getInvoice(id: string): Invoice | undefined {
    return this.data.invoices?.[id]
  }

  /** First payment wins; a page is never marked paid twice. */
  markInvoicePaid(id: string, paid: NonNullable<Invoice['paid']>) {
    const inv = this.data.invoices?.[id]
    if (!inv || inv.paid) return
    inv.paid = paid
    this.save()
  }

  /**
   * Delete everything Payday keeps about a wallet: its settings and push token on both networks, its
   * payment log, its payment pages and any pending link payments. Payments already on Solana stay there.
   */
  forget(owner: string): { registrations: number; events: number; pages: number; links: number } {
    let registrations = 0
    for (const c of ['mainnet', 'devnet'] as const) {
      if (this.data.registrations[key(owner, c)]) {
        delete this.data.registrations[key(owner, c)]
        registrations++
      }
    }
    const before = this.data.events.length
    this.data.events = this.data.events.filter((e) => e.owner !== owner)
    let pages = 0
    for (const [id, inv] of Object.entries(this.data.invoices ?? {})) {
      if (inv.owner === owner) {
        delete this.data.invoices![id]
        pages++
      }
    }
    let links = 0
    for (const [ref, r] of Object.entries(this.data.autopays ?? {})) {
      if (r.owner === owner) {
        delete this.data.autopays![ref]
        links++
      }
    }
    this.save()
    return { registrations, events: before - this.data.events.length, pages, links }
  }

  events(owner: string, cluster?: Cluster): PaydayEvent[] {
    return this.data.events.filter((e) => e.owner === owner && (!cluster || e.cluster === cluster)).reverse()
  }
}
