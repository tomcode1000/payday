import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { Keypair, PublicKey, type AddressLookupTableAccount } from '@solana/web3.js'
import { describe, expect, it } from 'vitest'
import {
  buildDevnetAutopayTx,
  buildMainnetAutopayTx,
  clientMessage,
  memoFor,
  planAutopay,
  primaryStock,
  recordOf,
  type AutopayPlan,
  type MainnetTools,
  type SwapSource,
} from './autopay'
import type { CheckDeps } from './check'
import { CoinGecko } from './coingecko'
import { ATA_PROGRAM_ID, MEMO_PROGRAM_ID, stockAmountFor, type JudgeConfig } from './judge'
import { Jupiter } from './jupiter'
import type { Registration } from './store'
import { cgRoutes, fakeFetch, jupRoutes, SPY } from './test-helpers'

const NOW = Date.parse('2026-12-07T15:00:00Z')
const OWNER = Keypair.generate().publicKey.toBase58()
const CLIENT = Keypair.generate().publicKey
const REF = Keypair.generate().publicKey
const BH = '11111111111111111111111111111111'
const treasury = Keypair.generate()
const cfg: JudgeConfig = { treasury, testUsdcMint: Keypair.generate().publicKey, testStocks: { [SPY.id]: Keypair.generate().publicKey } }

function deps(opts: { out?: string; impact?: string; cgDown?: boolean } = {}): CheckDeps {
  const cg = opts.cgDown ? fakeFetch([]).f : fakeFetch(cgRoutes({ updatedAtSec: Math.floor((NOW - 60_000) / 1000) })).f
  return {
    cg: new CoinGecko({ fetch: cg, now: () => NOW }),
    jup: new Jupiter(fakeFetch(jupRoutes(opts.out, opts.impact)).f),
    decimalsOf: async () => 8,
    now: () => NOW,
  }
}

const reg = (over: Partial<Registration> = {}): Registration => ({
  owner: OWNER,
  cluster: 'devnet',
  pushToken: null,
  percentBps: 1000,
  minPayment: '0',
  currency: 'usd',
  basket: [{ stockId: SPY.id, weightBps: 10_000 }],
  autoInvest: true,
  updatedAtMs: 0,
  ...over,
})

const $500 = 500_000_000n
const programs = (ixs: { programId: PublicKey }[]) => ixs.map((i) => i.programId.toBase58())

describe('planAutopay', () => {
  it('invests 10% when the price check passes', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', reg(), $500)
    expect(p.decision).toBe('invest')
    expect(p.invest).toBe(50_000_000n)
    expect(p.keep).toBe(450_000_000n)
    expect(p.check?.verdict).toBe('buy')
  })
  it('lands everything as USDC when the freelancer has no registration', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', undefined, $500)
    expect(p).toMatchObject({ decision: 'off', invest: 0n, keep: $500 })
  })
  it('lands everything as USDC when auto-invest is off', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', reg({ autoInvest: false }), $500)
    expect(p).toMatchObject({ decision: 'off', invest: 0n, keep: $500 })
  })
  it('skips tiny shares', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', reg(), 2_000_000n)
    expect(p).toMatchObject({ decision: 'small', invest: 0n, keep: 2_000_000n })
  })
  it('does not invest when the quote is above the fair price (wait)', async () => {
    const p = await planAutopay(deps({ out: '6700000' }), OWNER, 'devnet', reg(), $500)
    expect(p.decision).toBe('wait')
    expect(p).toMatchObject({ invest: 0n, keep: $500 })
    expect(p.reasons.join(' ')).toMatch(/above/i)
  })
  it('does not invest when the pool is too thin (block)', async () => {
    const p = await planAutopay(deps({ impact: '0.05' }), OWNER, 'devnet', reg(), $500)
    expect(p).toMatchObject({ decision: 'block', invest: 0n, keep: $500 })
  })
  it('does not invest when the price check cannot run', async () => {
    const p = await planAutopay(deps({ cgDown: true }), OWNER, 'devnet', reg(), $500)
    expect(p).toMatchObject({ decision: 'unavailable', invest: 0n, keep: $500 })
  })
  it('never invests more than the rule says, and parts add up to the payment', async () => {
    for (const bps of [500, 1000, 2000]) {
      const p = await planAutopay(deps(), OWNER, 'devnet', reg({ percentBps: bps }), $500)
      expect(p.invest + p.keep).toBe($500)
      expect(p.invest <= ($500 * BigInt(bps)) / 10_000n).toBe(true)
    }
  })
  it('buys the heaviest stock in the basket', () => {
    expect(primaryStock(reg({ basket: [{ stockId: 'a', weightBps: 3000 }, { stockId: 'b', weightBps: 7000 }] }))).toBe('b')
  })
})

