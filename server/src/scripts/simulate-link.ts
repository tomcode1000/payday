// Proves an auto-invest link payment works on mainnet without moving money:
// builds the exact transaction a client's wallet would get from POST /pay,
// then asks a mainnet RPC to simulate it (no signatures checked, nothing sent).
//
//   npm run simulate:link            (amount defaults to 500 USDC, 10% invested)
//   npm run simulate:link -- 500 SOL  (the client pays with SOL, or BONK, JUP, WIF, JTO, or any mint)
//
// The "client" is a public mainnet wallet that holds USDC and SOL, used only as
// the simulated payer. The "freelancer" is a brand-new address, so the run also
// proves the freelancer needs no token accounts beforehand.
// Writes docs/runs/<date>-autopay-mainnet-simulation.json.

import { mkdirSync, writeFileSync } from 'node:fs'
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { Connection, Keypair, PublicKey, SystemProgram } from '@solana/web3.js'
import { PAY_TOKENS } from '../../../src/core/pay-with'
import { buildMainnetAutopayTx, buildMainnetPayWithTx, clientMessage, paymentMemo, planAutopay } from '../autopay'
import { planConversion, type ConversionPlan } from '../convert'
import { Web3Chain } from '../chain'
import { CoinGecko } from '../coingecko'
import { Jupiter, USDC_MINT } from '../jupiter'
import { web3MainnetTools } from '../mainnet-tools'
import type { Registration } from '../store'

const conn = new Connection(process.env.MAINNET_RPC_URL ?? 'https://api.mainnet-beta.solana.com', 'confirmed')
const cg = new CoinGecko({ apiKey: process.env.COINGECKO_API_KEY || undefined, keyType: process.env.COINGECKO_KEY_TYPE === 'demo' ? 'demo' : 'pro' })
const jup = new Jupiter()
const chain = new Web3Chain(conn)
const tools = web3MainnetTools(conn)
const total = BigInt(Math.round(Number(process.argv[2] ?? 500) * 1e6))
const payArg = process.argv[3]
/** The freelancer's invest share (basis points): SIM_PERCENT_BPS=3000 for 30%. */
const PERCENT_BPS = Number(process.env.SIM_PERCENT_BPS ?? 1000)
const payMint = payArg ? (PAY_TOKENS.find((t) => t.symbol === payArg.toUpperCase())?.mint ?? payArg) : null

/** A system-owned wallet holding enough of the token the client pays with (and SOL for fees). */
async function findTokenPayer(conv: ConversionPlan): Promise<PublicKey> {
  if (process.env.SIM_PAYER) return new PublicKey(process.env.SIM_PAYER)
  const need = conv.maxIn
  const program = conv.symbol === 'SOL' ? null : await tools.tokenProgram(conv.mint)
  // Fee payers of recent transactions touching the token: active holders.
  const sigs = await conn.getSignaturesForAddress(new PublicKey(conv.mint), { limit: 60 })
  const tried = new Set<string>()
  for (const s of sigs) {
    if (s.err) continue
    const tx = await conn.getParsedTransaction(s.signature, { maxSupportedTransactionVersion: 0 }).catch(() => null)
    const payer = tx?.transaction.message.accountKeys[0]?.pubkey
    if (!payer || tried.has(payer.toBase58())) continue
    tried.add(payer.toBase58())
    const info = await conn.getAccountInfo(payer)
    if (!info?.owner.equals(SystemProgram.programId)) continue
    if (!program) {
      if (BigInt(info.lamports) > need + 100_000_000n) return payer
      continue
    }
    if (info.lamports < 20_000_000) continue
    const ata = getAssociatedTokenAddressSync(new PublicKey(conv.mint), payer, true, program)
    const bal = await conn.getTokenAccountBalance(ata).catch(() => null)
    if (bal && BigInt(bal.value.amount) >= need) return payer
  }
  throw new Error(`No ${conv.symbol} payer found among recent traders; set SIM_PAYER or try a smaller amount.`)
}

