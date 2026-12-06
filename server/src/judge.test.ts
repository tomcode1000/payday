import { Keypair, SystemProgram, Transaction } from '@solana/web3.js'
import { describe, expect, it } from 'vitest'
import {
  buildBuyTx,
  buildPayTx,
  DailyLimiter,
  JudgeError,
  MEMO_PROGRAM_ID,
  stockAmountFor,
  verifyJudgeTx,
  type JudgeConfig,
} from './judge'

const treasury = Keypair.generate()
const judge = Keypair.generate()
const cfg: JudgeConfig = {
  treasury,
  testUsdcMint: Keypair.generate().publicKey,
  testStocks: { 'sp500-xstock': Keypair.generate().publicKey },
}
const BH = '11111111111111111111111111111111' // any valid base58 hash

describe('stockAmountFor', () => {
  it('$50 at $727.46 -> 0.06873230 tokens', () => expect(stockAmountFor(50_000_000n, 727.46)).toBe(6_873_230n))
  it('rounds down', () => expect(stockAmountFor(1n, 1000)).toBe(0n))
  it('rejects zero, negative and NaN prices', () => {
    for (const p of [0, -1, Number.NaN]) expect(() => stockAmountFor(1n, p)).toThrow(JudgeError)
  })
})

describe('buildPayTx', () => {
  it('is fully signed by the treasury and pays fees itself', () => {
    const tx = buildPayTx(cfg, judge.publicKey, 500_000_000n, BH)
    expect(tx.feePayer?.equals(treasury.publicKey)).toBe(true)
    expect(tx.verifySignatures(true)).toBe(true)
  })
  it('creates the ATA, transfers and labels the payment', () => {
    const tx = buildPayTx(cfg, judge.publicKey, 1n, BH)
    expect(tx.instructions).toHaveLength(3)
    expect(tx.instructions[2].programId.toBase58()).toBe(MEMO_PROGRAM_ID)
    expect(tx.instructions[2].data.toString()).toMatch(/demo-client-payment/)
  })
  it('the judge is not a signer (so the watcher treats it as incoming)', () => {
    const tx = buildPayTx(cfg, judge.publicKey, 1n, BH)
    const signers = tx.compileMessage().accountKeys.slice(0, tx.compileMessage().header.numRequiredSignatures)
    expect(signers.map((k) => k.toBase58())).toEqual([treasury.publicKey.toBase58()])
  })
})

describe('buildBuyTx', () => {
  const build = () => buildBuyTx(cfg, judge.publicKey, 'sp500-xstock', 50_000_000n, 727.46, 'ab'.repeat(32), BH)

  it('needs exactly the treasury and the judge to sign', () => {
    const { tx } = build()
    const m = tx.compileMessage()
    const signers = m.accountKeys.slice(0, m.header.numRequiredSignatures).map((k) => k.toBase58())
    expect(signers.sort()).toEqual([treasury.publicKey.toBase58(), judge.publicKey.toBase58()].sort())
  })
  it('is incomplete until the judge signs, then verifies', () => {
    const { tx } = build()
    expect(tx.verifySignatures(true)).toBe(false)
    tx.partialSign(judge)
    expect(tx.verifySignatures(true)).toBe(true)
  })
  it('returns the stock amount priced at CoinGecko', () => expect(build().stockOut).toBe(6_873_230n))
  it('writes the terms hash in a memo', () => {
    const memo = build().tx.instructions.find((i) => i.programId.toBase58() === MEMO_PROGRAM_ID)!
    expect(memo.data.toString()).toBe(`payday:v1:${'ab'.repeat(32)}`)
  })
  it('serializes without the judge signature for the wallet to complete', () => {
    const b64 = build().tx.serialize({ requireAllSignatures: false }).toString('base64')
    const back = Transaction.from(Buffer.from(b64, 'base64'))
    expect(back.feePayer?.equals(treasury.publicKey)).toBe(true)
  })
  it('rejects stocks without a test token', () =>
    expect(() => buildBuyTx(cfg, judge.publicKey, 'tesla-xstock', 1n, 1, 'h', BH)).toThrow(/no test token/))
  it('rejects zero amounts', () =>
    expect(() => buildBuyTx(cfg, judge.publicKey, 'sp500-xstock', 0n, 1, 'h', BH)).toThrow(/positive/))
  it('rejects amounts too small to buy one unit', () =>
    expect(() => buildBuyTx(cfg, judge.publicKey, 'sp500-xstock', 1n, 1e9, 'h', BH)).toThrow(/too small/))
})

describe('verifyJudgeTx', () => {
  it('accepts a fully signed judge buy', () => {
    const { tx } = buildBuyTx(cfg, judge.publicKey, 'sp500-xstock', 50_000_000n, 700, 'h', BH)
    tx.partialSign(judge)
    expect(() => verifyJudgeTx(cfg, tx)).not.toThrow()
  })
  it('rejects a missing signature', () => {
    const { tx } = buildBuyTx(cfg, judge.publicKey, 'sp500-xstock', 50_000_000n, 700, 'h', BH)
    expect(() => verifyJudgeTx(cfg, tx)).toThrow(/missing a signature/)
  })
  it('rejects transactions not paid by the treasury', () => {
    const tx = new Transaction({ feePayer: judge.publicKey, recentBlockhash: BH })
    tx.add(SystemProgram.transfer({ fromPubkey: judge.publicKey, toPubkey: treasury.publicKey, lamports: 1 }))
    expect(() => verifyJudgeTx(cfg, tx)).toThrow(/Not a Payday/)
  })
  it('rejects other programs, e.g. a SOL drain from the treasury', () => {
    const tx = new Transaction({ feePayer: treasury.publicKey, recentBlockhash: BH })
    tx.add(SystemProgram.transfer({ fromPubkey: treasury.publicKey, toPubkey: judge.publicKey, lamports: 1e9 }))
    tx.sign(treasury)
    expect(() => verifyJudgeTx(cfg, tx)).toThrow(/Unexpected program/)
  })
})

describe('DailyLimiter', () => {
  it('allows up to the cap per key per day', () => {
    let t = Date.parse('2026-12-07T10:00:00Z')
    const l = new DailyLimiter(2, () => t)
    expect([l.take('a'), l.take('a'), l.take('a')]).toEqual([true, true, false])
    expect(l.take('b')).toBe(true)
    t += 24 * 3600_000
    expect(l.take('a')).toBe(true)
  })
})
