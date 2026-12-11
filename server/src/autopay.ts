// Auto-invest links (Payday v2): the client pays through the freelancer's
// Solana Pay transaction-request link, and Payday's server builds that one
// payment so the saved share is invested on the way in.
//
//   price fair  -> keep share lands as USDC, invest share is swapped (Jupiter)
//                  and the stock token is delivered to the freelancer's wallet
//   price not   -> the whole payment lands as USDC; the normal "invest?" push follows
//
// The freelancer signs nothing: the client signs one payment. The freelancer's
// keys never leave their wallet, and Payday never holds funds.

import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToCheckedInstruction,
  createTransferCheckedInstruction,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token'
import { createMemoInstruction } from '@solana/spl-memo'
import {
  ComputeBudgetProgram,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  type AddressLookupTableAccount,
} from '@solana/web3.js'
import { autopayMemo, splitPayment } from '../../src/core/autopay'
import { fromBaseUnits } from '../../src/core/money'
import { conversionMemo, formatTokenAmount, WSOL_MINT } from '../../src/core/pay-with'
import { combinedTermsHash, ConvertError, type ConversionPlan } from './convert'
import { runCheck, type CheckDeps, type CheckResult } from './check'
import { stockAmountFor, TEST_STOCK_DECIMALS, TEST_USDC_DECIMALS, type JudgeConfig } from './judge'
import { USDC_MINT, type JupIx, type JupSwapInstructions } from './jupiter'
import type { Cluster, Registration } from './store'

export type AutopayDecision = 'invest' | 'off' | 'small' | 'wait' | 'block' | 'unavailable'

export interface AutopayPlan {
  owner: string
  cluster: Cluster
  total: bigint
  invest: bigint
  keep: bigint
  stockId: string
  decision: AutopayDecision
  reasons: string[]
  /** Set when decision is 'invest'. */
  check?: CheckResult
}

/** The stock an auto-invest link buys: the heaviest in the freelancer's basket. */
export function primaryStock(reg: Registration): string {
  return [...reg.basket].sort((a, b) => b.weightBps - a.weightBps)[0]?.stockId ?? 'sp500-xstock'
}

/**
 * Decide, at the moment the client opens the link, whether this payment is invested.
 * Anything short of a clean "buy" verdict lands the whole payment as USDC.
 */
export async function planAutopay(deps: CheckDeps, owner: string, cluster: Cluster, reg: Registration | undefined, total: bigint): Promise<AutopayPlan> {
  const base = { owner, cluster, total }
  if (!reg || !reg.autoInvest) {
    return { ...base, invest: 0n, keep: total, stockId: reg ? primaryStock(reg) : 'sp500-xstock', decision: 'off', reasons: ['Auto-invest is off.'] }
  }
  const stockId = primaryStock(reg)
  const split = splitPayment(total, reg.percentBps)
  if (split.invest === 0n) return { ...base, invest: 0n, keep: total, stockId, decision: 'small', reasons: ['Share too small to invest.'] }
  let check: CheckResult
  try {
    check = await runCheck(deps, stockId, split.invest, reg.maxPremiumBps)
  } catch (e) {
    return { ...base, invest: 0n, keep: total, stockId, decision: 'unavailable', reasons: [`Price check unavailable: ${(e as Error).message}`] }
  }
  if (check.verdict !== 'buy') {
    return { ...base, invest: 0n, keep: total, stockId, decision: check.verdict, reasons: check.reasons }
  }
  return { ...base, invest: split.invest, keep: split.keep, stockId, decision: 'invest', reasons: check.reasons, check }
}

/** What the client's wallet shows before they approve. */
/** What the client's wallet shows before they sign. `payee` is the freelancer's .skr name when they have one. */
export function clientMessage(plan: AutopayPlan, convert?: ConversionPlan, payee?: string): string {
  const usd = (v: bigint) => `$${fromBaseUnits(v, 6)}`
  const to = payee ?? `${plan.owner.slice(0, 4)}…${plan.owner.slice(-4)}`
  if (convert) {
    const pay = `Pay about ${formatTokenAmount(convert.inAmount, convert.decimals)} ${convert.symbol} (${usd(plan.total)} at a rate checked against CoinGecko) to ${to}`
    if (plan.decision !== 'invest' || !plan.check) return `${pay}. They receive it as USDC.`
    return `${pay}: they receive ${usd(plan.keep)} in USDC and ${usd(plan.invest)} in ${plan.check.stock.name}.`
  }
  if (plan.decision !== 'invest' || !plan.check) return `Pay ${usd(plan.total)} USDC to ${to}.`
  return `Pay ${usd(plan.total)} to ${to}: ${usd(plan.keep)} in USDC and ${usd(plan.invest)} into ${plan.check.stock.name} for them, at a price checked against CoinGecko.`
}

