// CoinGecko client. The API key lives only on this server, never in the APK.
// Works keyless (public API), with a Demo key, or with a Pro/Analyst key.

export type Fetch = typeof fetch

export interface CoinGeckoOptions {
  apiKey?: string
  /** 'pro' for Analyst/Pro keys, 'demo' for Demo keys. */
  keyType?: 'pro' | 'demo'
  fetch?: Fetch
  now?: () => number
  /** Retries on HTTP 429 before giving up (default 3). */
  retries?: number
  sleep?: (ms: number) => Promise<void>
}

export interface Stock {
  id: string
  symbol: string
  name: string
  image: string
  mint: string
  priceUsd: number
  change24h: number | null
  volume24h: number
}

export interface Spot {
  usd: number
  updatedAtMs: number
}

export class CoinGeckoError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message)
  }
}

export const XSTOCKS_CATEGORY = 'xstocks-ecosystem'
export const USDC_COIN_ID = 'usd-coin'

export class CoinGecko {
  private cache = new Map<string, { at: number; value: unknown }>()
  private readonly base: string
  private readonly headers: Record<string, string>
  private readonly f: Fetch
  private readonly now: () => number
  private readonly retries: number
  private readonly sleep: (ms: number) => Promise<void>

  constructor(opts: CoinGeckoOptions = {}) {
    this.f = opts.fetch ?? fetch
    this.now = opts.now ?? Date.now
    this.retries = opts.retries ?? 3
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    if (opts.apiKey && opts.keyType === 'pro') {
      this.base = 'https://pro-api.coingecko.com/api/v3'
      this.headers = { 'x-cg-pro-api-key': opts.apiKey }
    } else if (opts.apiKey) {
      this.base = 'https://api.coingecko.com/api/v3'
      this.headers = { 'x-cg-demo-api-key': opts.apiKey }
    } else {
      this.base = 'https://api.coingecko.com/api/v3'
      this.headers = {}
    }
  }

  /** Raw GET with a time-based cache. */
  async get<T>(path: string, ttlMs: number): Promise<T> {
    const hit = this.cache.get(path)
    if (hit && this.now() - hit.at < ttlMs) return hit.value as T
    let res = await this.f(`${this.base}${path}`, { headers: { accept: 'application/json', ...this.headers } })
    // Rate-limited with nothing cached: back off (Retry-After or 2s, 4s, 8s) and retry.
    for (let i = 0; res.status === 429 && !hit && i < this.retries; i++) {
      const after = Number(res.headers.get('retry-after'))
      await this.sleep(after > 0 ? Math.min(after, 60) * 1000 : 2000 * 2 ** i)
      res = await this.f(`${this.base}${path}`, { headers: { accept: 'application/json', ...this.headers } })
    }
    if (!res.ok) {
      // Serve a stale copy rather than nothing when rate-limited.
      if (hit && res.status === 429) return hit.value as T
      throw new CoinGeckoError(`CoinGecko ${res.status} on ${path.split('?')[0]}`, res.status)
    }
    const value = (await res.json()) as T
    this.cache.set(path, { at: this.now(), value })
    return value
  }

  /** Solana mint for every coin id (from /coins/list with platforms). */
  async solanaMints(): Promise<Map<string, string>> {
    const list = await this.get<{ id: string; platforms?: Record<string, string> }[]>(
      '/coins/list?include_platform=true',
      24 * 3600_000,
    )
    const out = new Map<string, string>()
    for (const c of list) {
      const mint = c.platforms?.solana
      if (mint) out.set(c.id, mint)
    }
    return out
  }

  /** Tokenized stocks (xStocks) that exist on Solana, biggest first. */
  async listStocks(limit = 100): Promise<Stock[]> {
    const [markets, mints] = await Promise.all([
      this.get<
        {
          id: string
          symbol: string
          name: string
          image: string
          current_price: number | null
          price_change_percentage_24h: number | null
          total_volume: number | null
        }[]
      >(`/coins/markets?vs_currency=usd&category=${XSTOCKS_CATEGORY}&order=market_cap_desc&per_page=${limit}&page=1`, 5 * 60_000),
      this.solanaMints(),
    ])
    const out: Stock[] = []
    for (const m of markets) {
      const mint = mints.get(m.id)
      if (!mint || m.current_price == null) continue
      out.push({
        id: m.id,
        symbol: m.symbol.toUpperCase().replace(/X$/, 'x'),
        name: m.name,
        image: m.image,
        mint,
        priceUsd: m.current_price,
        change24h: m.price_change_percentage_24h,
        volume24h: m.total_volume ?? 0,
      })
    }
    return out
  }

