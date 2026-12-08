import type { IncomingMessage } from 'node:http'
import { describe, expect, it } from 'vitest'

import { clientIp, MinuteLimiter } from './rate-limit'

const req = (xff: string | undefined, remote = '10.0.0.1') => ({ headers: xff ? { 'x-forwarded-for': xff } : {}, socket: { remoteAddress: remote } }) as unknown as IncomingMessage

describe('MinuteLimiter', () => {
  it('allows max requests per key per minute, then resets', () => {
    let t = 0
    const l = new MinuteLimiter(2, () => t)
    expect([l.take('a'), l.take('a'), l.take('a')]).toEqual([true, true, false])
    expect(l.take('b')).toBe(true)
    t = 60_000
    expect(l.take('a')).toBe(true)
  })
  it('keeps a bounded number of keys', () => {
    const l = new MinuteLimiter(1, () => 0, 3)
    for (const k of ['a', 'b', 'c', 'd', 'e']) expect(l.take(k)).toBe(true)
  })
})

describe('clientIp', () => {
  it('ignores the header from a caller on the internet (it could be forged)', () => expect(clientIp(req('1.2.3.4'), false)).toBe('10.0.0.1'))
  it('trusts the header from our proxy on the same machine', () => expect(clientIp(req('6.6.6.6, 1.2.3.4', '127.0.0.1'), false)).toBe('1.2.3.4'))
  it('behind the proxy, uses the entry the proxy added, not ones the client sent', () => {
    expect(clientIp(req('6.6.6.6, 1.2.3.4'), true)).toBe('1.2.3.4')
    expect(clientIp(req(undefined), true)).toBe('10.0.0.1')
  })
})
