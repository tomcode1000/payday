// HTTP routes. Dependencies are injected so every route can be tested offline.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { extname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Keypair, PublicKey, Transaction, type Connection } from '@solana/web3.js'
import { AutopayError, autopayLink } from '../../src/core/autopay'
import { toBaseUnits, USDC_DECIMALS } from '../../src/core/money'
import { DEVNET_PAY_TOKENS, PAY_TOKENS, WSOL_MINT } from '../../src/core/pay-with'
import { premiumLimitBps } from '../../src/core/fair-price'
import { buildLedger } from '../../src/core/ledger'
import { research } from '../../src/core/research'
import { RuleError, validateRule } from '../../src/core/split'
import { buildDevnetAutopayTx, buildMainnetAutopayTx, buildMainnetPayWithTx, clientMessage, planAutopay, primaryStock, recordOf, type MainnetTools } from './autopay'
import { ConvertError, planConversion } from './convert'
import { cleanNote, INVOICE_ID, newInvoiceId, renderInvoicePage, type Invoice } from './invoice'
import { CheckError, runCheck, type CheckDeps, type CheckResult } from './check'
import { CoinGeckoError } from './coingecko'
import { buildBuyTx, buildPayTx, DailyLimiter, JudgeError, verifyJudgeTx, type JudgeConfig } from './judge'
import { JupiterError, USDC_MINT } from './jupiter'
import { isExpoPushToken } from './push'
import type { Cluster, Registration, Store } from './store'
import { payeeLabel } from '../../src/core/seeker'
import { randomBytes } from 'node:crypto'
import { AuthError, bearer, type Auth } from './auth'
import { clientIp, type MinuteLimiter } from './rate-limit'
import type { SeekerLookup } from './seeker'
import type { Watcher } from './watcher'

export interface AppDeps extends CheckDeps {
  store: Store
  watcher: Pick<Watcher, 'watch' | 'scan'> & Partial<Pick<Watcher, 'unwatch'>>
  judge?: {
    cfg: JudgeConfig
    connection: Pick<Connection, 'getLatestBlockhash'>
    send: (tx: Transaction) => Promise<string>
    limiter?: DailyLimiter
    /** Cap on test-mode actions across all wallets per day, so new wallets cannot drain the treasury. */
    globalLimiter?: DailyLimiter
  }
  /** v2 auto-invest links on mainnet: blockhash, lookup tables, token programs. */
  mainnetTools?: MainnetTools
  /** Caps how many link transactions one recipient's link can build per day. */
  linkLimiter?: DailyLimiter
  /** Public https URL of this server; used for the icon wallets show on the link. */
  publicUrl?: string
  /** The freelancer's .skr name and Seeker Genesis Token, read from mainnet. */
  seeker?: SeekerLookup
  /** Wallet sign-in. When set, routes that change a wallet's data need that wallet's session. */
  auth?: Auth
  /** Requests per minute per client IP (everything but /health and the icon). */
  ipLimiter?: MinuteLimiter
  /** Behind our reverse proxy: take the client IP from the proxy's X-Forwarded-For entry. */
  trustProxy?: boolean
  /** Extra Android signing-key fingerprints for assetlinks.json (e.g. the dApp Store release key). */
  androidCerts?: string[]
  /** Where /download/android sends people: the newest APK (e.g. the EAS build link). */
  apkUrl?: string
  /** Serve the landing page (../../site) at / . On by default. */
  site?: boolean
  /** Sign-in nonces per minute per wallet. */
  nonceLimiter?: MinuteLimiter
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const MAX_BODY = 64 * 1024
const MAX_USDC = 10_000n * 1_000_000n

export function isPubkey(s: unknown): s is string {
  if (typeof s !== 'string' || s.length < 32 || s.length > 44) return false
  try {
    new PublicKey(s)
    return true
  } catch {
    return false
  }
}

function parseUsdc(v: unknown): bigint {
  if (typeof v !== 'string' && typeof v !== 'number') throw new HttpError(400, 'usdc is required')
  let amt: bigint
  try {
    amt = toBaseUnits(String(v), USDC_DECIMALS)
  } catch (e) {
    throw new HttpError(400, (e as Error).message)
  }
  if (amt <= 0n) throw new HttpError(400, 'Amount must be positive.')
  if (amt > MAX_USDC) throw new HttpError(400, 'Amount too large.')
  return amt
}

function cluster(v: unknown): Cluster {
  if (v === 'mainnet' || v === 'devnet') return v
  throw new HttpError(400, 'cluster must be mainnet or devnet')
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0
  const chunks: Buffer[] = []
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > MAX_BODY) throw new HttpError(413, 'Body too large')
    chunks.push(c as Buffer)
  }
  if (chunks.length === 0) return {}
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error()
    return v
  } catch {
    throw new HttpError(400, 'Invalid JSON')
  }
}

