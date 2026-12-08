// Per-client request limits, so one caller cannot burn the CoinGecko / Jupiter / RPC quota or flood
// the store. Fixed one-minute windows per key, with a bounded number of keys.

import type { IncomingMessage } from 'node:http'

export class MinuteLimiter {
  private windows = new Map<string, { start: number; n: number }>()
  constructor(
    private readonly max: number,
    private readonly now: () => number = Date.now,
    private readonly maxKeys = 50_000,
  ) {}

  take(key: string): boolean {
    const t = this.now()
    const w = this.windows.get(key)
    if (!w || t - w.start >= 60_000) {
      if (!w && this.windows.size >= this.maxKeys) {
        for (const [k, v] of this.windows) if (t - v.start >= 60_000) this.windows.delete(k)
        if (this.windows.size >= this.maxKeys) this.windows.delete(this.windows.keys().next().value!)
      }
      this.windows.set(key, { start: t, n: 1 })
      return true
    }
    if (w.n >= this.max) return false
    w.n++
    return true
  }
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/**
 * The caller's IP. Behind our reverse proxy (Caddy on the same machine, or TRUST_PROXY=1) it is the
 * last X-Forwarded-For entry, the one the proxy itself added; earlier entries are whatever the client
 * sent and are ignored. A connection from outside can never come from loopback, so trusting the header
 * only for loopback peers cannot be spoofed.
 */
export function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  const peer = req.socket.remoteAddress ?? 'unknown'
  if (trustProxy || LOOPBACK.has(peer)) {
    const xff = req.headers['x-forwarded-for']
    const last = String(Array.isArray(xff) ? xff[xff.length - 1] : (xff ?? ''))
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .pop()
    if (last) return last
  }
  return peer
}
