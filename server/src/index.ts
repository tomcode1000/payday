// Payday server entry point. Configuration comes from environment variables
// (see server/.env.example). Never commit real keys.

import { readFileSync, existsSync } from 'node:fs'
import { Connection, Keypair, PublicKey } from '@solana/web3.js'
import bs58 from 'bs58'
import { formatLocal } from '../../src/core/money'
import { createApp } from './app'
import { loadSessionSecret, makeAuth } from './auth'
import { MinuteLimiter } from './rate-limit'
import { mainnetSeekerSources, makeSeekerLookup } from './seeker'
import { Web3Chain } from './chain'
import { CoinGecko } from './coingecko'
import { DailyLimiter, sendJudgeTx, type JudgeConfig } from './judge'
import { Jupiter, USDC_MINT } from './jupiter'
import { web3MainnetTools } from './mainnet-tools'
import { Pusher } from './push'
import { Store } from './store'
import { Watcher } from './watcher'

const env = process.env
const port = Number(env.PORT ?? 8787)

const cg = new CoinGecko({
  apiKey: env.COINGECKO_API_KEY || undefined,
  keyType: env.COINGECKO_KEY_TYPE === 'demo' ? 'demo' : 'pro',
})
const jup = new Jupiter()
const mainnet = new Connection(env.MAINNET_RPC_URL ?? 'https://api.mainnet-beta.solana.com', 'confirmed')
const devnet = new Connection(env.DEVNET_RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed')
const chains = { mainnet: new Web3Chain(mainnet), devnet: new Web3Chain(devnet) }
const store = new Store(env.STORE_PATH ?? 'data/store.json')

function loadJudge(): JudgeConfig | undefined {
  const file = env.JUDGE_CONFIG ?? 'data/judge-mints.json'
  const secret = env.JUDGE_TREASURY_SECRET
  if (!secret || !existsSync(file)) return undefined
  const mints = JSON.parse(readFileSync(file, 'utf8')) as { testUsdcMint: string; testStocks: Record<string, string> }
  return {
    treasury: Keypair.fromSecretKey(bs58.decode(secret)),
    testUsdcMint: new PublicKey(mints.testUsdcMint),
    testStocks: Object.fromEntries(Object.entries(mints.testStocks).map(([k, v]) => [k, new PublicKey(v)])),
  }
}
const judgeCfg = loadJudge()

const watcher = new Watcher({
  store,
  pusher: new Pusher(),
  chains,
  usdcMint: { mainnet: USDC_MINT, devnet: judgeCfg?.testUsdcMint.toBase58() ?? USDC_MINT },
  localText: async (usd, currency) => formatLocal(usd, await cg.fiatRate(currency), currency),
  stockName: async (id) => (await cg.listStocks()).find((s) => s.id === id)?.name,
  log: (m) => console.log(m),
})

const app = createApp({
  cg,
  jup,
  decimalsOf: (mint) => chains.mainnet.decimals(mint),
  store,
  watcher,
  mainnetTools: web3MainnetTools(mainnet),
  linkLimiter: new DailyLimiter(Number(env.LINK_DAILY_LIMIT ?? 200)),
  publicUrl: env.PUBLIC_URL,
  auth: makeAuth(loadSessionSecret(env.SESSION_SECRET, env.SESSION_SECRET_FILE ?? 'data/session-secret')),
  ipLimiter: new MinuteLimiter(Number(env.IP_PER_MINUTE ?? 120)),
  nonceLimiter: new MinuteLimiter(5),
  trustProxy: env.TRUST_PROXY === '1',
  apkUrl: env.APK_URL,
  androidCerts: (env.ANDROID_CERT_SHA256 ?? '').split(',').map((x) => x.trim()).filter(Boolean),
  seeker: makeSeekerLookup(mainnetSeekerSources(env.MAINNET_RPC_URL ?? 'https://api.mainnet-beta.solana.com')),
  judge: judgeCfg && {
    cfg: judgeCfg,
    connection: devnet,
    send: (tx) => sendJudgeTx(devnet, tx),
    limiter: new DailyLimiter(Number(env.JUDGE_DAILY_LIMIT ?? 40)),
    globalLimiter: new DailyLimiter(Number(env.JUDGE_GLOBAL_DAILY_LIMIT ?? 1500)),
  },
})

for (const reg of store.all()) {
  if (reg.cluster === 'devnet' && !judgeCfg) continue
  // Already registered: history was marked at sign-up, and payments made while the server was down still count.
  watcher.watch(reg, { firstTime: false }).catch((e) => console.error('watch failed', reg.owner, e))
}
watcher.startPolling(Number(env.POLL_MS ?? 20_000))

// In production set BIND_HOST=127.0.0.1 so only the local reverse proxy (Caddy, which adds HTTPS) can reach it.
const host = env.BIND_HOST ?? '0.0.0.0'
app.listen(port, host, () => {
  console.log(`payday server on ${host}:${port} (CoinGecko ${env.COINGECKO_API_KEY ? 'keyed' : 'keyless'}, judge mode ${judgeCfg ? 'on' : 'off'})`)
})
