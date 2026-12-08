import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { bearer, loadSessionSecret, makeAuth, signatureFrom, verifyWalletSignature } from './auth'
import { testWallet } from './test-helpers'


const secret = randomBytes(32)

describe('wallet signatures', () => {
  it('accepts the wallet’s own signature and nothing else', () => {
    const w = testWallet()
    const other = testWallet()
    const msg = Buffer.from('hello')
    expect(verifyWalletSignature(w.owner, msg, w.sign('hello'))).toBe(true)
    expect(verifyWalletSignature(other.owner, msg, w.sign('hello'))).toBe(false)
    expect(verifyWalletSignature(w.owner, Buffer.from('hellO'), w.sign('hello'))).toBe(false)
    expect(verifyWalletSignature('not-an-address', msg, w.sign('hello'))).toBe(false)
  })

  it('reads a bare signature or a signed payload (message + signature), and rejects a payload for another message', () => {
    const msg = Buffer.from('abc')
    const sig = Buffer.alloc(64, 7)
    expect(signatureFrom(sig, msg)).toEqual(sig)
    expect(Buffer.from(signatureFrom(Buffer.concat([msg, sig]), msg)!)).toEqual(sig)
    expect(signatureFrom(Buffer.concat([Buffer.from('xyz'), sig]), msg)).toBeNull()
    expect(signatureFrom(Buffer.alloc(10), msg)).toBeNull()
  })
})

describe('sign-in and sessions', () => {
  it('signs a wallet in: nonce, signature, token bound to that wallet', () => {
    const auth = makeAuth(secret)
    const w = testWallet()
    const { message } = auth.nonce(w.owner)
    expect(message).toContain(`Wallet: ${w.owner}`)
    expect(message).toContain('moves no money')
    const { token } = auth.verify(w.owner, w.sign(message).toString('base64'))
    expect(auth.ownerOf(token)).toBe(w.owner)
  })

  it('a sign-in works once (no replay)', () => {
    const auth = makeAuth(secret)
    const w = testWallet()
    const sig = w.sign(auth.nonce(w.owner).message).toString('base64')
    auth.verify(w.owner, sig)
    expect(() => auth.verify(w.owner, sig)).toThrow(/did not match/)
  })

  it('refuses another wallet’s signature, and a signature for another wallet’s nonce', () => {
    const auth = makeAuth(secret)
    const victim = testWallet()
    const attacker = testWallet()
    const { message } = auth.nonce(victim.owner)
    expect(() => auth.verify(victim.owner, attacker.sign(message).toString('base64'))).toThrow()
    expect(() => auth.verify(attacker.owner, attacker.sign(message).toString('base64'))).toThrow()
  })

  it('a sign-in expires after 5 minutes', () => {
    let t = 1_000_000
    const auth = makeAuth(secret, () => t)
    const w = testWallet()
    const sig = w.sign(auth.nonce(w.owner).message).toString('base64')
    t += 5 * 60 * 1000 + 1
    expect(() => auth.verify(w.owner, sig)).toThrow()
  })

  it('a session expires after 30 days', () => {
    let t = 1_000_000
    const auth = makeAuth(secret, () => t)
    const w = testWallet()
    const { token } = auth.verify(w.owner, w.sign(auth.nonce(w.owner).message).toString('base64'))
    t += 30 * 24 * 60 * 60 * 1000 + 1
    expect(auth.ownerOf(token)).toBeNull()
  })

  it('a token cannot be forged, edited to another wallet, or used with another server secret', () => {
    const auth = makeAuth(secret)
    const w = testWallet()
    const other = testWallet()
    const { token } = auth.verify(w.owner, w.sign(auth.nonce(w.owner).message).toString('base64'))
    const [v, , exp, mac] = token.split('.')
    expect(auth.ownerOf(`${v}.${other.owner}.${exp}.${mac}`)).toBeNull()
    expect(auth.ownerOf(`${v}.${w.owner}.${Number(exp) + 1}.${mac}`)).toBeNull()
    expect(auth.ownerOf(`${v}.${w.owner}.${exp}.AAAA`)).toBeNull()
    expect(makeAuth(randomBytes(32)).ownerOf(token)).toBeNull()
    for (const junk of [null, '', 'x', 'v1.a.b', 'v2.a.1.b']) expect(auth.ownerOf(junk)).toBeNull()
  })

  it('needs a strong server secret', () => expect(() => makeAuth(Buffer.alloc(8))).toThrow())
})

describe('session secret', () => {
  it('is created once in a private file and reused after a restart', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'payday-')), 'data', 'session-secret')
    const a = loadSessionSecret(undefined, file)
    expect(a.length).toBe(32)
    expect(loadSessionSecret(undefined, file)).toEqual(a)
    expect(readFileSync(file, 'utf8')).toBe(a.toString('hex'))
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o077).toBe(0)
  })
  it('can come from SESSION_SECRET, which must be 32+ bytes', () => {
    expect(loadSessionSecret('ab'.repeat(32), 'unused').length).toBe(32)
    expect(() => loadSessionSecret('abcd', 'unused')).toThrow()
  })
})

describe('bearer', () => {
  it('reads only a well-formed bearer token', () => {
    expect(bearer('Bearer v1.abcdefghijklmnopqrstuvwxyz.1.x')).toBe('v1.abcdefghijklmnopqrstuvwxyz.1.x')
    expect(bearer('Basic abc')).toBeNull()
    expect(bearer(undefined)).toBeNull()
    expect(bearer('Bearer <script>')).toBeNull()
  })
})
