import bs58 from 'bs58'
import { generateKeyPairSync, sign } from 'node:crypto'
// Shared fakes for server tests (not shipped in the app).

import type { Fetch } from './coingecko'

export interface FakeRoute {
  match: RegExp
  status?: number
  body: unknown
}

export function fakeFetch(routes: FakeRoute[]) {
  const calls: { url: string; init?: RequestInit }[] = []
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    const r = routes.find((x) => x.match.test(url))
    if (!r) return new Response(JSON.stringify({ error: `no fake for ${url}` }), { status: 404 })
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } })
  }) as Fetch
  return { f, calls }
}

export const SPY = { id: 'sp500-xstock', symbol: 'spyx', name: 'SP500 xStock', mint: 'XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W' }
export const GLD = { id: 'gold-xstock', symbol: 'gldx', name: 'Gold xStock', mint: 'Xsv9hRk1z5ystj9MhnA7Lq4vjSsLwzL2nxrwmwtD3re' }

export function cgRoutes(opts: { spot?: number; updatedAtSec?: number; close?: number } = {}): FakeRoute[] {
  const spot = opts.spot ?? 733
  return [
    {
      match: /\/coins\/markets\?/,
      body: [
        { id: SPY.id, symbol: SPY.symbol, name: SPY.name, image: 'i', current_price: spot, price_change_percentage_24h: 0.4, total_volume: 2_000_000 },
        { id: GLD.id, symbol: GLD.symbol, name: GLD.name, image: 'i', current_price: 347, price_change_percentage_24h: null, total_volume: null },
        { id: 'no-solana-xstock', symbol: 'nsx', name: 'Not on Solana', image: 'i', current_price: 1, price_change_percentage_24h: 0, total_volume: 1 },
      ],
    },
    {
      match: /\/coins\/list\?include_platform=true/,
      body: [
        { id: SPY.id, platforms: { solana: SPY.mint, ethereum: '0x1' } },
        { id: GLD.id, platforms: { solana: GLD.mint } },
        { id: 'no-solana-xstock', platforms: { ethereum: '0x2' } },
      ],
    },
    {
      match: /\/simple\/price\?ids=usd-coin/,
      body: { 'usd-coin': { ngn: 1450.5, usd: 1 } },
    },
    {
      match: /\/simple\/price\?ids=solana&/,
      body: { solana: { usd: 200, last_updated_at: opts.updatedAtSec ?? Math.floor(Date.parse('2026-12-07T14:59:00Z') / 1000) } },
    },
    {
      match: /\/simple\/price\?ids=/,
      body: { [SPY.id]: { usd: spot, last_updated_at: opts.updatedAtSec ?? Math.floor(Date.parse('2026-12-07T14:59:00Z') / 1000) } },
    },
    {
      match: /\/market_chart\/range/,
      body: { prices: [[Date.parse('2026-12-04T20:00:00Z'), (opts.close ?? 735) - 1], [Date.parse('2026-12-04T20:55:00Z'), opts.close ?? 735]] },
    },
    { match: /\/market_chart\?/, body: { prices: [[1, 700], [2, 710]] } },
  ]
}

export function jupRoutes(outAmount = '6820000', impact = '0.0001'): FakeRoute[] {
  return [
    {
      match: /\/quote\?/,
      body: {
        inputMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        outputMint: SPY.mint,
        inAmount: '50000000',
        outAmount,
        otherAmountThreshold: String(Math.floor(Number(outAmount) * 0.995)),
        priceImpactPct: impact,
        slippageBps: 50,
        routePlan: [{ swapInfo: { label: 'Byreal' } }],
      },
    },
    { match: /\/swap$/, body: { swapTransaction: 'BASE64TX', lastValidBlockHeight: 123 } },
  ]
}

export const WSOL = 'So11111111111111111111111111111111111111112'
export const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'

/** CoinGecko on-chain token prices by mint. */
export function tokenPriceRoute(prices: Record<string, number>, updatedAtSec = Math.floor(Date.parse('2026-12-07T14:59:00Z') / 1000)): FakeRoute {
  return {
    match: /\/simple\/token_price\/solana\?/,
    body: Object.fromEntries(Object.entries(prices).map(([m, usd]) => [m, { usd, last_updated_at: updatedAtSec }])),
  }
}

/** Jupiter ExactOut quote: the client's token in, exactly the payment out in USDC. Put before jupRoutes. */
export function exactOutRoute(o: { inputMint?: string; inAmount: string; maxIn: string; outAmount?: string; impact?: string }): FakeRoute {
  return {
    match: /swapMode=ExactOut/,
    body: {
      inputMint: o.inputMint ?? WSOL,
      outputMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      inAmount: o.inAmount,
      outAmount: o.outAmount ?? '500000000',
      otherAmountThreshold: o.maxIn,
      priceImpactPct: o.impact ?? '0.001',
      slippageBps: 100,
      swapMode: 'ExactOut',
      routePlan: [{ swapInfo: { label: 'Whirlpool' } }],
    },
  }
}

/** A wallet for sign-in tests: its base58 address and a signer, like a phone wallet's signMessages. */
export function testWallet() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const x = publicKey.export({ format: 'jwk' }).x!
  const owner = bs58.encode(Buffer.from(x, 'base64url'))
  return { owner, sign: (text: string) => sign(null, Buffer.from(text), privateKey) }
}
