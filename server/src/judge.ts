// Judge mode (devnet). Real devnet transactions with test tokens, so judges
// can run the whole flow with a test wallet and no money:
//   1. "Get paid": a demo client sends test USDC to the judge's wallet.
//   2. The watcher sees it and pushes "invest 10%?".
//   3. The judge signs a buy: test USDC goes to the treasury, test stock
//      tokens come back, priced at CoinGecko's real live price.
// The treasury pays every fee, so the judge needs no devnet SOL.
// Everything here is labelled devnet/test in the app and README.

import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToCheckedInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token'
import { createMemoInstruction } from '@solana/spl-memo'
import { Keypair, PublicKey, Transaction, type Connection } from '@solana/web3.js'

export const TEST_USDC_DECIMALS = 6
export const TEST_STOCK_DECIMALS = 8
export const MEMO_PROGRAM_ID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
export const ATA_PROGRAM_ID = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'

export interface JudgeConfig {
  treasury: Keypair
  testUsdcMint: PublicKey
  /** CoinGecko stock id -> devnet test mint. */
  testStocks: Record<string, PublicKey>
}

export class JudgeError extends Error {}

/** Stock tokens for `usdcIn` at `priceUsd`: floor(usdc * 10^8 / price). */
export function stockAmountFor(usdcIn: bigint, priceUsd: number): bigint {
  if (!(priceUsd > 0)) throw new JudgeError('No price.')
  const priceMicro = BigInt(Math.round(priceUsd * 1e6))
  return (usdcIn * 10n ** BigInt(TEST_STOCK_DECIMALS)) / priceMicro
}

const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true, TOKEN_PROGRAM_ID)

/** Demo client pays the judge `amount` test USDC (treasury signs alone). */
export function buildPayTx(cfg: JudgeConfig, owner: PublicKey, amount: bigint, blockhash: string): Transaction {
  const t = cfg.treasury.publicKey
  const tx = new Transaction({ feePayer: t, recentBlockhash: blockhash })
  tx.add(
    createAssociatedTokenAccountIdempotentInstruction(t, ata(cfg.testUsdcMint, owner), owner, cfg.testUsdcMint),
    createTransferCheckedInstruction(
      ata(cfg.testUsdcMint, t),
      cfg.testUsdcMint,
      ata(cfg.testUsdcMint, owner),
      t,
      amount,
      TEST_USDC_DECIMALS,
    ),
    createMemoInstruction('payday:demo-client-payment (devnet test USDC)'),
  )
  tx.sign(cfg.treasury)
  return tx
}

/**
 * The buy, partially signed by the treasury (fee payer + mint authority).
 * The judge's wallet adds the owner signature for the test-USDC transfer.
 */
export function buildBuyTx(
  cfg: JudgeConfig,
  owner: PublicKey,
  stockId: string,
  usdcIn: bigint,
  priceUsd: number,
  termsHash: string,
  blockhash: string,
): { tx: Transaction; stockOut: bigint } {
  const mint = cfg.testStocks[stockId]
  if (!mint) throw new JudgeError(`Judge mode has no test token for ${stockId}`)
  if (usdcIn <= 0n) throw new JudgeError('Amount must be positive.')
  const stockOut = stockAmountFor(usdcIn, priceUsd)
  if (stockOut <= 0n) throw new JudgeError('Amount too small for one unit.')
  const t = cfg.treasury.publicKey
  const tx = new Transaction({ feePayer: t, recentBlockhash: blockhash })
  tx.add(
    createAssociatedTokenAccountIdempotentInstruction(t, ata(mint, owner), owner, mint),
    createAssociatedTokenAccountIdempotentInstruction(t, ata(cfg.testUsdcMint, t), t, cfg.testUsdcMint),
    createTransferCheckedInstruction(ata(cfg.testUsdcMint, owner), cfg.testUsdcMint, ata(cfg.testUsdcMint, t), owner, usdcIn, TEST_USDC_DECIMALS),
    createMintToCheckedInstruction(mint, ata(mint, owner), t, stockOut, TEST_STOCK_DECIMALS),
    createMemoInstruction(`payday:v1:${termsHash}`),
  )
  tx.partialSign(cfg.treasury)
  return { tx, stockOut }
}

/**
 * Before relaying a wallet-signed judge transaction: it must be one of ours
 * (treasury pays the fee), only touch token/ATA/memo programs, and carry
 * every required signature.
 */
export function verifyJudgeTx(cfg: JudgeConfig, tx: Transaction): void {
  if (!tx.feePayer?.equals(cfg.treasury.publicKey)) throw new JudgeError('Not a Payday judge transaction.')
  const allowed = new Set([TOKEN_PROGRAM_ID.toBase58(), ATA_PROGRAM_ID, MEMO_PROGRAM_ID])
  for (const ix of tx.instructions) {
    if (!allowed.has(ix.programId.toBase58())) throw new JudgeError(`Unexpected program ${ix.programId.toBase58()}`)
  }
  if (!tx.verifySignatures(true)) throw new JudgeError('Transaction is missing a signature.')
}

/** Simple per-wallet daily cap so nobody drains the devnet treasury. */
export class DailyLimiter {
  private counts = new Map<string, { day: string; n: number }>()
  constructor(
    private readonly max: number,
    private readonly now: () => number = Date.now,
  ) {}
  take(key: string): boolean {
    const day = new Date(this.now()).toISOString().slice(0, 10)
    const c = this.counts.get(key)
    if (!c || c.day !== day) {
      this.counts.set(key, { day, n: 1 })
      return true
    }
    if (c.n >= this.max) return false
    c.n++
    return true
  }
}

export async function sendJudgeTx(connection: Connection, tx: Transaction): Promise<string> {
  const sig = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: false })
  await connection.confirmTransaction(sig, 'confirmed')
  return sig
}
