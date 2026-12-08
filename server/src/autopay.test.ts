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
  const calls: { payer: string; dest: string }[] = []
  const jup: SwapSource = {
    async swapInstructions(_q, payer, dest) {
      calls.push({ payer, dest })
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
