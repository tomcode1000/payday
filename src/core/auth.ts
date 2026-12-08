// Wallet sign-in: the exact text the wallet signs to prove the person owns the wallet.
// It is free, is not a transaction, and moves no money. The server issues the nonce and checks
// the signature against this text, then gives the app a session token for settings changes.

export const SIGN_IN_TTL_MS = 5 * 60 * 1000

export function signInMessage(p: { owner: string; nonce: string; issuedAt: string }): string {
  return [
    'Sign in to Payday',
    '',
    'This proves you own this wallet. It is free, it is not a transaction, and it moves no money.',
    '',
    `Wallet: ${p.owner}`,
    `Nonce: ${p.nonce}`,
    `Issued at: ${p.issuedAt}`,
  ].join('\n')
}
