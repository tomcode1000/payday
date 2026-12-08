// Wallet sign-in and sessions.
//
// 1. POST /auth/nonce {owner}       -> a one-time nonce and the exact text to sign (5 minutes).
// 2. The wallet signs that text (Mobile Wallet Adapter signMessages; free, not a transaction).
// 3. POST /auth/verify {owner, signature} -> checks the ed25519 signature against the text the server
//    issued, burns the nonce, and returns a session token bound to that wallet (30 days).
// 4. Routes that change a wallet's settings or record data for it need `Authorization: Bearer <token>`
//    for that same wallet.
//
// Tokens are HMAC-SHA256 signed with a server secret, so they cannot be forged or moved to another
// wallet. Nothing here can move funds: payments are always signed by the payer in their own wallet.

import { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as edVerify } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import bs58 from 'bs58'

import { SIGN_IN_TTL_MS, signInMessage } from '../../src/core/auth'

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status = 401,
  ) {
    super(message)
  }
}

const SESSION_MS = 30 * 24 * 60 * 60 * 1000
const MAX_PENDING = 10_000

const b64url = (b: Buffer) => b.toString('base64url')

/** True when `signature` is a valid ed25519 signature of `message` by the wallet `owner`. */
export function verifyWalletSignature(owner: string, message: Uint8Array, signature: Uint8Array): boolean {
  try {
    const pub = bs58.decode(owner)
    if (pub.length !== 32 || signature.length !== 64) return false
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: b64url(Buffer.from(pub)) }, format: 'jwk' })
    return edVerify(null, message, key, signature)
  } catch {
    return false
  }
}

/**
 * Wallets return either the 64-byte signature or the signed payload (message followed by the
 * signature). Returns the signature, or null when the payload does not match the message.
 */
export function signatureFrom(payload: Uint8Array, message: Uint8Array): Uint8Array | null {
  if (payload.length === 64) return payload
  if (payload.length === message.length + 64 && Buffer.from(payload.subarray(0, message.length)).equals(Buffer.from(message))) return payload.subarray(message.length)
  return null
}

export interface Auth {
  nonce(owner: string): { nonce: string; message: string }
  verify(owner: string, signatureBase64: string): { token: string; expiresAtMs: number }
  /** The wallet a valid token belongs to, or null. */
  ownerOf(token: string | null | undefined): string | null
}

export function makeAuth(secret: Buffer, now: () => number = Date.now): Auth {
  if (secret.length < 32) throw new Error('Session secret must be at least 32 bytes.')
  const pending = new Map<string, { owner: string; message: string; until: number }>()

  const mac = (body: string) => createHmac('sha256', secret).update(body).digest()

  function prune() {
    const t = now()
    for (const [k, v] of pending) if (v.until <= t) pending.delete(k)
    while (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value!)
  }

  return {
    nonce(owner) {
      prune()
      const nonce = randomBytes(18).toString('base64url')
      const message = signInMessage({ owner, nonce, issuedAt: new Date(now()).toISOString() })
      pending.set(nonce, { owner, message, until: now() + SIGN_IN_TTL_MS })
      return { nonce, message }
    },

    verify(owner, signatureBase64) {
      let payload: Uint8Array
      try {
        payload = Buffer.from(signatureBase64, 'base64')
      } catch {
        throw new AuthError('Bad signature.', 400)
      }
      // Find the sign-in this wallet was asked to sign. Each nonce works once.
      for (const [nonce, p] of pending) {
        if (p.owner !== owner || p.until <= now()) continue
        const msg = new TextEncoder().encode(p.message)
        const sig = signatureFrom(payload, msg)
        if (sig && verifyWalletSignature(owner, msg, sig)) {
          pending.delete(nonce)
          const expiresAtMs = now() + SESSION_MS
          const body = `v1.${owner}.${expiresAtMs}`
          return { token: `${body}.${b64url(mac(body))}`, expiresAtMs }
        }
      }
      throw new AuthError('The wallet signature did not match. Try signing in again.')
    },

    ownerOf(token) {
      if (!token) return null
      const parts = token.split('.')
      if (parts.length !== 4 || parts[0] !== 'v1') return null
      const [v, owner, exp, sig] = parts
      const body = `${v}.${owner}.${exp}`
      const want = mac(body)
      let got: Buffer
      try {
        got = Buffer.from(sig, 'base64url')
      } catch {
        return null
      }
      if (got.length !== want.length || !timingSafeEqual(got, want)) return null
      if (!/^\d{1,15}$/.test(exp) || Number(exp) <= now()) return null
      return owner
    },
  }
}

/**
 * The session secret: SESSION_SECRET (hex or base64, 32+ bytes) if set, else a random one kept in a
 * file next to the store (created once, readable only by this user), so restarts keep sessions.
 */
export function loadSessionSecret(envValue: string | undefined, file: string): Buffer {
  if (envValue) {
    const b = /^[0-9a-f]+$/i.test(envValue) ? Buffer.from(envValue, 'hex') : Buffer.from(envValue, 'base64')
    if (b.length < 32) throw new Error('SESSION_SECRET must be at least 32 bytes.')
    return b
  }
  if (existsSync(file)) return Buffer.from(readFileSync(file, 'utf8').trim(), 'hex')
  const b = randomBytes(32)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, b.toString('hex'), { mode: 0o600 })
  return b
}

/** The bearer token from an Authorization header. */
export function bearer(header: string | string[] | undefined): string | null {
  const h = Array.isArray(header) ? header[0] : header
  const m = /^Bearer ([A-Za-z0-9._-]{20,400})$/.exec(h ?? '')
  return m ? m[1] : null
}