describe('client message and memo', () => {
  it('tells the client exactly where the money goes', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', reg(), $500)
    expect(clientMessage(p)).toBe(`Pay $500 to ${OWNER.slice(0, 4)}…${OWNER.slice(-4)}: $450 in USDC and $50 into SP500 xStock for them, at a price checked against CoinGecko.`)
    expect(memoFor(p)).toBe(`payday:auto:v1:${p.check!.termsHash}`)
  })
  it('a skipped payment reads as a plain payment', async () => {
    const p = await planAutopay(deps({ out: '6700000' }), OWNER, 'devnet', reg(), $500)
    expect(clientMessage(p)).toBe(`Pay $500 USDC to ${OWNER.slice(0, 4)}…${OWNER.slice(-4)}.`)
    expect(memoFor(p)).toBe('payday:auto:skip:wait')
  })
})

describe('buildDevnetAutopayTx (judge mode)', () => {
  it('invested: keep to freelancer, invest to treasury, stock minted at the CoinGecko price', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', reg(), $500)
    const { tx, stockOut } = buildDevnetAutopayTx(cfg, p, CLIENT, REF, BH)
    expect(stockOut).toBe(stockAmountFor(50_000_000n, p.check!.spotUsd!))
    expect(tx.feePayer?.equals(treasury.publicKey)).toBe(true)
    const keep = tx.instructions[1]
    expect(keep.programId.equals(TOKEN_PROGRAM_ID)).toBe(true)
    expect(keep.keys.some((k) => k.pubkey.equals(REF) && !k.isSigner && !k.isWritable)).toBe(true)
    expect(keep.data.readBigUInt64LE(1)).toBe(450_000_000n)
    const transfers = tx.instructions.filter((i) => i.programId.equals(TOKEN_PROGRAM_ID) && i.data[0] === 12)
    expect(transfers.map((i) => i.data.readBigUInt64LE(1))).toEqual([450_000_000n, 50_000_000n])
    const mint = tx.instructions.find((i) => i.programId.equals(TOKEN_PROGRAM_ID) && i.data[0] === 14)!
    expect(mint.data.readBigUInt64LE(1)).toBe(stockOut)
    expect(programs(tx.instructions).at(-1)).toBe(MEMO_PROGRAM_ID)
  })
  it('treasury signs; the client signature is still missing (their wallet adds it)', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', reg(), $500)
    const { tx } = buildDevnetAutopayTx(cfg, p, CLIENT, REF, BH)
    expect(tx.verifySignatures(false)).toBe(true)
    expect(tx.verifySignatures(true)).toBe(false)
    expect(tx.signatures.find((s) => s.publicKey.equals(CLIENT))?.signature).toBeNull()
  })
  it('skipped: the whole payment lands as USDC, nothing minted', async () => {
    const p = await planAutopay(deps({ out: '6700000' }), OWNER, 'devnet', reg(), $500)
    const { tx, stockOut } = buildDevnetAutopayTx(cfg, p, CLIENT, REF, BH)
    expect(stockOut).toBe(0n)
    expect(tx.instructions.filter((i) => i.data[0] === 14 && i.programId.equals(TOKEN_PROGRAM_ID))).toHaveLength(0)
    expect(tx.instructions[1].data.readBigUInt64LE(1)).toBe($500)
  })
  it('simulated client (treasury) is fully signed and does not pay itself', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', reg(), $500)
    const { tx } = buildDevnetAutopayTx(cfg, p, treasury.publicKey, REF, BH)
    expect(tx.verifySignatures(true)).toBe(true)
    expect(tx.instructions.filter((i) => i.programId.equals(TOKEN_PROGRAM_ID) && i.data[0] === 12)).toHaveLength(1)
  })
  it('only touches token, ATA and memo programs', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', reg(), $500)
    const { tx } = buildDevnetAutopayTx(cfg, p, CLIENT, REF, BH)
    for (const id of programs(tx.instructions)) expect([TOKEN_PROGRAM_ID.toBase58(), ATA_PROGRAM_ID, MEMO_PROGRAM_ID]).toContain(id)
  })
  it('refuses a stock judge mode has no test token for', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', reg(), $500)
    expect(() => buildDevnetAutopayTx(cfg, { ...p, stockId: 'other' }, CLIENT, REF, BH)).toThrow(/no test token/)
  })
})

