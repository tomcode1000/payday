// One-time devnet setup for Judge mode. Safe to run again: it reuses what exists.
//   1. Treasury keypair (devnet only). Generated into .env if JUDGE_TREASURY_SECRET is empty.
//   2. Devnet SOL for fees (airdrop; if the faucet refuses, it prints the address to fund).
//   3. Test USDC mint (6 decimals) with 1,000,000 test USDC in the treasury.
//   4. One test mint per stock (8 decimals), treasury is mint authority.
// Writes data/judge-mints.json, which the server loads at start.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js'
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from '@solana/spl-token'
import bs58 from 'bs58'
import { TEST_STOCK_DECIMALS, TEST_USDC_DECIMALS } from '../judge'

// A spread of verdicts on purpose: most buy, AVGOx often waits, SNDKx is blocked (broken pool).
const STOCKS = [
  'sp500-xstock',
  'nasdaq-xstock',
  'nvidia-xstock',
  'apple-xstock',
  'tesla-xstock',
  'microsoft-xstock',
  'gold-xstock',
  'broadcom-xstock',
  'sandisk-corporation-xstock',
]
const USDC_FLOAT = 1_000_000n * 10n ** BigInt(TEST_USDC_DECIMALS)

const envFile = '.env'
const outFile = process.env.JUDGE_CONFIG ?? 'data/judge-mints.json'
const conn = new Connection(process.env.DEVNET_RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed')

function treasury(): Keypair {
  const secret = process.env.JUDGE_TREASURY_SECRET?.trim()
  if (secret) return Keypair.fromSecretKey(bs58.decode(secret))
  const kp = Keypair.generate()
  const line = `JUDGE_TREASURY_SECRET=${bs58.encode(kp.secretKey)}`
  const text = existsSync(envFile) ? readFileSync(envFile, 'utf8') : ''
  writeFileSync(envFile, /^JUDGE_TREASURY_SECRET=.*$/m.test(text) ? text.replace(/^JUDGE_TREASURY_SECRET=.*$/m, line) : `${text.trimEnd()}\n${line}\n`)
  console.log('Generated a devnet treasury key into .env (git-ignored).')
  return kp
}

async function ensureSol(t: Keypair) {
  const bal = await conn.getBalance(t.publicKey)
  console.log(`Treasury ${t.publicKey.toBase58()}: ${bal / LAMPORTS_PER_SOL} devnet SOL`)
  if (bal >= 0.5 * LAMPORTS_PER_SOL) return
  try {
    const sig = await conn.requestAirdrop(t.publicKey, 2 * LAMPORTS_PER_SOL)
    await conn.confirmTransaction(sig, 'confirmed')
    console.log('Airdropped 2 devnet SOL.')
  } catch (e) {
    console.error(`Airdrop refused (${(e as Error).message}).`)
    console.error(`Fund ${t.publicKey.toBase58()} at https://faucet.solana.com (devnet), then run this again.`)
    process.exit(1)
  }
}

async function main() {
  const t = treasury()
  await ensureSol(t)
  const prev = existsSync(outFile)
    ? (JSON.parse(readFileSync(outFile, 'utf8')) as { testUsdcMint?: string; testStocks?: Record<string, string> })
    : {}

  const usdcMint = prev.testUsdcMint ? new PublicKey(prev.testUsdcMint) : await createMint(conn, t, t.publicKey, null, TEST_USDC_DECIMALS)
  const usdcAta = await getOrCreateAssociatedTokenAccount(conn, t, usdcMint, t.publicKey)
  if (usdcAta.amount < USDC_FLOAT / 2n) {
    await mintTo(conn, t, usdcMint, usdcAta.address, t, USDC_FLOAT - usdcAta.amount)
    console.log('Topped up treasury test USDC to 1,000,000.')
  }

  const testStocks: Record<string, string> = { ...(prev.testStocks ?? {}) }
  for (const id of STOCKS) {
    if (testStocks[id]) continue
    testStocks[id] = (await createMint(conn, t, t.publicKey, null, TEST_STOCK_DECIMALS)).toBase58()
    console.log(`Created test mint for ${id}: ${testStocks[id]}`)
  }

  mkdirSync(dirname(outFile), { recursive: true })
  const out = { cluster: 'devnet', treasury: t.publicKey.toBase58(), testUsdcMint: usdcMint.toBase58(), testStocks, updatedAt: new Date().toISOString() }
  writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n')
  console.log(`Wrote ${outFile}. Restart the server to turn Judge mode on.`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
