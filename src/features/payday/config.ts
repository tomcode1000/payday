// Where the app finds the Payday server, and fixed Solana addresses.
// EXPO_PUBLIC_API_URL is set at build/dev time (see .env.example at the repo root).

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:8787').replace(/\/$/, '')

export const MAINNET_USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS5EPFLc1TC1Jy8xTBK8uKqA'
export const MAINNET_RPC = 'https://api.mainnet-beta.solana.com'

export type Mode = 'judge' | 'live'

export const explorerTx = (signature: string, mode: Mode) =>
  `https://explorer.solana.com/tx/${signature}${mode === 'judge' ? '?cluster=devnet' : ''}`