/**
 * The one memo a link payment carries. Paid with another token, a single hash covers both
 * the invest terms and the conversion terms (one memo instead of two keeps the transaction small).
 */
export function paymentMemo(plan: AutopayPlan, convert?: ConversionPlan): string {
  return convert ? conversionMemo(combinedTermsHash(memoFor(plan), convert.termsHash)) : memoFor(plan)
}

/** Both swaps may create the same token account; the same idempotent create twice is wasted bytes. */
export function dedupeAccountCreates(ixs: TransactionInstruction[]): TransactionInstruction[] {
  const seen = new Set<string>()
  return ixs.filter((ix) => {
    if (!ix.programId.equals(ASSOCIATED_TOKEN_PROGRAM_ID) || ix.data.length !== 1 || ix.data[0] !== 1) return true
    const k = ix.keys.map((a) => a.pubkey.toBase58()).join(',')
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export function memoFor(plan: AutopayPlan): string {
  return plan.decision === 'invest' && plan.check
    ? autopayMemo({ invested: true, termsHash: plan.check.termsHash })
    : autopayMemo({ invested: false, reason: plan.decision })
}

const ata = (mint: PublicKey, owner: PublicKey, program = TOKEN_PROGRAM_ID) => getAssociatedTokenAddressSync(mint, owner, true, program)

/** The keep-share transfer, carrying the Solana Pay reference key so the watcher can match the payment. */
function keepTransfer(mint: PublicKey, decimals: number, client: PublicKey, owner: PublicKey, amount: bigint, reference: PublicKey): TransactionInstruction {
  const ix = createTransferCheckedInstruction(ata(mint, client), mint, ata(mint, owner), client, amount, decimals)
  ix.keys.push({ pubkey: reference, isSigner: false, isWritable: false })
  return ix
}

// ---------- devnet (judge mode): test USDC in, test stock minted at CoinGecko's live price ----------

export interface DevnetAutopayTx {
  tx: Transaction
  stockOut: bigint
}

/**
 * Judge-mode version of the same payment. The treasury pays the fee and mints the test
 * stock at CoinGecko's live price (the decision itself used live mainnet data).
 * `client` signs the USDC transfers; when the client is the treasury (simulated client)
 * the transaction is fully signed here.
 */
export function buildDevnetAutopayTx(
  cfg: JudgeConfig,
  plan: AutopayPlan,
  client: PublicKey,
  reference: PublicKey,
  blockhash: string,
  convert?: ConversionPlan,
): DevnetAutopayTx {
  const owner = new PublicKey(plan.owner)
  const t = cfg.treasury.publicKey
  const usdc = cfg.testUsdcMint
  const tx = new Transaction({ feePayer: t, recentBlockhash: blockhash })
  if (convert && convert.mint !== WSOL_MINT) throw new Error('Test mode converts devnet SOL only.')
  // Paying with devnet SOL: the client sends SOL to the treasury, which pays the freelancer in test USDC.
  if (convert && !client.equals(t)) tx.add(SystemProgram.transfer({ fromPubkey: client, toPubkey: t, lamports: convert.inAmount }))
  const usdcFrom = convert ? t : client
  tx.add(createAssociatedTokenAccountIdempotentInstruction(t, ata(usdc, owner), owner, usdc))
  tx.add(keepTransfer(usdc, TEST_USDC_DECIMALS, usdcFrom, owner, plan.keep, reference))
  let stockOut = 0n
  if (plan.decision === 'invest' && plan.check) {
    const mint = cfg.testStocks[plan.stockId]
    if (!mint) throw new Error(`Judge mode has no test token for ${plan.stockId}`)
    if (plan.check.spotUsd == null) throw new Error('No CoinGecko price.')
    stockOut = stockAmountFor(plan.invest, plan.check.spotUsd)
    tx.add(createAssociatedTokenAccountIdempotentInstruction(t, ata(mint, owner), owner, mint))
    if (!usdcFrom.equals(t)) {
      tx.add(createAssociatedTokenAccountIdempotentInstruction(t, ata(usdc, t), t, usdc))
      tx.add(createTransferCheckedInstruction(ata(usdc, client), usdc, ata(usdc, t), client, plan.invest, TEST_USDC_DECIMALS))
    }
    tx.add(createMintToCheckedInstruction(mint, ata(mint, owner), t, stockOut, TEST_STOCK_DECIMALS))
  }
  tx.add(createMemoInstruction(paymentMemo(plan, convert)))
  tx.partialSign(cfg.treasury)
  return { tx, stockOut }
}

// ---------- mainnet: real USDC, real swap through Jupiter, stock delivered to the freelancer ----------

export interface MainnetTools {
  blockhash(): Promise<string>
  lookupTables(addresses: string[]): Promise<AddressLookupTableAccount[]>
  /** Owner program of a mint: xStocks use Token-2022. */
  tokenProgram(mint: string): Promise<PublicKey>
}

export interface SwapSource {
  swapInstructions(quote: CheckResult['quote'], payer: string, destinationTokenAccount?: string, opts?: { wrapSol?: boolean }): Promise<JupSwapInstructions>
}

const COMPUTE_BUDGET = ComputeBudgetProgram.programId.toBase58()

/**
 * Compute units for what the link transaction does around Jupiter's swaps: opening up to two token
 * accounts (one Token-2022), the USDC transfer and the memo. Jupiter's dynamic limit covers only its own
 * swap, so without this a pay-with-SOL payment ran out of budget on mainnet.
 */
export const EXTRA_UNITS = 150_000

/**
 * Jupiter's swaps each bring compute-budget instructions, and a transaction may carry each kind only
 * once: keep one limit (the sum plus `extra` for our own instructions, capped) and one price (the higher).
 */
export function mergeComputeBudget(lists: JupIx[][], extra = 0): TransactionInstruction[] {
  let units = 0
  let price = 0n
  for (const ix of lists.flat()) {
    if (ix.programId !== COMPUTE_BUDGET) continue
    const data = Buffer.from(ix.data, 'base64')
    if (data[0] === 2 && data.length >= 5) units += data.readUInt32LE(1)
    if (data[0] === 3 && data.length >= 9 && data.readBigUInt64LE(1) > price) price = data.readBigUInt64LE(1)
  }
  const out: TransactionInstruction[] = []
  if (units > 0) out.push(ComputeBudgetProgram.setComputeUnitLimit({ units: Math.min(units + extra, 1_400_000) }))
  if (price > 0n) out.push(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: price }))
  return out
}

const toIx = (j: JupIx) =>
  new TransactionInstruction({
    programId: new PublicKey(j.programId),
    keys: j.accounts.map((a) => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })),
    data: Buffer.from(j.data, 'base64'),
  })

