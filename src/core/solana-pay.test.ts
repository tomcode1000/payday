import { describe, expect, it } from 'vitest'
import { buildTransferRequest, parseTransferRequest } from './solana-pay'

const ME = 'MeWa11et11111111111111111111111111111111111'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

describe('buildTransferRequest', () => {
  it('builds a USDC request with amount and label', () => {
    expect(buildTransferRequest({ recipient: ME, amount: '50', splToken: USDC, label: 'Payday', message: 'Invoice #12' })).toBe(
      `solana:${ME}?amount=50&spl-token=${USDC}&label=Payday&message=Invoice%20%2312`,
    )
  })
  it('amount is optional', () => expect(buildTransferRequest({ recipient: ME })).toBe(`solana:${ME}`))
  it('adds references', () => expect(buildTransferRequest({ recipient: ME, references: [USDC] })).toContain(`reference=${USDC}`))
  it('rejects a bad recipient', () => expect(() => buildTransferRequest({ recipient: 'nope' })).toThrow(/Recipient/))
  it('rejects bad amounts', () => {
    for (const amount of ['-1', '0', 'abc', '1e3']) expect(() => buildTransferRequest({ recipient: ME, amount })).toThrow(/Amount/)
  })
  it('rejects a bad token', () => expect(() => buildTransferRequest({ recipient: ME, splToken: 'x' })).toThrow(/Token/))
  it('rejects a bad reference', () => expect(() => buildTransferRequest({ recipient: ME, references: ['x'] })).toThrow(/Reference/))
})

describe('parseTransferRequest', () => {
  it('round-trips', () => {
    const r = { recipient: ME, amount: '12.5', splToken: USDC, label: 'Payday & Co', message: 'Thanks!', memo: 'm 1', references: [USDC] }
    expect(parseTransferRequest(buildTransferRequest(r))).toEqual(r)
  })
  it('rejects non-Solana-Pay links', () => expect(() => parseTransferRequest('https://example.com')).toThrow())
})
