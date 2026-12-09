// Every on-chain address the app hard-codes must be a real 32-byte address. A one-character typo in
// the Token-2022 program id once broke the balance check (stocks showed as worth $0).
import { getBase58Encoder } from '@solana/kit'
import { describe, expect, it } from 'vitest'

import { MAINNET_USDC, TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from '../features/payday/config'

const ADDRESSES = { TOKEN_PROGRAM, TOKEN_2022_PROGRAM, MAINNET_USDC }

describe('hard-coded addresses', () => {
  it.each(Object.entries(ADDRESSES))('%s is a valid 32-byte address', (_, a) => {
    expect(getBase58Encoder().encode(a)).toHaveLength(32)
  })
  it('uses the real Token and Token-2022 program ids', () => {
    expect(TOKEN_PROGRAM).toBe('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
    expect(TOKEN_2022_PROGRAM).toBe('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')
  })
})
