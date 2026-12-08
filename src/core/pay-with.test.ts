import { describe, expect, it } from 'vitest'
import { autopayEndpoint, autopayLink, parseAutopayLink } from './autopay'
import {
  checkConversion,
  CONVERSION_LIMITS,
  conversionMemo,
  DEVNET_PAY_TOKENS,
  formatTokenAmount,
  lamportsFor,
  PAY_TOKENS,
  symbolOf,
  WSOL_MINT,
  type ConversionInput,
} from './pay-with'

const NOW = 1_800_000_000_000
// $500 paid with SOL at $200: fair cost is 2.5 SOL.
const base: ConversionInput = {
  usdcOut: 500_000_000n,
  inAmount: 2_510_000_000n, // 0.4% over CoinGecko
  maxIn: 2_535_100_000n,
  decimals: 9,
  priceImpact: 0.001,
  priceUsd: 200,
  updatedAtMs: NOW - 60_000,
  nowMs: NOW,
}

describe('checkConversion', () => {
  it('accepts a rate close to CoinGecko and reports the cost', () => {
    const r = checkConversion(base)
    expect(r.ok).toBe(true)
    expect(r.costUsd).toBeCloseTo(502, 6)
    expect(r.maxCostUsd).toBeCloseTo(507.02, 6)
    expect(r.premium).toBeCloseTo(0.004, 6)
  })
  it('refuses when the client would pay more than 2% over CoinGecko', () => {
    const r = checkConversion({ ...base, inAmount: 2_560_000_000n, maxIn: 2_600_000_000n })
    expect(r.ok).toBe(false)
    expect(r.reasons.join(' ')).toMatch(/more than CoinGecko/)
  })
  it('accepts exactly at the limit, refuses just over it', () => {
    const fair = 2_500_000_000n
    expect(checkConversion({ ...base, inAmount: (fair * 1019n) / 1000n, maxIn: fair * 2n }).ok).toBe(true)
    expect(checkConversion({ ...base, inAmount: (fair * 1021n) / 1000n, maxIn: fair * 2n }).ok).toBe(false)
  })
  it('a better-than-CoinGecko rate is fine', () => {
    expect(checkConversion({ ...base, inAmount: 2_480_000_000n }).ok).toBe(true)
  })
  it('a rate 25% off either way means broken data, never a bargain', () => {
    expect(checkConversion({ ...base, inAmount: 1_800_000_000n, maxIn: 1_900_000_000n }).reasons.join(' ')).toMatch(/broken/)
    expect(checkConversion({ ...base, inAmount: 3_200_000_000n, maxIn: 3_300_000_000n }).reasons.join(' ')).toMatch(/broken/)
  })
  it('refuses without a CoinGecko price', () => {
    expect(checkConversion({ ...base, priceUsd: null }).ok).toBe(false)
    expect(checkConversion({ ...base, priceUsd: 0 }).ok).toBe(false)
    expect(checkConversion({ ...base, updatedAtMs: null }).reasons[0]).toMatch(/no price/)
  })
  it('refuses a stale CoinGecko price', () => {
    const r = checkConversion({ ...base, updatedAtMs: NOW - CONVERSION_LIMITS.maxStaleMs - 1 })
    expect(r.ok).toBe(false)
    expect(r.reasons.join(' ')).toMatch(/stale/)
  })
  it('refuses a high price impact', () => {
    expect(checkConversion({ ...base, priceImpact: 0.03 }).reasons.join(' ')).toMatch(/impact/)
  })
  it('refuses nonsense quotes', () => {
    expect(checkConversion({ ...base, inAmount: 0n }).ok).toBe(false)
    expect(checkConversion({ ...base, maxIn: base.inAmount - 1n }).ok).toBe(false)
    expect(checkConversion({ ...base, usdcOut: 0n }).ok).toBe(false)
  })
  it('works for tokens with few decimals (BONK has 5)', () => {
    // $100 of BONK at $0.00002 = 5,000,000 BONK
    const r = checkConversion({ ...base, usdcOut: 100_000_000n, decimals: 5, inAmount: 500_500_000_000n, maxIn: 505_000_000_000n, priceUsd: 0.00002 })
    expect(r.ok).toBe(true)
    expect(r.premium).toBeCloseTo(0.001, 6)
  })
})

describe('lamportsFor (test mode SOL)', () => {
  it('converts at the given price', () => expect(lamportsFor(500_000_000n, 200)).toBe(2_500_000_000n))
  it('always rounds up so the payment is covered', () => {
    const l = lamportsFor(1_000_000n, 3)
    expect(l * 3_000_000n >= 1_000_000n * 1_000_000_000n).toBe(true)
    expect((l - 1n) * 3_000_000n < 1_000_000n * 1_000_000_000n).toBe(true)
  })
  it('refuses without a price', () => {
    expect(() => lamportsFor(1n, 0)).toThrow()
    expect(() => lamportsFor(1n, NaN)).toThrow()
  })
})

describe('memo, symbols, display', () => {
  it('conversion memo carries a sha256 hex hash', () => {
    expect(conversionMemo('a'.repeat(64))).toBe(`payday:paywith:v1:${'a'.repeat(64)}`)
    expect(() => conversionMemo('xyz')).toThrow()
  })
  it('known tokens have symbols; others show a short mint', () => {
    expect(symbolOf(WSOL_MINT)).toBe('SOL')
    expect(symbolOf(PAY_TOKENS[1].mint)).toBe('BONK')
    expect(symbolOf('Abcdefghijkmnopqrstuvwxyz123456789')).toBe('Abcd…')
  })
  it('quick picks are distinct mints; test mode offers SOL', () => {
    expect(new Set(PAY_TOKENS.map((t) => t.mint)).size).toBe(PAY_TOKENS.length)
    expect(DEVNET_PAY_TOKENS.map((t) => t.symbol)).toEqual(['SOL'])
  })
  it('formats token amounts readably', () => {
    expect(formatTokenAmount(2_500_000_000n, 9)).toBe('2.5')
    expect(formatTokenAmount(500_000_000_000n, 5)).toBe('5,000,000')
    expect(formatTokenAmount(123_456n, 9)).toBe('0.0001235')
  })
})

describe('links paid with another token', () => {
  const l = { server: 'https://payday.example.io', owner: '9X1mfkNLvYkFXx9J7BJgCMtQXBtdnrx56AwzE7ThQJen', cluster: 'mainnet' as const, amount: '500' }
  it('carries the token as pay=<mint>', () => {
    expect(autopayEndpoint({ ...l, pay: WSOL_MINT })).toBe(`https://payday.example.io/pay?to=${l.owner}&amount=500&cluster=mainnet&pay=${WSOL_MINT}`)
  })
  it('round-trips through the solana: link, alongside a page id', () => {
    const link = autopayLink({ ...l, invoice: 'AbCdEfGh12', pay: PAY_TOKENS[1].mint })
    expect(parseAutopayLink(link)).toEqual({ ...l, invoice: 'AbCdEfGh12', pay: PAY_TOKENS[1].mint })
  })
  it('rejects a token that is not a mint address', () => {
    expect(() => autopayEndpoint({ ...l, pay: 'SOL<script>' })).toThrow(/token/)
  })
  it('without pay= the link is unchanged (plain USDC)', () => {
    expect(autopayEndpoint(l)).not.toContain('pay=')
  })
})