/** The unsigned v0 transaction the client's wallet signs. The client pays fees and any account rent. */
export async function buildMainnetAutopayTx(
  jup: SwapSource,
  tools: MainnetTools,
  plan: AutopayPlan,
  client: PublicKey,
  reference: PublicKey,
  convert?: ConversionPlan,
): Promise<VersionedTransaction> {
  const owner = new PublicKey(plan.owner)
  const usdc = new PublicKey(USDC_MINT)
  const ixs: TransactionInstruction[] = []
  const budgets: JupIx[][] = []
  const tableAddrs: string[] = []
  let swap: TransactionInstruction[] = []
  // Paying with another token: first swap it into exactly the payment, in the client's own USDC account.
  let conversion: TransactionInstruction[] = []
  if (convert) {
    if (!convert.quote) throw new Error('Conversion has no quote.')
    const c = await jup.swapInstructions(convert.quote, client.toBase58(), undefined, { wrapSol: convert.mint === WSOL_MINT })
    budgets.push(c.computeBudgetInstructions)
    tableAddrs.push(...c.addressLookupTableAddresses)
    conversion = [...c.setupInstructions.map(toIx), toIx(c.swapInstruction), ...(c.cleanupInstruction ? [toIx(c.cleanupInstruction)] : []), ...c.otherInstructions.map(toIx)]
  }
  if (plan.decision === 'invest' && plan.check) {
    const mint = new PublicKey(plan.check.stock.mint)
    const program = await tools.tokenProgram(mint.toBase58())
    const dest = ata(mint, owner, program)
    const j = await jup.swapInstructions(plan.check.quote, client.toBase58(), dest.toBase58())
    budgets.push(j.computeBudgetInstructions)
    tableAddrs.push(...j.addressLookupTableAddresses)
    swap = [
      createAssociatedTokenAccountIdempotentInstruction(client, dest, owner, mint, program),
      ...j.setupInstructions.map(toIx),
      toIx(j.swapInstruction),
      ...(j.cleanupInstruction ? [toIx(j.cleanupInstruction)] : []),
      ...j.otherInstructions.map(toIx),
    ]
  }
  // One budget for the whole transaction: the swaps' limits plus room for our own instructions.
  if (budgets.length) ixs.push(...mergeComputeBudget(budgets, EXTRA_UNITS))
  const tables: AddressLookupTableAccount[] = tableAddrs.length ? await tools.lookupTables([...new Set(tableAddrs)]) : []
  ixs.push(...conversion)
  ixs.push(createAssociatedTokenAccountIdempotentInstruction(client, ata(usdc, owner), owner, usdc))
  ixs.push(keepTransfer(usdc, 6, client, owner, plan.keep, reference))
  ixs.push(...swap)
  ixs.push(createMemoInstruction(paymentMemo(plan, convert)))
  const msg = new TransactionMessage({ payerKey: client, recentBlockhash: await tools.blockhash(), instructions: dedupeAccountCreates(ixs) }).compileToV0Message(tables)
  return new VersionedTransaction(msg)
}

