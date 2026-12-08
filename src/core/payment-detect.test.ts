import { describe, expect, it } from 'vitest'
import { detectIncoming, ownerDelta, type ParsedTx } from './payment-detect'

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const ME = 'MeWa11et11111111111111111111111111111111111'
const CLIENT = 'C1ient1111111111111111111111111111111111111'
const MINTS = new Set([USDC])

const bal = (accountIndex: number, owner: string, amount: string, mint = USDC) => ({
  accountIndex,
  mint,
  owner,
  uiTokenAmount: { amount, decimals: 6 },
})

const payment = (over: Partial<ParsedTx> = {}): ParsedTx => ({
  signature: 'sig1',
  blockTime: 1765000000,
  err: null,
  accountKeys: [
    { pubkey: CLIENT, signer: true },
    { pubkey: 'ataClient', signer: false },
    { pubkey: 'ataMe', signer: false },
  ],
  preTokenBalances: [bal(1, CLIENT, '900000000'), bal(2, ME, '10000000')],
  postTokenBalances: [bal(1, CLIENT, '400000000'), bal(2, ME, '510000000')],
  ...over,
})

describe('detectIncoming', () => {
  it('finds a $500 USDC payment and its sender', () => {
    expect(detectIncoming(payment(), ME, MINTS)).toEqual([
      { signature: 'sig1', mint: USDC, amount: 500_000_000n, decimals: 6, from: CLIENT, blockTime: 1765000000 },
    ])
  })

  it('handles a brand-new token account (no pre balance)', () => {
    const r = detectIncoming(payment({ preTokenBalances: [bal(1, CLIENT, '900000000')] }), ME, MINTS)
    expect(r[0].amount).toBe(510_000_000n)
  })

  it('ignores failed transactions', () => {
    expect(detectIncoming(payment({ err: { InstructionError: [0, 'Custom'] } }), ME, MINTS)).toEqual([])
  })

  it("ignores transactions the owner signed (their own swaps, Payday's own buys)", () => {
    const tx = payment({ accountKeys: [{ pubkey: ME, signer: true }] })
    expect(detectIncoming(tx, ME, MINTS)).toEqual([])
  })

  it('ignores outgoing payments', () => {
    const tx = payment({
      preTokenBalances: [bal(1, CLIENT, '0'), bal(2, ME, '510000000')],
      postTokenBalances: [bal(1, CLIENT, '500000000'), bal(2, ME, '10000000')],
    })
    expect(detectIncoming(tx, ME, MINTS)).toEqual([])
  })

  it('ignores tokens we are not watching', () => {
    const other = 'OtherMint1111111111111111111111111111111111'
    const tx = payment({
      preTokenBalances: [bal(1, CLIENT, '9', other), bal(2, ME, '0', other)],
      postTokenBalances: [bal(1, CLIENT, '0', other), bal(2, ME, '9', other)],
    })
    expect(detectIncoming(tx, ME, MINTS)).toEqual([])
  })

  it('ignores dust under the minimum', () => {
    expect(detectIncoming(payment(), ME, MINTS, 600_000_000n)).toEqual([])
  })

  it('sums several of my token accounts for the same mint', () => {
    const tx = payment({
      preTokenBalances: [bal(1, CLIENT, '900'), bal(2, ME, '0'), bal(3, ME, '0')],
      postTokenBalances: [bal(1, CLIENT, '0'), bal(2, ME, '400'), bal(3, ME, '500')],
    })
    expect(detectIncoming(tx, ME, MINTS)[0].amount).toBe(900n)
  })

  it('counts a closed account of mine as an outflow', () => {
    const tx = payment({
      preTokenBalances: [bal(1, CLIENT, '0'), bal(2, ME, '100'), bal(3, ME, '50')],
      postTokenBalances: [bal(1, CLIENT, '0'), bal(2, ME, '150')],
    })
    expect(detectIncoming(tx, ME, MINTS)).toEqual([]) // 50 just moved between my own accounts
  })

  it('returns a null sender when no one else lost the token (e.g. a mint)', () => {
    const tx = payment({ preTokenBalances: [], postTokenBalances: [bal(2, ME, '1000000')] })
    expect(detectIncoming(tx, ME, MINTS)[0].from).toBeNull()
  })

  it('picks the biggest sender when several paid in one transaction', () => {
    const tx = payment({
      preTokenBalances: [bal(1, CLIENT, '100'), bal(4, 'Small', '10'), bal(2, ME, '0')],
      postTokenBalances: [bal(1, CLIENT, '0'), bal(4, 'Small', '0'), bal(2, ME, '110')],
    })
    expect(detectIncoming(tx, ME, MINTS)[0].from).toBe(CLIENT)
  })

  it('reports several watched mints separately', () => {
    const SOLMINT = 'So11111111111111111111111111111111111111112'
    const tx = payment({
      preTokenBalances: [bal(2, ME, '0'), bal(5, ME, '0', SOLMINT)],
      postTokenBalances: [bal(2, ME, '7'), bal(5, ME, '9', SOLMINT)],
    })
    const r = detectIncoming(tx, ME, new Set([USDC, SOLMINT]))
    expect(r.map((p) => p.mint).sort()).toEqual([SOLMINT, USDC].sort())
  })

  it('null blockTime becomes null', () => {
    expect(detectIncoming(payment({ blockTime: undefined }), ME, MINTS)[0].blockTime).toBeNull()
  })
})

describe('ownerDelta', () => {
  const O = 'Owner1111111111111111111111111111111111111'
  const X = 'Other1111111111111111111111111111111111111'
  const M = 'Mint11111111111111111111111111111111111111'
  const N = 'Mint21111111111111111111111111111111111111'
  const bal = (accountIndex: number, owner: string, mint: string, amount: string) => ({ accountIndex, owner, mint, uiTokenAmount: { amount, decimals: 6 } })
  const tx = (pre: ReturnType<typeof bal>[], post: ReturnType<typeof bal>[]) => ({ signature: 's', err: null, accountKeys: [], preTokenBalances: pre, postTokenBalances: post })

  it('counts a new account as arriving from zero', () => expect(ownerDelta(tx([], [bal(1, O, M, '70')]), O, M)).toBe(70n))
  it('nets changes across the owner’s accounts of that mint', () => {
    expect(ownerDelta(tx([bal(1, O, M, '10'), bal(2, O, M, '5')], [bal(1, O, M, '30'), bal(2, O, M, '0')]), O, M)).toBe(15n)
  })
  it('ignores other owners and other mints', () => {
    expect(ownerDelta(tx([], [bal(1, X, M, '99'), bal(2, O, N, '99')]), O, M)).toBe(0n)
  })
  it('a closed account counts as its balance leaving', () => expect(ownerDelta(tx([bal(1, O, M, '40')], []), O, M)).toBe(-40n))
})
