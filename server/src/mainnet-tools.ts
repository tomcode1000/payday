// Live Solana reads the auto-invest link builder needs on mainnet.

import { PublicKey, type AddressLookupTableAccount, type Connection } from '@solana/web3.js'
import type { MainnetTools } from './autopay'

export function web3MainnetTools(connection: Connection): MainnetTools {
  const programs = new Map<string, PublicKey>()
  return {
    async blockhash() {
      return (await connection.getLatestBlockhash('confirmed')).blockhash
    },
    async lookupTables(addresses) {
      const out: AddressLookupTableAccount[] = []
      for (const a of addresses) {
        const t = (await connection.getAddressLookupTable(new PublicKey(a))).value
        if (t) out.push(t)
      }
      return out
    },
    async tokenProgram(mint) {
      const hit = programs.get(mint)
      if (hit) return hit
      const info = await connection.getAccountInfo(new PublicKey(mint))
      if (!info) throw new Error(`Mint not found: ${mint}`)
      programs.set(mint, info.owner)
      return info.owner
    },
  }
}