// The app's browser preview runs on another origin. Nothing here uses cookies, so * is safe.
// Sessions travel in the Authorization header (never cookies), so other sites cannot ride on them.
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization', 'access-control-allow-methods': 'GET, POST, OPTIONS' }

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json', ...CORS })
  res.end(JSON.stringify(body, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)))
}

/** A link payment's decision as the app shows it (no raw quote). */
function previewOf(plan: Awaited<ReturnType<typeof planAutopay>>) {
  return {
    decision: plan.decision,
    total: plan.total.toString(),
    invest: plan.invest.toString(),
    keep: plan.keep.toString(),
    stockId: plan.stockId,
    reasons: plan.reasons,
    check: plan.check ? publicCheck(plan.check) : null,
    attribution: 'Price data by CoinGecko',
  }
}

/** What the app shows; the raw Jupiter quote stays on the server. */
export function publicCheck(c: CheckResult) {
  const { quote: _quote, ...rest } = c
  return { ...rest, attribution: 'Price data by CoinGecko' }
}

export function createApp(d: AppDeps): Server {
  const routes: Record<string, (req: IncomingMessage, url: URL) => Promise<unknown>> = {
    'GET /health': async () => ({ ok: true, judgeMode: Boolean(d.judge) }),

    // ---- wallet sign-in (free message signature, not a transaction) ----
    'POST /auth/nonce': async (req) => {
      if (!d.auth) throw new HttpError(404, 'Sign-in is not configured on this server.')
      const body = await readJson(req)
      if (!isPubkey(body.owner)) throw new HttpError(400, 'owner must be a wallet address')
      if (d.nonceLimiter && !d.nonceLimiter.take(body.owner)) throw new HttpError(429, 'Too many sign-in attempts. Wait a minute.')
      return d.auth.nonce(body.owner)
    },

    'POST /auth/verify': async (req) => {
      if (!d.auth) throw new HttpError(404, 'Sign-in is not configured on this server.')
      const body = await readJson(req)
      if (!isPubkey(body.owner)) throw new HttpError(400, 'owner must be a wallet address')
      if (typeof body.signature !== 'string' || body.signature.length > 4096) throw new HttpError(400, 'signature is required')
      return d.auth.verify(body.owner, body.signature)
    },

    // The freelancer's .skr name and Seeker Genesis Token, read from mainnet with the same rule the payment page uses.
    'GET /seeker': async (_req, url) => {
      const owner = url.searchParams.get('owner')
      if (!isPubkey(owner)) throw new HttpError(400, 'owner must be a wallet address')
      return d.seeker ? await d.seeker(owner) : { name: null, genesis: false }
    },

    'GET /stocks': async () => ({ stocks: await d.cg.listStocks(), attribution: 'Data by CoinGecko' }),

    'GET /rate': async (_req, url) => {
      const currency = url.searchParams.get('currency') ?? 'usd'
      return { currency: currency.toLowerCase(), perUsd: await d.cg.fiatRate(currency) }
    },

    // SOL's price, so the app's balance counts the SOL in the wallet too.
    'GET /price/sol': async () => {
      const sol = (await d.cg.spot(['solana'])).get('solana')
      if (!sol) throw new HttpError(502, 'No SOL price from CoinGecko right now.')
      return { usd: sol.usd, attribution: 'Data by CoinGecko' }
    },

    // Stock research: 90 days of CoinGecko history (cached up to 30 min, past days don't change)
    // plus the live price as the newest point, so every open reflects the price now.
    'GET /research': async (_req, url) => {
      const id = url.searchParams.get('id') ?? ''
      if (!/^[a-z0-9-]{2,80}$/.test(id)) throw new HttpError(400, 'Bad id')
      const [prices, spot, stocks] = await Promise.all([
        d.cg.history(id, 90),
        d.cg.spot([id]).catch(() => new Map()),
        d.cg.listStocks().catch(() => []),
      ])
      const live = spot.get(id)
      const last = prices.at(-1)?.[0] ?? 0
      const series: [number, number][] = live && live.updatedAtMs > last ? [...prices, [live.updatedAtMs, live.usd]] : prices
      return {
        id,
        research: research(series, stocks.find((s) => s.id === id)?.volume24h ?? null),
        priceUsd: live?.usd ?? series.at(-1)?.[1] ?? null,
        priceAtMs: live?.updatedAtMs ?? null,
        checkedAtMs: (d.now ?? Date.now)(),
        attribution: 'Price data by CoinGecko',
      }
    },

    'GET /history': async (_req, url) => {
      const id = url.searchParams.get('id') ?? ''
      const days = Math.min(90, Math.max(1, Number(url.searchParams.get('days') ?? 30) || 30))
      if (!/^[a-z0-9-]{2,80}$/.test(id)) throw new HttpError(400, 'Bad id')
      return { id, days, prices: await d.cg.history(id, days) }
    },

    'POST /check': async (req) => {
      const body = await readJson(req)
      const stockId = String(body.stockId ?? '')
      return publicCheck(await runCheck(d, stockId, parseUsdc(body.usdc), body.maxPremiumBps))
    },

    // Mainnet: the server re-runs the check itself; a client-supplied quote is never trusted.
    'POST /swap': async (req) => {
      const body = await readJson(req)
      if (!isPubkey(body.owner)) throw new HttpError(400, 'owner must be a wallet address')
      const check = await runCheck(d, String(body.stockId ?? ''), parseUsdc(body.usdc), body.maxPremiumBps)
      if (check.verdict === 'block') throw new HttpError(409, check.reasons.join(' '))
      if (check.verdict === 'wait' && body.force !== true) throw new HttpError(409, check.reasons.join(' '))
      const { tx } = await d.jup.swapTransaction(check.quote, body.owner)
      return { tx, check: publicCheck(check) }
    },

    // Delete my data: only the wallet's own session can do this. Payments on Solana are public and stay.
    'POST /forget': async (req) => {
      const body = await readJson(req)
      if (!isPubkey(body.owner)) throw new HttpError(400, 'owner must be a wallet address')
      requireOwner(req, body.owner)
      d.watcher.unwatch?.(body.owner)
      return { deleted: d.store.forget(body.owner) }
    },

    'POST /register': async (req) => {
      const body = await readJson(req)
      if (!isPubkey(body.owner)) throw new HttpError(400, 'owner must be a wallet address')
      requireOwner(req, body.owner)
      const pushToken = body.pushToken == null ? null : String(body.pushToken)
      if (pushToken && !isExpoPushToken(pushToken)) throw new HttpError(400, 'Bad push token')
      const reg: Registration = {
        owner: body.owner,
        cluster: cluster(body.cluster),
        pushToken,
        percentBps: Number(body.percentBps ?? 1000),
        minPayment: parseUsdcOrZero(body.minPayment),
        currency: String(body.currency ?? 'usd').toLowerCase(),
        basket: parseBasket(body.basket),
        autoInvest: body.autoInvest === true,
        maxPremiumBps: premiumLimitBps(body.maxPremiumBps),
        updatedAtMs: Date.now(),
      }
      if (!/^[a-z]{3,4}$/.test(reg.currency)) throw new HttpError(400, 'Bad currency')
      validateRule({ percentBps: reg.percentBps, minPayment: BigInt(reg.minPayment), maxSave: null, basket: reg.basket })
      const firstTime = !d.store.get(reg.owner, reg.cluster)
      d.store.upsert(reg)
      await d.watcher.watch(reg, { firstTime })
      return { ok: true, registration: reg }
    },

    'GET /events': async (_req, url) => {
      const owner = url.searchParams.get('owner')
      if (!isPubkey(owner)) throw new HttpError(400, 'owner must be a wallet address')
      const c = url.searchParams.get('cluster')
      return { events: d.store.events(owner, c ? cluster(c) : undefined) }
    },

    'POST /saved': async (req) => {
      const body = await readJson(req)
      if (!isPubkey(body.owner)) throw new HttpError(400, 'owner must be a wallet address')
      requireOwner(req, body.owner)
      if (typeof body.signature !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(body.signature)) {
        throw new HttpError(400, 'Bad signature')
      }
      d.store.log({
        kind: 'save',
        owner: body.owner,
        cluster: cluster(body.cluster),
        signature: body.signature,
        amount: String(parseUsdc(body.usdc)),
        detail: {
          stockId: String(body.stockId ?? ''),
          termsHash: String(body.termsHash ?? ''),
          ...(typeof body.from === 'string' && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(body.from) ? { from: body.from } : {}),
        },
        atMs: Date.now(),
      })
      return { ok: true }
    },

    // The Skipped ledger: every payment, saved or skipped, with skipped ones valued at today's CoinGecko price.
    'GET /ledger': async (_req, url) => {
      const owner = url.searchParams.get('owner')
      if (!isPubkey(owner)) throw new HttpError(400, 'owner must be a wallet address')
      const c = cluster(url.searchParams.get('cluster'))
      const stockId = url.searchParams.get('stockId') ?? 'sp500-xstock'
      if (!/^[a-z0-9-]{2,80}$/.test(stockId)) throw new HttpError(400, 'Bad stockId')
      const bps = Number(url.searchParams.get('bps') ?? 1000)
      if (!Number.isInteger(bps) || bps < 1 || bps > 10_000) throw new HttpError(400, 'Bad bps')
      const events = d.store.events(owner, c)
      const payments = events
        .filter((e) => e.kind === 'payment' && e.signature && e.amount)
        .slice(0, 20)
        .map((e) => ({ signature: e.signature!, atMs: e.atMs, amount: BigInt(e.amount!) }))
      const saves = events
        .filter((e) => e.kind === 'save' && e.amount)
        .map((e) => ({ from: typeof e.detail?.from === 'string' ? e.detail.from : undefined, atMs: e.atMs, amount: BigInt(e.amount!) }))
      const savedFrom = new Set(saves.map((s) => s.from))
      const priceAt = new Map<string, number>()
      for (const p of payments) {
        if (savedFrom.has(p.signature)) continue
        const v = await d.cg.priceAt(stockId, p.atMs).catch(() => null)
        if (v != null) priceAt.set(p.signature, v)
      }
      const now = (await d.cg.spot([stockId]).catch(() => new Map())).get(stockId)?.usd ?? null
      return { stockId, priceNowUsd: now, ...buildLedger(payments, saves, bps, priceAt, now), attribution: 'Price data by CoinGecko' }
    },

    'POST /scan': async (req) => {
      const body = await readJson(req)
      if (!isPubkey(body.owner)) throw new HttpError(400, 'owner must be a wallet address')
      requireOwner(req, body.owner)
      return { found: await d.watcher.scan(body.owner, cluster(body.cluster)) }
    },

    // ---- v2: auto-invest links (Solana Pay transaction requests) ----

    // The wallet shows this label and icon before it asks for the transaction.
    // With a .skr name the client sees who they are paying before they even connect: "Pay tolu.skr".
    'GET /pay': async (req, url) => {
      const to = url.searchParams.get('to')
      const id = isPubkey(to) && d.seeker ? await d.seeker(to) : null
      return { label: id?.name ? `Pay ${id.name} · Payday` : 'Payday', icon: `${originOf(req, d.publicUrl)}/icon.png` }
    },

    // A shareable https payment page for a link payment (solana: links are not clickable in chat apps).
    'POST /invoice': async (req) => {
      const body = await readJson(req)
      if (!isPubkey(body.owner)) throw new HttpError(400, 'owner must be a wallet address')
      requireOwner(req, body.owner)
      const c = cluster(body.cluster)
      parseUsdc(body.amount)
      const amount = String(body.amount).trim()
      if (d.linkLimiter && !d.linkLimiter.take(`invoice:${c}:${body.owner}`)) throw new HttpError(429, 'Too many payment pages today.')
      const inv: Invoice = { id: newInvoiceId(), owner: body.owner, cluster: c, amount, note: cleanNote(body.note), createdAtMs: Date.now() }
      d.store.putInvoice(inv)
      return { id: inv.id, url: `${originOf(req, d.publicUrl)}/i/${inv.id}` }
    },

    'GET /invoice/status': async (_req, url) => {
      const id = url.searchParams.get('id') ?? ''
      const inv = INVOICE_ID.test(id) ? d.store.getInvoice(id) : undefined
      if (!inv) throw new HttpError(404, 'No such payment page')
      return inv.paid
        ? { paid: true, invested: inv.paid.invested, invest: inv.paid.invest ?? null, signature: inv.paid.signature, paidWith: inv.paid.paidWith ?? null }
        : { paid: false }
    },

    // The client's wallet sends its address; we answer with the one transaction it signs.
    'POST /pay': async (req, url) => {
      const to = url.searchParams.get('to')
      if (!isPubkey(to)) throw new HttpError(400, 'to must be a wallet address')
      const c = cluster(url.searchParams.get('cluster'))
      const total = parseUsdc(url.searchParams.get('amount'))
      const body = await readJson(req)
      if (!isPubkey(body.account)) throw new HttpError(400, 'account must be a wallet address')
      if (body.account === to) throw new HttpError(400, 'You cannot pay yourself through your own link.')
      if (d.linkLimiter && !d.linkLimiter.take(`${c}:${to}`)) throw new HttpError(429, 'This link has been used too many times today.')
      const invoiceId = invoiceFor(url.searchParams.get('invoice'), to, c, total)
      const pay = payToken(url.searchParams.get('pay'), c)
      const client = new PublicKey(body.account)
      let plan = await planAutopay(d, to, c, d.store.get(to, c), total)
      const payee = payeeLabel(to, d.seeker ? await d.seeker(to) : null)
      const reference = Keypair.generate().publicKey
      let transaction: string
      if (c === 'devnet') {
        const j = requireJudge()
        // Paying with devnet SOL: converted at CoinGecko's live SOL price.
        const convert = pay ? await planConversion(d, 'devnet', pay, total) : undefined
        if (convert && !convert.result.ok) throw new ConvertError(convert.result.reasons.join(' '))
        const { blockhash } = await j.connection.getLatestBlockhash()
        const { tx, stockOut } = buildDevnetAutopayTx(j.cfg, plan, client, reference, blockhash, convert)
        transaction = tx.serialize({ requireAllSignatures: false }).toString('base64')
        const stockMint = j.cfg.testStocks[plan.stockId]
        d.store.putAutopay({ ...recordOf(plan, reference, Date.now(), plan.decision === 'invest' && stockMint ? { stockMint, stockOut } : undefined, convert), invoiceId })
        return { transaction, message: clientMessage(plan, convert, payee) }
      }
      if (!d.mainnetTools) throw new HttpError(503, 'Mainnet links are not configured on this server.')
      if (pay) {
        // Paying with another token: converted to exactly the payment in the same transaction.
        const built = await buildMainnetPayWithTx(d.jup, d.mainnetTools, (m) => planConversion(d, 'mainnet', pay, total, m), plan, client, reference)
        plan = built.plan
        transaction = Buffer.from(built.tx.serialize()).toString('base64')
        d.store.putAutopay({ ...recordOf(plan, reference, Date.now(), undefined, built.convert), invoiceId })
        return { transaction, message: clientMessage(plan, built.convert, payee) }
      }
      const tx = await buildMainnetAutopayTx(d.jup, d.mainnetTools, plan, client, reference)
      transaction = Buffer.from(tx.serialize()).toString('base64')
      d.store.putAutopay({ ...recordOf(plan, reference, Date.now()), invoiceId })
      return { transaction, message: clientMessage(plan, undefined, payee) }
    },

    // What a client paying `amount` through the link right now would trigger. Read-only.
    'GET /pay/preview': async (_req, url) => {
      const to = url.searchParams.get('to')
      if (!isPubkey(to)) throw new HttpError(400, 'to must be a wallet address')
      const c = cluster(url.searchParams.get('cluster'))
      const plan = await planAutopay(d, to, c, d.store.get(to, c), parseUsdc(url.searchParams.get('amount')))
      return previewOf(plan)
    },

    // Judge mode: a demo client pays the judge through their own link (treasury plays the client).
    'POST /judge/link-pay': async (req) => {
      const j = requireJudge()
      const body = await readJson(req)
      if (!isPubkey(body.owner)) throw new HttpError(400, 'owner must be a wallet address')
      requireOwner(req, body.owner)
      limit(j, body.owner)
      const total = body.usdc == null ? 500_000_000n : parseUsdc(body.usdc)
      if (total > 5_000n * 1_000_000n) throw new HttpError(400, 'Demo payments are capped at 5000 test USDC.')
      const invoiceId = invoiceFor(typeof body.invoice === 'string' ? body.invoice : null, body.owner, 'devnet', total)
      const pay = payToken(typeof body.pay === 'string' ? body.pay : null, 'devnet')
      const plan = await planAutopay(d, body.owner, 'devnet', d.store.get(body.owner, 'devnet'), total)
      const convert = pay ? await planConversion(d, 'devnet', pay, total) : undefined
      if (convert && !convert.result.ok) throw new ConvertError(convert.result.reasons.join(' '))
      const reference = Keypair.generate().publicKey
      const { blockhash } = await j.connection.getLatestBlockhash()
      const { tx, stockOut } = buildDevnetAutopayTx(j.cfg, plan, j.cfg.treasury.publicKey, reference, blockhash, convert)
      const stockMint = j.cfg.testStocks[plan.stockId]
      d.store.putAutopay({ ...recordOf(plan, reference, Date.now(), plan.decision === 'invest' && stockMint ? { stockMint, stockOut } : undefined, convert), invoiceId })
      const signature = await j.send(tx)
      return {
        signature,
        cluster: 'devnet',
        ...previewOf(plan),
        stockOut: stockOut.toString(),
        paidWith: convert ? { symbol: convert.symbol, amount: convert.inAmount.toString(), decimals: convert.decimals, priceUsd: convert.priceUsd } : null,
      }
    },

    'GET /judge/config': async () => {
      const j = requireJudge()
      return {
        cluster: 'devnet',
        testUsdcMint: j.cfg.testUsdcMint.toBase58(),
        testStocks: Object.fromEntries(Object.entries(j.cfg.testStocks).map(([k, v]) => [k, v.toBase58()])),
        treasury: j.cfg.treasury.publicKey.toBase58(),
        note: 'Devnet test tokens. Prices come from CoinGecko live data; no real money moves.',
      }
    },

    'POST /judge/pay': async (req) => {
      const j = requireJudge()
      const body = await readJson(req)
      if (!isPubkey(body.owner)) throw new HttpError(400, 'owner must be a wallet address')
      requireOwner(req, body.owner)
      limit(j, body.owner)
      const amount = body.usdc == null ? 500_000_000n : parseUsdc(body.usdc)
      if (amount > 5_000n * 1_000_000n) throw new HttpError(400, 'Demo payments are capped at 5000 test USDC.')
      const { blockhash } = await j.connection.getLatestBlockhash()
      const signature = await j.send(buildPayTx(j.cfg, new PublicKey(body.owner), amount, blockhash))
      return { signature, cluster: 'devnet', amount: amount.toString() }
    },

    'POST /judge/buy': async (req) => {
      const j = requireJudge()
      const body = await readJson(req)
      if (!isPubkey(body.owner)) throw new HttpError(400, 'owner must be a wallet address')
      requireOwner(req, body.owner)
      limit(j, body.owner)
      const stockId = String(body.stockId ?? '')
      if (!j.cfg.testStocks[stockId]) throw new HttpError(400, `Test mode supports: ${Object.keys(j.cfg.testStocks).join(', ')}`)
      const usdc = parseUsdc(body.usdc)
      // The decision uses live mainnet data (Jupiter + CoinGecko); only settlement is on devnet.
      const check = await runCheck(d, stockId, usdc, body.maxPremiumBps)
      if (check.verdict === 'block') throw new HttpError(409, check.reasons.join(' '))
      if (check.verdict === 'wait' && body.force !== true) throw new HttpError(409, check.reasons.join(' '))
      if (check.spotUsd == null) throw new HttpError(409, 'No CoinGecko price.')
      const { blockhash } = await j.connection.getLatestBlockhash()
      const { tx, stockOut } = buildBuyTx(j.cfg, new PublicKey(body.owner), stockId, usdc, check.spotUsd, check.termsHash, blockhash)
      return {
        tx: tx.serialize({ requireAllSignatures: false }).toString('base64'),
        stockOut: stockOut.toString(),
        check: publicCheck(check),
      }
    },

    'POST /judge/submit': async (req) => {
      const j = requireJudge()
      const body = await readJson(req)
      if (typeof body.tx !== 'string') throw new HttpError(400, 'tx is required')
      let tx: Transaction
      try {
        tx = Transaction.from(Buffer.from(body.tx, 'base64'))
      } catch {
        throw new HttpError(400, 'Not a transaction')
      }
      verifyJudgeTx(j.cfg, tx)
      return { signature: await j.send(tx), cluster: 'devnet' }
    },
  }

  /** The token a link is paid with: none (plain USDC) or a mint; test mode takes devnet SOL only. */
  function payToken(v: string | null, c: Cluster): string | undefined {
    if (v == null || v === '' || v === 'USDC') return undefined
    const mint = v === 'SOL' ? WSOL_MINT : v
    if (!isPubkey(mint)) throw new HttpError(400, 'pay must be a token mint')
    if (c === 'devnet' && mint === d.judge?.cfg.testUsdcMint.toBase58()) return undefined
    if (c === 'mainnet' && mint === USDC_MINT) return undefined
    return mint
  }

  /** A payment page id from a link must exist and match the link's recipient, cluster and amount. */
  function invoiceFor(id: string | null, to: string, c: Cluster, total: bigint): string | undefined {
    if (id == null) return undefined
    const inv = INVOICE_ID.test(id) ? d.store.getInvoice(id) : undefined
    if (!inv || inv.owner !== to || inv.cluster !== c || toBaseUnits(inv.amount, USDC_DECIMALS) !== total) {
      throw new HttpError(400, 'This payment link does not match its payment page.')
    }
    return inv.id
  }

  async function invoicePage(id: string, origin: string, scriptNonce?: string): Promise<string | null> {
    const inv = INVOICE_ID.test(id) ? d.store.getInvoice(id) : undefined
    if (!inv) return null
    const reg = d.store.get(inv.owner, inv.cluster)
    const stockId = reg ? primaryStock(reg) : 'sp500-xstock'
    const stockName = (await d.cg.listStocks().catch(() => [])).find((s) => s.id === stockId)?.name ?? 'US stocks'
    const server = origin
    return renderInvoicePage({
      invoice: inv,
      link: autopayLink({ server, owner: inv.owner, cluster: inv.cluster, amount: inv.amount, invoice: inv.id }),
      payWith: (inv.cluster === 'devnet' ? DEVNET_PAY_TOKENS : PAY_TOKENS).map((t) => ({
        symbol: t.symbol,
        link: autopayLink({ server, owner: inv.owner, cluster: inv.cluster, amount: inv.amount, invoice: inv.id, pay: t.mint }),
      })),
      investBps: reg?.autoInvest ? reg.percentBps : null,
      stockName,
      seeker: d.seeker ? await d.seeker(inv.owner) : undefined,
      scriptNonce,
    })
  }

  function requireJudge() {
    if (!d.judge) throw new HttpError(404, 'Test mode is not configured on this server')
    return d.judge
  }

  function limit(j: NonNullable<AppDeps['judge']>, owner: string) {
    if (j.limiter && !j.limiter.take(owner)) throw new HttpError(429, 'Daily test-mode limit reached for this wallet.')
    if (j.globalLimiter && !j.globalLimiter.take('all')) throw new HttpError(429, 'Test mode is busy today. Try again tomorrow.')
  }

  /** The request must carry a session for `owner` (when sign-in is configured). */
  function requireOwner(req: IncomingMessage, owner: string) {
    if (!d.auth) return
    const who = d.auth.ownerOf(bearer(req.headers.authorization))
    if (!who) throw new HttpError(401, 'Sign in with your wallet first.')
    if (who !== owner) throw new HttpError(403, 'This session belongs to a different wallet.')
  }

  return createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS)
      return res.end()
    }
    const url = new URL(req.url ?? '/', 'http://local')
    // HEAD is answered like GET (Node sends no body): link checkers such as the dApp Store portal use it.
    const isGet = req.method === 'GET' || req.method === 'HEAD'
    if (d.ipLimiter && url.pathname !== '/health' && url.pathname !== '/icon.png' && !d.ipLimiter.take(clientIp(req, d.trustProxy === true))) {
      return json(res, 429, { error: 'Too many requests. Wait a minute.' })
    }
    // Android Digital Asset Links: proves the Payday app (this package, signed with this key) belongs to
    // this domain, so wallets can show it as verified when it connects.
    if (isGet && url.pathname === '/download/android') {
      res.writeHead(302, { location: d.apkUrl || 'https://github.com/tomcode1000/payday/releases/latest', 'cache-control': 'no-store' })
      return res.end()
    }
    const page = isGet && d.site !== false ? siteFile(url.pathname) : null
    if (page) {
      res.writeHead(200, { 'content-type': page.type, 'cache-control': 'public, max-age=600', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' })
      return res.end(page.body)
    }
    if (isGet && url.pathname === '/.well-known/assetlinks.json') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600' })
      return res.end(JSON.stringify(assetLinks(d.androidCerts)))
    }
    if (isGet && url.pathname === '/icon.png') {
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400', ...CORS })
      return res.end(icon())
    }
    const pageId = isGet ? /^\/i\/([1-9A-HJ-NP-Za-km-z]{10,16})$/.exec(url.pathname)?.[1] : undefined
    if (pageId) {
      // A fresh nonce per page: only our own inline script runs; no other scripts, frames, forms or plugins.
      const scriptNonce = randomBytes(16).toString('base64')
      const headers = {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'x-frame-options': 'DENY',
        'content-security-policy': `default-src 'none'; script-src 'nonce-${scriptNonce}'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      }
      try {
        const html = await invoicePage(pageId, originOf(req, d.publicUrl), scriptNonce)
        res.writeHead(html ? 200 : 404, headers)
        return res.end(html ?? '<!DOCTYPE html><title>Payday</title><p>This payment page does not exist.</p>')
      } catch (e) {
        console.error(e)
        res.writeHead(500, headers)
        return res.end('<!DOCTYPE html><title>Payday</title><p>Something went wrong. Try again.</p>')
      }
    }
    const handler = routes[`${req.method} ${url.pathname}`]
    if (!handler) return json(res, 404, { error: 'Not found' })
    try {
      json(res, 200, await handler(req, url))
    } catch (e) {
      const err = e as Error
      const status =
        e instanceof HttpError
          ? e.status
          : e instanceof AuthError
            ? e.status
          : e instanceof RuleError || e instanceof CheckError || e instanceof JudgeError || e instanceof AutopayError || e instanceof ConvertError
            ? 400
            : e instanceof JupiterError || e instanceof CoinGeckoError
              ? 502
              : 500
      json(res, status, { error: status === 500 ? 'Internal error' : err.message })
      if (status === 500) console.error(err)
    }
  })
}

/** This server's public origin: PUBLIC_URL if set, else the request's own host (Caddy sets X-Forwarded-Proto). */
export function originOf(req: IncomingMessage, publicUrl?: string): string {
  if (publicUrl) return publicUrl.replace(/\/+$/, '')
  const host = String(req.headers.host ?? '')
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) throw new HttpError(400, 'Bad host')
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https' ? 'https' : 'http'
  return `${proto}://${host}`
}

/** The Payday Android app and its signing-key fingerprint (the EAS build key; add the dApp Store key if it differs). */
export const ANDROID_PACKAGE = 'com.toleexxzy.payday'
export const ANDROID_CERTS = ['F3:0D:03:25:8B:BB:C0:C1:BC:FA:D1:4D:99:C1:7D:14:5B:85:75:A5:13:51:85:E9:8D:D1:D3:75:2D:52:CA:1D']

export function assetLinks(extra: string[] = []) {
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'],
      target: { namespace: 'android_app', package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: [...new Set([...ANDROID_CERTS, ...extra])] },
    },
  ]
}

