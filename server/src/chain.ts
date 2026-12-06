// Solana access behind a small interface, so the watcher can be tested
// without a network.

import { Connection, PublicKey, type ParsedTransactionWithMeta } from '@solana/web3.js'
import type { ParsedTx } from '../../src/core/payment-detect'

export interface ChainReader {
  recentSignatures(address: string, limit: number): Promise<string[]>
  parsedTx(signature: string): Promise<ParsedTx | null>
  onAccountChange(address: string, cb: () => void): () => void
  decimals(mint: string): Promise<number>
}

export function toParsedTx(signature: string, tx: ParsedTransactionWithMeta): ParsedTx {
  return {
    signature,
    blockTime: tx.blockTime ?? null,
    err: tx.meta?.err ?? null,
    accountKeys: tx.transaction.message.accountKeys.map((k) => ({ pubkey: k.pubkey.toBase58(), signer: k.signer })),
    preTokenBalances: (tx.meta?.preTokenBalances ?? []).map((b) => ({
      accountIndex: b.accountIndex,
      mint: b.mint,
      owner: b.owner,
      uiTokenAmount: { amount: b.uiTokenAmount.amount, decimals: b.uiTokenAmount.decimals },
    })),
    postTokenBalances: (tx.meta?.postTokenBalances ?? []).map((b) => ({
      accountIndex: b.accountIndex,
      mint: b.mint,
      owner: b.owner,
      uiTokenAmount: { amount: b.uiTokenAmount.amount, decimals: b.uiTokenAmount.decimals },
    })),
  }
}

export class Web3Chain implements ChainReader {
  private decimalsCache = new Map<string, number>()
  constructor(readonly connection: Connection) {}

  async recentSignatures(address: string, limit: number): Promise<string[]> {
    const sigs = await this.connection.getSignaturesForAddress(new PublicKey(address), { limit }, 'confirmed')
    return sigs.filter((s) => !s.err).map((s) => s.signature)
  }

  async parsedTx(signature: string): Promise<ParsedTx | null> {
    const tx = await this.connection.getParsedTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 })
    return tx ? toParsedTx(signature, tx) : null
  }

  onAccountChange(address: string, cb: () => void): () => void {
    const id = this.connection.onAccountChange(new PublicKey(address), () => cb(), { commitment: 'confirmed' })
    return () => void this.connection.removeAccountChangeListener(id)
  }

  async decimals(mint: string): Promise<number> {
    const hit = this.decimalsCache.get(mint)
    if (hit != null) return hit
    const info = await this.connection.getParsedAccountInfo(new PublicKey(mint))
    const data = info.value?.data
    const d = data && 'parsed' in data ? (data.parsed?.info?.decimals as number | undefined) : undefined
    if (typeof d !== 'number') throw new Error(`Not a token mint: ${mint}`)
    this.decimalsCache.set(mint, d)
    return d
  }
}
