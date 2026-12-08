// End-to-end proof on devnet: a client wallet pays a freelancer's Payday link
// with devnet SOL. The server prices the SOL at CoinGecko's live price, the
// client signs, the payment lands, and the server's watcher records it.
//
//   npm run e2e:paywith -- http://localhost:8793
//
// Needs a server in judge mode. The client is a fresh wallet funded with devnet
// SOL by the test treasury. Writes docs/runs/<date>-paywith-devnet-e2e.json.

import { mkdirSync, writeFileSync } from 'node:fs'
import { Connection, Keypair, LAMPORTS_PER_SOL, sendAndConfirmTransaction, SystemProgram, Transaction } from '@solana/web3.js'
import bs58 from 'bs58'

const server = (process.argv[2] ?? 'http://localhost:8793').replace(/\/+$/, '')
const conn = new Connection(process.env.DEVNET_RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function json(path: string, body?: unknown) {
  const res = await fetch(server + path, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const out = (await res.json()) as Record<string, any>
  if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(out)}`)
  return out
}

async function main() {
  const freelancer = Keypair.generate().publicKey.toBase58()
  const client = Keypair.generate()
  console.log('freelancer', freelancer, '\nclient', client.publicKey.toBase58())

  // 1. Freelancer turns on "Invest on the way in" (what the app does at sign-in).
  await json('/register', { owner: freelancer, cluster: 'devnet', pushToken: null, percentBps: 1000, currency: 'usd', basket: [{ stockId: 'sp500-xstock', weightBps: 10_000 }], autoInvest: true })

  // 2. Client gets devnet SOL. The RPC faucet is closed, so the test treasury lends it (devnet only, no value).
  const secret = process.env.JUDGE_TREASURY_SECRET
  if (!secret) throw new Error('Set JUDGE_TREASURY_SECRET (devnet test treasury) to fund the test client.')
  const treasury = Keypair.fromSecretKey(bs58.decode(secret))
  await sendAndConfirmTransaction(
    conn,
    new Transaction().add(SystemProgram.transfer({ fromPubkey: treasury.publicKey, toPubkey: client.publicKey, lamports: 0.3 * LAMPORTS_PER_SOL })),
    [treasury],
  )
  const solBefore = await conn.getBalance(client.publicKey)

  // 3. Client's wallet calls the link, paying with SOL (exactly what Phantom does with the QR).
  const amount = process.env.E2E_AMOUNT ?? '10'
  const link = `/pay?to=${freelancer}&amount=${amount}&cluster=devnet&pay=SOL`
  const label = await (await fetch(server + link)).json()
  const r = await json(link, { account: client.publicKey.toBase58() })
  const tx = Transaction.from(Buffer.from(r.transaction, 'base64'))
  tx.partialSign(client)
  const signature = await conn.sendRawTransaction(tx.serialize())
  await conn.confirmTransaction(signature, 'confirmed')
  console.log('paid', signature)

  // 4. The server's watcher sees it land and logs the auto-invest.
  let events: any[] = []
  for (let i = 0; i < 20 && !events.some((e) => e.kind === 'save'); i++) {
    await sleep(3000)
    await json('/scan', { owner: freelancer, cluster: 'devnet' }).catch(() => null)
    events = (await json(`/events?owner=${freelancer}&cluster=devnet`)).events
  }
  const parsed = await conn.getParsedTransaction(signature, { maxSupportedTransactionVersion: 0 })
  const memo = parsed?.meta?.logMessages?.find((l) => l.includes('payday:'))
  const solAfter = await conn.getBalance(client.publicKey)
  const out = {
    what: 'A client pays a Payday link with devnet SOL (test mode): priced at CoinGecko’s live SOL price, one transaction, recorded by the watcher',
    ranAt: new Date().toISOString(),
    cluster: 'devnet',
    server: server.startsWith('http://localhost') ? 'local Payday server (judge mode)' : server,
    freelancer,
    client: client.publicKey.toBase58(),
    amountUsd: Number(amount),
    walletLabel: label,
    walletMessage: r.message,
    signature,
    explorer: `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
    clientSolSpentLamports: solBefore - solAfter,
    memoLog: memo ?? null,
    freelancerTokenBalancesAfter: (parsed?.meta?.postTokenBalances ?? [])
      .filter((b) => b.owner === freelancer)
      .map((b) => ({ mint: b.mint, amount: b.uiTokenAmount.uiAmountString })),
    watcherEvents: events,
  }
  mkdirSync('../docs/runs', { recursive: true })
  const file = `../docs/runs/${out.ranAt.slice(0, 10)}-paywith-devnet-e2e.json`
  writeFileSync(file, JSON.stringify(out, null, 2) + '\n')
  console.log(JSON.stringify({ walletMessage: out.walletMessage, spent: out.clientSolSpentLamports, balances: out.freelancerTokenBalancesAfter, events: events.map((e) => e.kind), memo }, null, 2))
  console.log('wrote', file)
  if (!events.some((e) => e.kind === 'save')) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