// The landing page. Only files that exist in site/ at startup are served, looked up by exact path,
// so a request can never reach outside that folder.
const SITE_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
}
let siteFiles: Map<string, { type: string; body: Buffer }> | null = null
function loadSite() {
  const files = new Map<string, { type: string; body: Buffer }>()
  const root = fileURLToPath(new URL('../../site/', import.meta.url))
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name)
      if (e.isDirectory()) walk(full)
      else if (SITE_TYPES[extname(e.name)]) files.set('/' + relative(root, full).split(sep).join('/'), { type: SITE_TYPES[extname(e.name)], body: readFileSync(full) })
    }
  }
  if (existsSync(root)) walk(root)
  return files
}
export function siteFile(pathname: string) {
  siteFiles ??= loadSite()
  return siteFiles.get(pathname === '/' ? '/index.html' : pathname) ?? null
}

let iconBytes: Buffer | null = null
function icon(): Buffer {
  return (iconBytes ??= readFileSync(new URL('../../assets/images/icon.png', import.meta.url)))
}

/** A basket from the app: at most 10 items, each a CoinGecko-style id and a whole-number weight. */
function parseBasket(v: unknown): Registration['basket'] {
  if (v == null) return [{ stockId: 'sp500-xstock', weightBps: 10_000 }]
  if (!Array.isArray(v) || v.length === 0 || v.length > 10) throw new HttpError(400, 'Bad basket')
  return v.map((item) => {
    const it = item as { stockId?: unknown; weightBps?: unknown }
    if (typeof item !== 'object' || item === null || typeof it.stockId !== 'string' || !/^[a-z0-9-]{2,80}$/.test(it.stockId) || typeof it.weightBps !== 'number') {
      throw new HttpError(400, 'Bad basket')
    }
    return { stockId: it.stockId, weightBps: it.weightBps }
  })
}

function parseUsdcOrZero(v: unknown): string {
  if (v == null || v === '') return '0'
  try {
    return toBaseUnits(String(v), USDC_DECIMALS).toString()
  } catch (e) {
    throw new HttpError(400, (e as Error).message)
  }
}

