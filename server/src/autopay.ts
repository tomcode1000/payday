// Auto-invest links (Payday v2): the client pays through the freelancer's
// Solana Pay transaction-request link, and Payday's server builds that one
// payment so the saved share is invested on the way in.
//
//   price fair  -> keep share lands as USDC, invest share is swapped (Jupiter)
//                  and the stock token is delivered to the freelancer's wallet
//   price not   -> the whole payment lands as USDC; the normal "save?" push follows
//
// The freelancer signs nothing: the client signs one payment. The freelancer's
// keys never leave their wallet, and Payday never holds funds.

import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToCheckedInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token'
import { createMemoInstruction } from '@solana/spl-memo'
import {
  PublicKey,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  type AddressLookupTableAccount,
} from '@solana/web3.js'
import { autopayMemo, splitPayment } from '../../src/core/autopay'
import { fromBaseUnits } from '../../src/core/money'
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
    check = await runCheck(deps, stockId, split.invest)
  } catch (e) {
    return { ...base, invest: 0n, keep: total, stockId, decision: 'unavailable', reasons: [`Price check unavailable: ${(e as Error).message}`] }
  }
  if (check.verdict !== 'buy') {
    return { ...base, invest: 0n, keep: total, stockId, decision: check.verdict, reasons: check.reasons }
  }
  return { ...base, invest: split.invest, keep: split.keep, stockId, decision: 'invest', reasons: check.reasons, check }
}

/** What the client's wallet shows before they approve. */
export function clientMessage(plan: AutopayPlan): string {
  const usd = (v: bigint) => `$${fromBaseUnits(v, 6)}`
  const to = `${plan.owner.slice(0, 4)}…${plan.owner.slice(-4)}`
  if (plan.decision !== 'invest' || !plan.check) return `Pay ${usd(plan.total)} USDC to ${to}.`
  return `Pay ${usd(plan.total)} to ${to}: ${usd(plan.keep)} in USDC and ${usd(plan.invest)} into ${plan.check.stock.name} for them, at a price checked against CoinGecko.`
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
export function buildDevnetAutopayTx(cfg: JudgeConfig, plan: AutopayPlan, client: PublicKey, reference: PublicKey, blockhash: string): DevnetAutopayTx {
  const owner = new PublicKey(plan.owner)
  const t = cfg.treasury.publicKey
  const usdc = cfg.testUsdcMint
  const tx = new Transaction({ feePayer: t, recentBlockhash: blockhash })
  tx.add(createAssociatedTokenAccountIdempotentInstruction(t, ata(usdc, owner), owner, usdc))
  tx.add(keepTransfer(usdc, TEST_USDC_DECIMALS, client, owner, plan.keep, reference))
  let stockOut = 0n
  if (plan.decision === 'invest' && plan.check) {
    const mint = cfg.testStocks[plan.stockId]
    if (!mint) throw new Error(`Judge mode has no test token for ${plan.stockId}`)
    if (plan.check.spotUsd == null) throw new Error('No CoinGecko price.')
    stockOut = stockAmountFor(plan.invest, plan.check.spotUsd)
    tx.add(createAssociatedTokenAccountIdempotentInstruction(t, ata(mint, owner), owner, mint))
    if (!client.equals(t)) {
      tx.add(createAssociatedTokenAccountIdempotentInstruction(t, ata(usdc, t), t, usdc))
      tx.add(createTransferCheckedInstruction(ata(usdc, client), usdc, ata(usdc, t), client, plan.invest, TEST_USDC_DECIMALS))
    }
    tx.add(createMintToCheckedInstruction(mint, ata(mint, owner), t, stockOut, TEST_STOCK_DECIMALS))
  }
  tx.add(createMemoInstruction(memoFor(plan)))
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
  swapInstructions(quote: CheckResult['quote'], payer: string, destinationTokenAccount: string): Promise<JupSwapInstructions>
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
): Promise<VersionedTransaction> {
  const owner = new PublicKey(plan.owner)
  const usdc = new PublicKey(USDC_MINT)
  const ixs: TransactionInstruction[] = []
  let tables: AddressLookupTableAccount[] = []
  let swap: TransactionInstruction[] = []
  if (plan.decision === 'invest' && plan.check) {
    const mint = new PublicKey(plan.check.stock.mint)
    const program = await tools.tokenProgram(mint.toBase58())
    const dest = ata(mint, owner, program)
    const j = await jup.swapInstructions(plan.check.quote, client.toBase58(), dest.toBase58())
    ixs.push(...j.computeBudgetInstructions.map(toIx))
    swap = [
      createAssociatedTokenAccountIdempotentInstruction(client, dest, owner, mint, program),
      ...j.setupInstructions.map(toIx),
      toIx(j.swapInstruction),
      ...(j.cleanupInstruction ? [toIx(j.cleanupInstruction)] : []),
      ...j.otherInstructions.map(toIx),
    ]
    tables = await tools.lookupTables(j.addressLookupTableAddresses)
  }
  ixs.push(createAssociatedTokenAccountIdempotentInstruction(client, ata(usdc, owner), owner, usdc))
  ixs.push(keepTransfer(usdc, 6, client, owner, plan.keep, reference))
  ixs.push(...swap)
  ixs.push(createMemoInstruction(memoFor(plan)))
  const msg = new TransactionMessage({ payerKey: client, recentBlockhash: await tools.blockhash(), instructions: ixs }).compileToV0Message(tables)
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
  atMs: number
}

export function recordOf(plan: AutopayPlan, reference: PublicKey, atMs: number, devnet?: { stockMint: PublicKey; stockOut: bigint }): AutopayRecord {
  const stockOut = devnet?.stockOut
  return {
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
