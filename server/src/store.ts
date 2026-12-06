// Tiny JSON-file store: who to watch, what we've seen, and an event log.
// Only public data lives here: wallet addresses, push tokens, rules.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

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
}

const key = (owner: string, cluster: Cluster) => `${cluster}:${owner}`

export class Store {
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

  events(owner: string, cluster?: Cluster): PaydayEvent[] {
    return this.data.events.filter((e) => e.owner === owner && (!cluster || e.cluster === cluster)).reverse()
  }
}
