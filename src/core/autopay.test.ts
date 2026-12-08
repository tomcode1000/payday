import { describe, expect, it } from 'vitest'
import { AutopayError, autopayEndpoint, autopayLink, autopayMemo, MAX_PAYMENT, MIN_INVEST, parseAutopayLink, splitPayment } from './autopay'

const OWNER = '9X1mfkNLvYkFXx9J7BJgCMtQXBtdnrx56AwzE7ThQJen'
const SERVER = 'https://payday.example.io'
const HASH = 'a'.repeat(64)

describe('splitPayment', () => {
  it('10% of $500 -> invest $50, keep $450', () => {
    expect(splitPayment(500_000_000n, 1000)).toEqual({ invest: 50_000_000n, keep: 450_000_000n })
  })
  it('parts always add up to the total exactly', () => {
    for (const total of [1n, 7n, 999_999n, 123_456_789n, 4_999_999_999n]) {
      for (const bps of [0, 1, 333, 1000, 2000, 5000, 9999, 10_000]) {
        const s = splitPayment(total, bps)
        expect(s.invest + s.keep).toBe(total)
        expect(s.invest >= 0n && s.keep >= 0n).toBe(true)
      }
    }
  })
  it('rounds the invested share down, never up', () => {
    expect(splitPayment(33_333_333n, 1000).invest).toBe(3_333_333n)
  })
  it('skips investing when the share is under the minimum', () => {
    expect(splitPayment(4_000_000n, 1000)).toEqual({ invest: 0n, keep: 4_000_000n })
    expect(splitPayment(MIN_INVEST * 10n, 1000).invest).toBe(MIN_INVEST)
  })
  it('0% invests nothing; 100% keeps nothing', () => {
    expect(splitPayment(100_000_000n, 0)).toEqual({ invest: 0n, keep: 100_000_000n })
    expect(splitPayment(100_000_000n, 10_000)).toEqual({ invest: 100_000_000n, keep: 0n })
  })
  it('rejects zero, negative and oversized payments', () => {
    expect(() => splitPayment(0n, 1000)).toThrow(AutopayError)
    expect(() => splitPayment(-1n, 1000)).toThrow(AutopayError)
    expect(() => splitPayment(MAX_PAYMENT + 1n, 1000)).toThrow(AutopayError)
    expect(splitPayment(MAX_PAYMENT, 1000).invest).toBe(MAX_PAYMENT / 10n)
  })
  it('rejects bad percentages', () => {
    for (const bps of [-1, 10_001, 1.5, Number.NaN]) expect(() => splitPayment(1_000_000n, bps)).toThrow(AutopayError)
  })
})

describe('autopay links', () => {
  const link = { server: SERVER, owner: OWNER, cluster: 'devnet' as const, amount: '500' }

  it('builds the endpoint with recipient, amount and cluster', () => {
    expect(autopayEndpoint(link)).toBe(`${SERVER}/pay?to=${OWNER}&amount=500&cluster=devnet`)
  })
  it('URL-encodes the endpoint after solana: as the Solana Pay spec requires', () => {
    const url = autopayLink(link)
    expect(url.startsWith('solana:https%3A%2F%2F')).toBe(true)
    expect(url).not.toContain('?')
  })
  it('round-trips through parse', () => {
    expect(parseAutopayLink(autopayLink(link))).toEqual(link)
    expect(parseAutopayLink(autopayLink({ ...link, server: `${SERVER}/`, amount: '12.5' }))).toEqual({ ...link, amount: '12.5' })
  })
  it('refuses http, bad owners, bad amounts and bad clusters', () => {
    expect(() => autopayLink({ ...link, server: 'http://x.io' })).toThrow(AutopayError)
    expect(() => autopayLink({ ...link, owner: 'nope' })).toThrow(AutopayError)
    for (const amount of ['', '0', '-1', 'abc', '1.1234567']) expect(() => autopayLink({ ...link, amount })).toThrow(AutopayError)
    expect(() => autopayLink({ ...link, cluster: 'testnet' as never })).toThrow(AutopayError)
  })
  it('refuses links that are not Payday transaction requests', () => {
    expect(() => parseAutopayLink(`solana:${OWNER}?amount=1`)).toThrow(AutopayError)
    expect(() => parseAutopayLink('https://x.io/pay')).toThrow(AutopayError)
    expect(() => parseAutopayLink(`solana:${encodeURIComponent('https://x.io/other?to=' + OWNER)}`)).toThrow(AutopayError)
  })
})

describe('autopayMemo', () => {
  it('invested payments carry the terms hash', () => expect(autopayMemo({ invested: true, termsHash: HASH })).toBe(`payday:auto:v1:${HASH}`))
  it('an invested payment without a valid hash is refused', () => {
    expect(() => autopayMemo({ invested: true })).toThrow(AutopayError)
    expect(() => autopayMemo({ invested: true, termsHash: 'xyz' })).toThrow(AutopayError)
  })
  it('skipped payments carry a short, safe reason', () => {
    expect(autopayMemo({ invested: false, reason: 'wait' })).toBe('payday:auto:skip:wait')
    expect(autopayMemo({ invested: false, reason: 'Price 1.4% above <market>!' })).toMatch(/^payday:auto:skip:[a-z0-9-]{1,40}$/)
    expect(autopayMemo({ invested: false })).toBe('payday:auto:skip:not-invested')
  })
})