  /** Current USD price and when CoinGecko last updated it. */
  async spot(ids: string[]): Promise<Map<string, Spot>> {
    const q = [...new Set(ids)].sort().join(',')
    const data = await this.get<Record<string, { usd?: number; last_updated_at?: number }>>(
      `/simple/price?ids=${encodeURIComponent(q)}&vs_currencies=usd&include_last_updated_at=true`,
      30_000,
    )
    const out = new Map<string, Spot>()
    for (const [id, v] of Object.entries(data)) {
      if (typeof v.usd === 'number' && typeof v.last_updated_at === 'number') {
        out.set(id, { usd: v.usd, updatedAtMs: v.last_updated_at * 1000 })
      }
    }
    return out
  }

  /**
   * USD price of Solana tokens by mint address (CoinGecko's on-chain token prices), for
   * long-tail tokens a client pays with. Unknown mints are simply missing from the map.
   */
  async tokenPrices(mints: string[]): Promise<Map<string, Spot>> {
    const q = [...new Set(mints)].sort().join(',')
    const data = await this.get<Record<string, { usd?: number; last_updated_at?: number }>>(
      `/simple/token_price/solana?contract_addresses=${encodeURIComponent(q)}&vs_currencies=usd&include_last_updated_at=true`,
      30_000,
    )
    // Keys come back as sent; match case-insensitively to be safe.
    const byLower = new Map(Object.entries(data).map(([k, v]) => [k.toLowerCase(), v]))
    const out = new Map<string, Spot>()
    for (const m of mints) {
      const v = byLower.get(m.toLowerCase())
      if (v && typeof v.usd === 'number' && typeof v.last_updated_at === 'number') out.set(m, { usd: v.usd, updatedAtMs: v.last_updated_at * 1000 })
    }
    return out
  }

  /** Price at (or just before) a past moment, e.g. the last US market close. */
  async priceAt(id: string, atMs: number): Promise<number | null> {
    const from = Math.floor((atMs - 3 * 3600_000) / 1000)
    const to = Math.floor((atMs + 60_000) / 1000)
    const data = await this.get<{ prices?: [number, number][] }>(
      `/coins/${encodeURIComponent(id)}/market_chart/range?vs_currency=usd&from=${from}&to=${to}`,
      12 * 3600_000,
    )
    const pts = (data.prices ?? []).filter(([t]) => t <= atMs + 60_000)
    if (pts.length === 0) return null
    return pts[pts.length - 1][1]
  }

  /** Hourly price history (CoinGecko returns hourly points for 2-90 days). */
  async history(id: string, days: number): Promise<[number, number][]> {
    const data = await this.get<{ prices?: [number, number][] }>(
      `/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}`,
      30 * 60_000,
    )
    return data.prices ?? []
  }

  /** Units of `currency` per 1 USDC (e.g. naira per dollar). */
  async fiatRate(currency: string): Promise<number> {
    const cur = currency.toLowerCase()
    if (!/^[a-z]{3,4}$/.test(cur)) throw new CoinGeckoError(`Bad currency code: ${currency}`)
    const data = await this.get<Record<string, Record<string, number>>>(
      `/simple/price?ids=${USDC_COIN_ID}&vs_currencies=${cur}`,
      10 * 60_000,
    )
    const rate = data[USDC_COIN_ID]?.[cur]
    if (typeof rate !== 'number') throw new CoinGeckoError(`CoinGecko has no ${cur.toUpperCase()} rate`)
    return rate
  }

  /** Currencies CoinGecko can convert into. */
  async currencies(): Promise<string[]> {
    return this.get<string[]>('/simple/supported_vs_currencies', 24 * 3600_000)
  }
}