/** What the server remembers about a link payment, keyed by its reference, until the watcher sees it land. */
export interface AutopayRecord {
  reference: string
  owner: string
  cluster: Cluster
  total: string
  invest: string
  keep: string
  stockId: string
  stockName?: string
  stockOut?: string
  /** Token mint the stock arrives in (mainnet xStock or devnet test mint) and the least that must arrive. */
  stockMint?: string
  minStockOut?: string
  decision: AutopayDecision
  termsHash?: string
  spotUsd?: number | null
  /** The payment page this payment came from, if any. */
  invoiceId?: string
  /** Set when the client paid with another token, converted in the same transaction. */
  paidWith?: { mint: string; symbol: string; inAmount: string; maxIn: string; termsHash: string; memo: string }
  atMs: number
}

export function recordOf(
  plan: AutopayPlan,
  reference: PublicKey,
  atMs: number,
  devnet?: { stockMint: PublicKey; stockOut: bigint },
  convert?: ConversionPlan,
): AutopayRecord {
  const stockOut = devnet?.stockOut
  return {
    ...(convert
      ? {
          paidWith: {
            mint: convert.mint,
            symbol: convert.symbol,
            inAmount: convert.inAmount.toString(),
            maxIn: convert.maxIn.toString(),
            termsHash: convert.termsHash,
            memo: paymentMemo(plan, convert),
          },
        }
      : {}),
    stockMint: devnet ? devnet.stockMint.toBase58() : plan.check?.stock.mint,
    minStockOut: devnet ? devnet.stockOut.toString() : plan.check?.quote.otherAmountThreshold,
    reference: reference.toBase58(),
    owner: plan.owner,
    cluster: plan.cluster,
    total: plan.total.toString(),
    invest: plan.invest.toString(),
    keep: plan.keep.toString(),
    stockId: plan.stockId,
    stockName: plan.check?.stock.name,
    stockOut: (stockOut ?? (plan.check ? BigInt(plan.check.stockOut) : 0n)).toString(),
    decision: plan.decision,
    termsHash: plan.check?.termsHash,
    spotUsd: plan.check?.spotUsd ?? null,
    atMs,
  }
}

/** Solana's hard cap on a serialized transaction. */
export const TX_LIMIT = 1232

export function fitsInOneTx(tx: VersionedTransaction): boolean {
  try {
    return tx.serialize().length <= TX_LIMIT
  } catch {
    return false // web3.js throws when the message overruns the 1232-byte buffer
  }
}

/** Conversion route sizes to try, largest (best price) first. */
export const CONVERT_ROUTE_SIZES = [20, 12]

/**
 * Mainnet link payment paid with another token: two swaps in one transaction.
 * Tries the best conversion route first, then a smaller one. If no route leaves room for
 * the invest swap too, the payment is still converted but lands entirely as USDC
 * (the freelancer gets the usual save prompt). Never sends a conversion that failed its check.
 */
export async function buildMainnetPayWithTx(
  jup: SwapSource,
  tools: MainnetTools,
  convertFor: (maxAccounts: number) => Promise<ConversionPlan>,
  plan: AutopayPlan,
  client: PublicKey,
  reference: PublicKey,
): Promise<{ tx: VersionedTransaction; plan: AutopayPlan; convert: ConversionPlan }> {
  let last: ConversionPlan | undefined
  let reasons: string[] = []
  for (const size of CONVERT_ROUTE_SIZES) {
    const convert = await convertFor(size)
    if (!convert.result.ok) {
      reasons = convert.result.reasons
      continue
    }
    last = convert
    const tx = await buildMainnetAutopayTx(jup, tools, plan, client, reference, convert)
    if (fitsInOneTx(tx)) return { tx, plan, convert }
    if (plan.decision !== 'invest') break
  }
  if (!last) throw new ConvertError(`${reasons.join(' ')} Pay with USDC or another token.`)
  const usdcOnly: AutopayPlan = {
    ...plan,
    invest: 0n,
    keep: plan.total,
    decision: 'unavailable',
    reasons: [`Converting ${last.symbol} and investing did not fit in one payment, so it all lands as USDC.`],
    check: undefined,
  }
  const tx = await buildMainnetAutopayTx(jup, tools, usdcOnly, client, reference, last)
  if (!fitsInOneTx(tx)) throw new ConvertError(`${last.symbol} cannot be converted in one payment right now. Pay with USDC or SOL.`)
  return { tx, plan: usdcOnly, convert: last }
}
