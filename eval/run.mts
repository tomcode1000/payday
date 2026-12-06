// Offline eval runner. First run downloads CoinGecko history into eval/data/
// (real API responses, kept as evidence); later runs reuse those files, so
// anyone can reproduce the numbers without a key.
// Run from server/: npx tsx ../eval/run.ts

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CoinGecko } from '../server/src/coingecko'
import { closedHours, fortnightly, habitBacktest, waitRuleStats, type Series } from './analysis'
import { DEFAULT_LIMITS } from '../src/core/fair-price'

const here = dirname(fileURLToPath(import.meta.url))
const dataDir = join(here, 'data')
mkdirSync(dataDir, { recursive: true })
const cg = new CoinGecko({ apiKey: process.env.COINGECKO_API_KEY || undefined, keyType: process.env.COINGECKO_KEY_TYPE === 'demo' ? 'demo' : 'pro' })
const gap = process.env.COINGECKO_API_KEY ? 300 : 7000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function cached<T>(name: string, load: () => Promise<T>): Promise<T> {
  const file = join(dataDir, `${name}.json`)
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')).data as T
  const data = await load()
  writeFileSync(file, JSON.stringify({ source: 'CoinGecko API', fetchedAt: new Date().toISOString(), data }))
  await sleep(gap)
  return data
}

const N = Number(process.env.EVAL_STOCKS ?? 10)
const stocks = await cached('stocks', async () => (await cg.listStocks()).filter((s) => s.volume24h > 100_000).slice(0, N))

// 1. Wait rule: closed-market premiums over 90 days of hourly prices.
const threshold = DEFAULT_LIMITS.closedMoveNote
const perStock = []
const allHours = []
for (const s of stocks) {
  const series = await cached<Series>(`hourly-90d-${s.id}`, () => cg.history(s.id, 90))
  const hours = closedHours(series)
  allHours.push(...hours)
  perStock.push({ id: s.id, symbol: s.symbol, points: series.length, ...waitRuleStats(hours, threshold) })
  console.log(s.symbol, perStock.at(-1)?.flagged, '/', hours.length)
}
const overall = waitRuleStats(allHours, threshold)

// 2. Habit: 10% of a $500 fortnightly payment into the S&P 500 token, valued in USD and NGN.
const spy = await cached<Series>('daily-365d-sp500-xstock', () => cg.history('sp500-xstock', 365))
const ngn = await cached<{ prices?: Series }>('daily-365d-usdc-ngn', () =>
  cg.get(`/coins/usd-coin/market_chart?vs_currency=ngn&days=365`, 0),
)
const start = spy[0][0]
const end = spy[spy.length - 1][0]
const habit = habitBacktest(spy, fortnightly(start, end), 500, 0.1)
const ngnPrices = ngn.prices ?? []
const ngnStart = ngnPrices[0]?.[1] ?? null
const ngnEnd = ngnPrices.at(-1)?.[1] ?? null

const results = {
  ranAt: new Date().toISOString(),
  data: 'CoinGecko API history, saved in eval/data/',
  waitRule: { thresholdPct: threshold * 100, stocks: perStock.length, overall, perStock },
  habit: {
    stock: 'sp500-xstock',
    from: new Date(start).toISOString().slice(0, 10),
    to: new Date(end).toISOString().slice(0, 10),
    paymentUsd: 500,
    savePct: 10,
    ...habit,
    ngnPerUsdStart: ngnStart,
    ngnPerUsdEnd: ngnEnd,
  },
}
mkdirSync(join(here, '../docs/assets'), { recursive: true })
writeFileSync(join(here, '../docs/assets/eval-results.json'), JSON.stringify(results, null, 2))
console.log(JSON.stringify({ overall, habit: results.habit }, null, 1))
