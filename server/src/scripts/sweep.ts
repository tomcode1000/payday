// Live sweep: run the fair-price check on the top N tokenized stocks right
// now, using real Jupiter quotes and real CoinGecko prices, and save the
// result to docs/runs/ as evidence. Usage: npx tsx src/scripts/sweep.ts [N] [usdc]

import { writeFileSync, mkdirSync } from 'node:fs'
import { Connection } from '@solana/web3.js'
import { checkFairPrice } from '../../../src/core/fair-price'
import { marketStatus } from '../../../src/core/market-hours'
import { Web3Chain } from '../chain'
import { CoinGecko } from '../coingecko'
import { Jupiter, routeLabel, USDC_MINT } from '../jupiter'

const N = Number(process.argv[2] ?? 20)
const USDC = BigInt(Math.round(Number(process.argv[3] ?? 50) * 1e6))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const cg = new CoinGecko({ apiKey: process.env.COINGECKO_API_KEY || undefined, keyType: process.env.COINGECKO_KEY_TYPE === 'demo' ? 'demo' : 'pro' })
const jup = new Jupiter()
const chain = new Web3Chain(new Connection(process.env.MAINNET_RPC_URL ?? 'https://api.mainnet-beta.solana.com'))
const gap = process.env.COINGECKO_API_KEY ? 300 : 5000

const now = Date.now()
const market = marketStatus(now)
const stocks = (await cg.listStocks()).slice(0, N)
const spots = await cg.spot(stocks.map((s) => s.id))
const rows = []
for (const s of stocks) {
  const row: Record<string, unknown> = { id: s.id, symbol: s.symbol, mint: s.mint }
  try {
    const [quote, decimals] = await Promise.all([jup.quote(USDC_MINT, s.mint, USDC), chain.decimals(s.mint)])
    await sleep(gap)
    const closeUsd = market.phase === 'closed' ? await cg.priceAt(s.id, market.lastCloseMs).catch(() => null) : null
    const spot = spots.get(s.id)
    const r = checkFairPrice({
      usdcIn: USDC,
      stockOut: BigInt(quote.outAmount),
      stockDecimals: decimals,
      priceImpact: Number(quote.priceImpactPct) || 0,
      spotUsd: spot?.usd ?? null,
      spotUpdatedAtMs: spot?.updatedAtMs ?? null,
      closeUsd,
      market,
      nowMs: Date.now(),
    })
    Object.assign(row, {
      verdict: r.verdict,
      effectiveUsd: +r.effectiveUsd.toFixed(4),
      coingeckoUsd: spot?.usd ?? null,
      coingeckoUpdatedAt: spot ? new Date(spot.updatedAtMs).toISOString() : null,
      lastCloseUsd: closeUsd == null ? null : +closeUsd.toFixed(4),
      premiumVsCoinGeckoPct: r.premiumVsSpot == null ? null : +(r.premiumVsSpot * 100).toFixed(3),
      premiumVsLastClosePct: r.premiumVsClose == null ? null : +(r.premiumVsClose * 100).toFixed(3),
      priceImpactPct: +(Number(quote.priceImpactPct) * 100).toFixed(4),
      route: routeLabel(quote),
      reasons: r.reasons,
    })
  } catch (e) {
    row.error = (e as Error).message
  }
  rows.push(row)
  console.log(row.symbol, row.verdict ?? row.error, row.premiumVsCoinGeckoPct ?? '', row.premiumVsLastClosePct ?? '')
}

const summary = {
  checked: rows.length,
  buy: rows.filter((r) => r.verdict === 'buy').length,
  wait: rows.filter((r) => r.verdict === 'wait').length,
  block: rows.filter((r) => r.verdict === 'block').length,
  errors: rows.filter((r) => r.error).length,
}
const out = {
  what: 'Live Payday fair-price check on the top tokenized stocks (xStocks) on Solana',
  ranAt: new Date(now).toISOString(),
  usdcPerBuy: Number(USDC) / 1e6,
  market: { ...market, lastClose: new Date(market.lastCloseMs).toISOString() },
  sources: { quotes: 'Jupiter lite-api /swap/v1/quote (mainnet)', prices: 'CoinGecko API (/simple/price, /coins/{id}/market_chart/range)' },
  summary,
  rows,
}
mkdirSync('../docs/runs', { recursive: true })
const file = `../docs/runs/${new Date(now).toISOString().slice(0, 10)}-live-fair-price-sweep.json`
writeFileSync(file, JSON.stringify(out, null, 2))
console.log('saved', file, summary)