const fakeJupIx = (programId: string, tag: number) => ({
  programId,
  accounts: [{ pubkey: CLIENT.toBase58(), isSigner: true, isWritable: true }],
  data: Buffer.from([tag]).toString('base64'),
})
const SWAP_PROGRAM = Keypair.generate().publicKey.toBase58()
const CB_PROGRAM = 'ComputeBudget111111111111111111111111111111'

function mainnetFakes() {
  const calls: { payer: string; dest?: string; wrapSol?: boolean }[] = []
  const jup: SwapSource = {
    async swapInstructions(_q, payer, dest, opts) {
      calls.push({ payer, dest, wrapSol: opts?.wrapSol })
      return {
        computeBudgetInstructions: [fakeJupIx(CB_PROGRAM, 2)],
        setupInstructions: [],
        swapInstruction: fakeJupIx(SWAP_PROGRAM, 9),
        cleanupInstruction: null,
        otherInstructions: [],
        addressLookupTableAddresses: [],
      }
    },
  }
  const tools: MainnetTools = {
    blockhash: async () => BH,
    lookupTables: async () => [] as AddressLookupTableAccount[],
    tokenProgram: async () => TOKEN_2022_PROGRAM_ID,
  }
  return { jup, tools, calls }
}

describe('buildMainnetAutopayTx', () => {
  it('client pays; the swap delivers the stock to the freelancer’s Token-2022 account', async () => {
    const p = await planAutopay(deps(), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    const { jup, tools, calls } = mainnetFakes()
    const tx = await buildMainnetAutopayTx(jup, tools, p, CLIENT, REF)
    const keys = tx.message.staticAccountKeys.map((k) => k.toBase58())
    expect(keys[0]).toBe(CLIENT.toBase58()) // fee payer
    expect(calls[0].payer).toBe(CLIENT.toBase58())
    expect(keys).toContain(calls[0].dest)
    expect(keys).toContain(SWAP_PROGRAM)
    expect(keys).toContain(TOKEN_2022_PROGRAM_ID.toBase58())
    expect(keys).toContain(REF.toBase58())
    expect(keys).toContain(MEMO_PROGRAM_ID)
    expect(tx.message.header.numRequiredSignatures).toBe(1) // only the client signs
  })
  it('skipped: no swap, no compute budget, just USDC and the memo', async () => {
    const p = await planAutopay(deps({ out: '6700000' }), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    const { jup, tools, calls } = mainnetFakes()
    const tx = await buildMainnetAutopayTx(jup, tools, p, CLIENT, REF)
    const keys = tx.message.staticAccountKeys.map((k) => k.toBase58())
    expect(calls).toHaveLength(0)
    expect(keys).not.toContain(SWAP_PROGRAM)
    expect(keys).not.toContain(CB_PROGRAM)
    expect(keys).toContain(REF.toBase58())
  })
})

describe('recordOf', () => {
  it('remembers what must land: kept USDC and the least stock', async () => {
    const p: AutopayPlan = await planAutopay(deps(), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    const r = recordOf(p, REF, 7)
    expect(r).toMatchObject({ reference: REF.toBase58(), owner: OWNER, total: '500000000', invest: '50000000', keep: '450000000', decision: 'invest', stockMint: SPY.mint, atMs: 7 })
    expect(r.minStockOut).toBe(p.check!.quote.otherAmountThreshold)
  })
  it('judge mode records the test mint and the exact minted amount', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', reg(), $500)
    const r = recordOf(p, REF, 7, { stockMint: cfg.testStocks[SPY.id], stockOut: 123n })
    expect(r).toMatchObject({ stockMint: cfg.testStocks[SPY.id].toBase58(), minStockOut: '123', stockOut: '123' })
  })
})

// ---------- pay with any token ----------

import { ComputeBudgetProgram, SystemProgram, Transaction as LegacyTx } from '@solana/web3.js'
import {
  buildMainnetPayWithTx,
  dedupeAccountCreates,
  fitsInOneTx,
  mergeComputeBudget,
  EXTRA_UNITS,
  paymentMemo,
} from './autopay'
import type { ConversionPlan } from './convert'
import { combinedTermsHash } from './convert'
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token'
import { WSOL } from './test-helpers'

const conv = (over: Partial<ConversionPlan> = {}): ConversionPlan => ({
  cluster: 'mainnet',
  mint: WSOL,
  symbol: 'SOL',
  decimals: 9,
  usdcOut: $500,
  inAmount: 2_510_000_000n,
  maxIn: 2_535_100_000n,
  priceUsd: 200,
  result: { ok: true, costUsd: 502, maxCostUsd: 507, premium: 0.004, reasons: ['ok'] },
  quote: { inputMint: WSOL, outputMint: 'x', inAmount: '2510000000', outAmount: '500000000', otherAmountThreshold: '2535100000', priceImpactPct: '0', slippageBps: 100, routePlan: [] },
  termsHash: 'c'.repeat(64),
  checkedAtMs: NOW,
  ...over,
})

const cbIx = (tag: 2 | 3, v: number) => {
  const data = Buffer.alloc(tag === 2 ? 5 : 9)
  data[0] = tag
  if (tag === 2) data.writeUInt32LE(v, 1)
  else data.writeBigUInt64LE(BigInt(v), 1)
  return { programId: ComputeBudgetProgram.programId.toBase58(), accounts: [], data: data.toString('base64') }
}

/** Fake Jupiter whose invest swap (the one with a destination) can be made huge. */
function payWithFakes(investAccounts = 1) {
  const calls: { payer: string; dest?: string; wrapSol?: boolean }[] = []
  const jup: SwapSource = {
    async swapInstructions(_q, payer, dest, opts) {
      calls.push({ payer, dest, wrapSol: opts?.wrapSol })
      const n = dest ? investAccounts : 1
      return {
        computeBudgetInstructions: [cbIx(2, dest ? 300_000 : 200_000), cbIx(3, dest ? 5_000 : 9_000)],
        setupInstructions: [],
        swapInstruction: {
          programId: SWAP_PROGRAM,
          accounts: Array.from({ length: n }, () => ({ pubkey: Keypair.generate().publicKey.toBase58(), isSigner: false, isWritable: true })),
          data: Buffer.from([dest ? 9 : 8]).toString('base64'),
        },
        cleanupInstruction: null,
        otherInstructions: [],
        addressLookupTableAddresses: [],
      }
    },
  }
  return { jup, calls, tools: mainnetFakes().tools }
}

describe('client message when paying with another token', () => {
  it('shows the token amount, the dollar value and where it goes', async () => {
    const p = await planAutopay(deps(), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    expect(clientMessage(p, conv())).toBe(
      `Pay about 2.51 SOL ($500 at a rate checked against CoinGecko) to ${OWNER.slice(0, 4)}…${OWNER.slice(-4)}: they receive $450 in USDC and $50 in SP500 xStock.`,
    )
  })
  it('not invested: received as USDC', async () => {
    const p = await planAutopay(deps({ out: '6700000' }), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    expect(clientMessage(p, conv())).toMatch(/They receive it as USDC\.$/)
  })
})

describe('paymentMemo', () => {
  it('USDC payments keep the plain memo', async () => {
    const p = await planAutopay(deps(), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    expect(paymentMemo(p)).toBe(memoFor(p))
  })
  it('paid with a token: one memo binding the invest terms and the conversion terms', async () => {
    const p = await planAutopay(deps(), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    const c = conv()
    expect(paymentMemo(p, c)).toBe(`payday:paywith:v1:${combinedTermsHash(memoFor(p), c.termsHash)}`)
  })
})

describe('mergeComputeBudget', () => {
  it('one limit (the sum) and one price (the higher)', () => {
    const out = mergeComputeBudget([[cbIx(2, 200_000), cbIx(3, 9_000)], [cbIx(2, 300_000), cbIx(3, 5_000)]])
    expect(out).toHaveLength(2)
    expect(out[0].data[0]).toBe(2)
    expect(out[0].data.readUInt32LE(1)).toBe(500_000)
    expect(out[1].data[0]).toBe(3)
    expect(out[1].data.readBigUInt64LE(1)).toBe(9_000n)
  })
  it('caps the limit at 1.4M units', () => {
    expect(mergeComputeBudget([[cbIx(2, 1_000_000)], [cbIx(2, 1_000_000)]])[0].data.readUInt32LE(1)).toBe(1_400_000)
  })
  it('ignores other programs', () => {
    expect(mergeComputeBudget([[fakeJupIx(SWAP_PROGRAM, 2)]])).toEqual([])
  })
  it('adds room for our own instructions on top of the swaps', () => {
    expect(mergeComputeBudget([[cbIx(2, 200_000)]], EXTRA_UNITS)[0].data.readUInt32LE(1)).toBe(200_000 + EXTRA_UNITS)
  })
  it('one swap (pay with SOL, nothing invested): the limit still covers the transfer, accounts and memo', async () => {
    const p = await planAutopay(deps({ out: '6700000' }), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    const { jup, tools } = payWithFakes()
    const tx = await buildMainnetAutopayTx(jup, tools, p, CLIENT, REF, conv())
    const keys = tx.message.staticAccountKeys.map((k) => k.toBase58())
    const limits = tx.message.compiledInstructions.filter((ix) => keys[ix.programIdIndex] === CB_PROGRAM && ix.data[0] === 2)
    expect(limits).toHaveLength(1)
    expect(Buffer.from(limits[0].data).readUInt32LE(1)).toBe(200_000 + EXTRA_UNITS)
  })
})

describe('dedupeAccountCreates', () => {
  it('drops a repeated idempotent account create, keeps everything else', () => {
    const mint = Keypair.generate().publicKey
    const ownerPk = new PublicKey(OWNER)
    const create = () => createAssociatedTokenAccountIdempotentInstruction(CLIENT, getAssociatedTokenAddressSync(mint, ownerPk), ownerPk, mint)
    const memo = SystemProgram.transfer({ fromPubkey: CLIENT, toPubkey: ownerPk, lamports: 1 })
    expect(dedupeAccountCreates([create(), memo, create(), memo])).toHaveLength(3)
  })
})

describe('buildMainnetAutopayTx paid with a token', () => {
  it('converts first (SOL wrapped, into the client’s own USDC), then splits; one signer', async () => {
    const p = await planAutopay(deps(), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    const { jup, tools, calls } = payWithFakes()
    const tx = await buildMainnetAutopayTx(jup, tools, p, CLIENT, REF, conv())
    expect(calls[0]).toEqual({ payer: CLIENT.toBase58(), dest: undefined, wrapSol: true })
    expect(calls[1].dest).toBeDefined()
    const keys = tx.message.staticAccountKeys
    const progOf = (i: number) => keys[tx.message.compiledInstructions[i].programIdIndex].toBase58()
    const progs = tx.message.compiledInstructions.map((_, i) => progOf(i))
    expect(progs.filter((p) => p === ComputeBudgetProgram.programId.toBase58())).toHaveLength(2) // merged: one limit + one price
    const swaps = tx.message.compiledInstructions.filter((ix) => keys[ix.programIdIndex].toBase58() === SWAP_PROGRAM)
    expect(swaps.map((s) => s.data[0])).toEqual([8, 9]) // conversion before invest
    expect(progs.filter((p) => p === MEMO_PROGRAM_ID)).toHaveLength(1)
    expect(keys.map((k) => k.toBase58())).toContain(REF.toBase58())
    expect(tx.message.header.numRequiredSignatures).toBe(1)
  })
  it('a non-SOL token is not wrapped', async () => {
    const p = await planAutopay(deps(), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    const { jup, tools, calls } = payWithFakes()
    await buildMainnetAutopayTx(jup, tools, p, CLIENT, REF, conv({ mint: Keypair.generate().publicKey.toBase58(), symbol: 'BONK' }))
    expect(calls[0].wrapSol).toBe(false)
  })
  it('not invested: only the conversion swap', async () => {
    const p = await planAutopay(deps({ out: '6700000' }), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    const { jup, tools, calls } = payWithFakes()
    await buildMainnetAutopayTx(jup, tools, p, CLIENT, REF, conv())
    expect(calls).toHaveLength(1)
  })
})

describe('buildMainnetPayWithTx', () => {
  it('uses the best route when everything fits', async () => {
    const p = await planAutopay(deps(), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    const { jup, tools } = payWithFakes()
    const sizes: number[] = []
    const r = await buildMainnetPayWithTx(jup, tools, async (m) => (sizes.push(m), conv()), p, CLIENT, REF)
    expect(sizes).toEqual([20])
    expect(r.plan.decision).toBe('invest')
    expect(fitsInOneTx(r.tx)).toBe(true)
  })
  it('too big to invest too: still converts, lands all as USDC, and says why', async () => {
    const p = await planAutopay(deps(), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    const { jup, tools, calls } = payWithFakes(40) // invest swap needs 40 extra accounts: cannot fit
    const sizes: number[] = []
    const r = await buildMainnetPayWithTx(jup, tools, async (m) => (sizes.push(m), conv()), p, CLIENT, REF)
    expect(sizes).toEqual([20, 12])
    expect(r.plan).toMatchObject({ decision: 'unavailable', invest: 0n, keep: $500 })
    expect(r.plan.reasons[0]).toMatch(/did not fit/)
    expect(calls.at(-1)?.dest).toBeUndefined() // last build: conversion only
    expect(fitsInOneTx(r.tx)).toBe(true)
  })
  it('never builds a conversion that failed its price check', async () => {
    const p = await planAutopay(deps(), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    const { jup, tools, calls } = payWithFakes()
    const bad = conv({ result: { ok: false, costUsd: 520, maxCostUsd: 530, premium: 0.04, reasons: ['Converting would cost 4.00% more than CoinGecko’s price.'] } })
    await expect(buildMainnetPayWithTx(jup, tools, async () => bad, p, CLIENT, REF)).rejects.toThrow(/4.00% more.*Pay with USDC/)
    expect(calls).toHaveLength(0)
  })
  it('a smaller route that passes the check is used when the best one fails it', async () => {
    const p = await planAutopay(deps(), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    const { jup, tools } = payWithFakes()
    const bad = conv({ result: { ok: false, costUsd: null, maxCostUsd: null, premium: null, reasons: ['x'] } })
    const r = await buildMainnetPayWithTx(jup, tools, async (m) => (m === 20 ? bad : conv()), p, CLIENT, REF)
    expect(r.plan.decision).toBe('invest')
  })
})

describe('buildDevnetAutopayTx paid with devnet SOL', () => {
  const devConv = conv({ cluster: 'devnet', inAmount: 2_500_000_000n, maxIn: 2_500_000_000n, quote: undefined })
  it('client sends SOL to the treasury; the treasury pays the USDC; the stock is minted', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', reg(), $500)
    const { tx, stockOut } = buildDevnetAutopayTx(cfg, p, CLIENT, REF, BH, devConv)
    const sol = tx.instructions[0]
    expect(sol.programId.equals(SystemProgram.programId)).toBe(true)
    expect(sol.keys[0].pubkey.equals(CLIENT)).toBe(true)
    expect(sol.keys[1].pubkey.equals(treasury.publicKey)).toBe(true)
    expect(sol.data.readBigUInt64LE(4)).toBe(2_500_000_000n)
    const transfers = tx.instructions.filter((i) => i.programId.equals(TOKEN_PROGRAM_ID) && i.data[0] === 12)
    expect(transfers).toHaveLength(1) // only the kept USDC, from the treasury; no client USDC needed
    expect(transfers[0].keys[3].pubkey.equals(treasury.publicKey)).toBe(true)
    expect(transfers[0].data.readBigUInt64LE(1)).toBe(450_000_000n)
    expect(transfers[0].keys.some((k) => k.pubkey.equals(REF))).toBe(true)
    expect(stockOut > 0n).toBe(true)
    const memos = tx.instructions.filter((i) => i.programId.toBase58() === MEMO_PROGRAM_ID)
    expect(memos).toHaveLength(1)
    expect(memos[0].data.toString()).toBe(paymentMemo(p, devConv))
  })
  it('the client signs only their SOL transfer', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', reg(), $500)
    const { tx } = buildDevnetAutopayTx(cfg, p, CLIENT, REF, BH, devConv)
    const back = LegacyTx.from(tx.serialize({ requireAllSignatures: false }))
    expect(back.signatures.map((s) => s.publicKey.toBase58()).sort()).toEqual([CLIENT.toBase58(), treasury.publicKey.toBase58()].sort())
  })
  it('simulated client (treasury) sends no SOL to itself', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', reg(), $500)
    const { tx } = buildDevnetAutopayTx(cfg, p, treasury.publicKey, REF, BH, devConv)
    expect(tx.instructions.some((i) => i.programId.equals(SystemProgram.programId))).toBe(false)
    expect(tx.verifySignatures(true)).toBe(true)
  })
  it('test mode converts SOL only', async () => {
    const p = await planAutopay(deps(), OWNER, 'devnet', reg(), $500)
    expect(() => buildDevnetAutopayTx(cfg, p, CLIENT, REF, BH, conv({ mint: Keypair.generate().publicKey.toBase58() }))).toThrow(/SOL only/)
  })
})

describe('recordOf paid with a token', () => {
  it('remembers the token, the amounts and the memo', async () => {
    const p = await planAutopay(deps(), OWNER, 'mainnet', reg({ cluster: 'mainnet' }), $500)
    const r = recordOf(p, REF, 7, undefined, conv())
    expect(r.paidWith).toEqual({ mint: WSOL, symbol: 'SOL', inAmount: '2510000000', maxIn: '2535100000', termsHash: 'c'.repeat(64), memo: paymentMemo(p, conv()) })
  })
})