/** A system-owned wallet with SOL for fees and enough USDC: a realistic payer for the simulation. */
// Candidates: fee payers of recent transactions that touched the stock token (people who trade it).
async function findPayer(stockMint: PublicKey): Promise<PublicKey> {
  if (process.env.SIM_PAYER) return new PublicKey(process.env.SIM_PAYER)
  const sigs = await conn.getSignaturesForAddress(stockMint, { limit: 40 })
  const tried = new Set<string>()
  for (const s of sigs) {
    if (s.err) continue
    const tx = await conn.getParsedTransaction(s.signature, { maxSupportedTransactionVersion: 0 }).catch(() => null)
    const payer = tx?.transaction.message.accountKeys[0]?.pubkey
    if (!payer || tried.has(payer.toBase58())) continue
    tried.add(payer.toBase58())
    const info = await conn.getAccountInfo(payer)
    if (!info || !info.owner.equals(SystemProgram.programId) || info.lamports < 20_000_000) continue
    const ata = getAssociatedTokenAddressSync(new PublicKey(USDC_MINT), payer, true, TOKEN_PROGRAM_ID)
    const bal = await conn.getTokenAccountBalance(ata).catch(() => null)
    if (bal && BigInt(bal.value.amount) >= total) return payer
  }
  throw new Error('No suitable public payer found; set SIM_PAYER to a wallet holding USDC and SOL, or try a smaller amount.')
}
async function main() {
  const freelancer = Keypair.generate().publicKey
  const reg: Registration = {
    owner: freelancer.toBase58(),
    cluster: 'mainnet',
    pushToken: null,
    percentBps: PERCENT_BPS,
    minPayment: '0',
    currency: 'usd',
    basket: [{ stockId: 'sp500-xstock', weightBps: 10_000 }],
    autoInvest: true,
    updatedAtMs: Date.now(),
  }
  const deps = { cg, jup, decimalsOf: (m: string) => chain.decimals(m) }
  let plan = await planAutopay(deps, reg.owner, 'mainnet', reg, total)
  const liveDecision = plan.decision
  // The simulation's job is to prove the swap path. If the live check says "wait" right now,
  // build the invested version anyway and say so in the record.
  let forced = false
  if (plan.decision !== 'invest') {
    const { runCheck } = await import('../check')
    const invest = (total * BigInt(PERCENT_BPS)) / 10_000n
    const check = await runCheck(deps, 'sp500-xstock', invest)
    plan = { ...plan, invest, keep: total - invest, decision: 'invest', check }
    forced = true
  }
  const chk = plan.check! // the stock side, kept for the record even if the payment falls back to USDC-only
  // A payer holding the token (with 5% headroom over the first quote's worst case).
  const probe = payMint ? await planConversion(deps, 'mainnet', payMint, total) : undefined
  const client = probe ? await findTokenPayer({ ...probe, maxIn: (probe.maxIn * 105n) / 100n }) : await findPayer(new PublicKey(plan.check!.stock.mint))
  const reference = Keypair.generate().publicKey
  let convert: ConversionPlan | undefined
  let tx
  if (payMint) {
    // Exactly what POST /pay does: best route first, smaller route next, USDC-only last.
    const built = await buildMainnetPayWithTx(jup, tools, (m) => planConversion(deps, 'mainnet', payMint, total, m), plan, client, reference)
    tx = built.tx
    plan = built.plan
    convert = built.convert
  } else {
    tx = await buildMainnetAutopayTx(jup, tools, plan, client, reference)
  }

  const stockMint = new PublicKey(chk.stock.mint)
  const stockProgram = await tools.tokenProgram(stockMint.toBase58())
  const freelancerUsdc = getAssociatedTokenAddressSync(new PublicKey(USDC_MINT), freelancer, true, TOKEN_PROGRAM_ID)
  const freelancerStock = getAssociatedTokenAddressSync(stockMint, freelancer, true, stockProgram)

  // Raw JSON-RPC: newer RPC response fields trip web3.js's response validation.
  const res = await fetch(conn.rpcEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'simulateTransaction',
      params: [
        Buffer.from(tx.serialize()).toString('base64'),
        {
          encoding: 'base64',
          sigVerify: false,
          replaceRecentBlockhash: true,
          commitment: 'confirmed',
          accounts: { encoding: 'jsonParsed', addresses: [freelancerUsdc.toBase58(), freelancerStock.toBase58()] },
        },
      ],
    }),
  })
  const rpc = (await res.json()) as { result?: { value: { err: unknown; logs?: string[]; unitsConsumed?: number; accounts?: unknown[] } }; error?: unknown }
  if (!rpc.result) throw new Error(`simulateTransaction failed: ${JSON.stringify(rpc.error)}`)
  const sim = rpc.result
  const amountOf = (a: unknown) => {
    const d = (a as { data?: { parsed?: { info?: { tokenAmount?: { amount?: string } } } } } | null)?.data
    return d?.parsed?.info?.tokenAmount?.amount ?? null
  }
  const [usdcAfter, stockAfter] = (sim.value.accounts ?? []).map(amountOf)

  const out = {
    what: 'Auto-invest link payment, simulated on Solana mainnet (nothing signed or sent)',
    ranAt: new Date().toISOString(),
    rpc: 'mainnet-beta (simulateTransaction, sigVerify=false, replaceRecentBlockhash=true)',
    payment: { totalUsdc: Number(total) / 1e6, investUsdc: Number(plan.invest) / 1e6, keepUsdc: Number(plan.keep) / 1e6, stock: chk.stock },
    liveCheckDecision: liveDecision,
    builtDecision: plan.decision,
    forcedInvestForSimulation: forced,
    check: { verdict: chk.verdict, reasons: chk.reasons, spotUsd: chk.spotUsd, premiumVsSpot: chk.premiumVsSpot, route: chk.route, termsHash: chk.termsHash },
    clientSees: clientMessage(plan, convert),
    memo: paymentMemo(plan, convert),
    paidWith: convert
      ? { symbol: convert.symbol, mint: convert.mint, inAmount: convert.inAmount.toString(), maxIn: convert.maxIn.toString(), decimals: convert.decimals, coingeckoPriceUsd: convert.priceUsd, check: convert.result, termsHash: convert.termsHash }
      : null,
    simulatedPayer: client.toBase58(),
    freelancer: { address: freelancer.toBase58(), note: 'fresh address with no token accounts before this payment' },
    result: {
      err: sim.value.err,
      unitsConsumed: sim.value.unitsConsumed,
      freelancerUsdcAfter: usdcAfter,
      freelancerStockAfter: stockAfter,
      expectedMinStock: chk.quote.otherAmountThreshold,
      transactionBytes: tx.serialize().length,
    },
    logsTail: (sim.value.logs ?? []).slice(-12),
  }
  const day = out.ranAt.slice(0, 10)
  mkdirSync('../docs/runs', { recursive: true })
  const file = `../docs/runs/${day}-autopay-mainnet-simulation${convert ? `-paywith-${convert.symbol.replace(/[^A-Za-z0-9]/g, '').toLowerCase()}` : ''}.json`
  writeFileSync(file, JSON.stringify(out, null, 2) + '\n')
  console.log(JSON.stringify(out.result, null, 2))
  console.log(`decision now: ${liveDecision}${forced ? ' (invest forced for the simulation)' : ''}`)
  console.log(`client sees: ${out.clientSees}`)
  console.log(`wrote ${file}`)
  if (sim.value.err) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
