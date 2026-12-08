// Live check of the Seeker identity lookup on Solana mainnet, saved as proof.
//
//   npm run seeker:check -- alice            # a .skr name: resolved to its owner, then looked up like a freelancer
//   npm run seeker:check -- <wallet address>
//
// Writes docs/runs/<date>-seeker-identity.json: the owner, the name Payday would show, the Genesis
// Token result, and the payment-page label. Read-only; nothing is signed or sent.

import { writeFileSync } from 'node:fs'
import { resolveSkrDomain } from '@solana-mobile/skr-domain'
import { createSolanaRpc } from '@solana/kit'

import { payeeLabel } from '../../../src/core/seeker'
import { mainnetSeekerSources, makeSeekerLookup } from '../seeker'

const rpcUrl = process.env.MAINNET_RPC_URL ?? 'https://api.mainnet-beta.solana.com'
const arg = process.argv[2] ?? 'alice'

async function main() {
  const started = new Date()
  let owner = arg
  let resolvedFrom: string | null = null
  if (arg.length < 32) {
    const r = await resolveSkrDomain(createSolanaRpc(rpcUrl), arg)
    if (!r) throw new Error(`${arg}.skr is not registered`)
    owner = r.owner
    resolvedFrom = `${arg.replace(/\.skr$/, '')}.skr`
  }
  const t = Date.now()
  const id = await makeSeekerLookup(mainnetSeekerSources(rpcUrl), { timeoutMs: 8000 })(owner)
  const run = {
    what: 'Seeker identity lookup on Solana mainnet (read-only), with Solana Mobile packages @solana-mobile/skr-domain and @solana-mobile/skr-genesis-token',
    at: started.toISOString(),
    rpc: rpcUrl.includes('api.mainnet-beta') ? 'public mainnet RPC' : 'private mainnet RPC (url not saved)',
    input: arg,
    resolvedFrom,
    owner,
    result: id,
    tookMs: Date.now() - t,
    paymentPage: { to: payeeLabel(owner, id), badge: id.genesis ? 'Verified Seeker owner' : null, walletLabel: id.name ? `Pay ${id.name} · Payday` : 'Payday' },
  }
  const file = `../docs/runs/${started.toISOString().slice(0, 10)}-seeker-identity.json`
  writeFileSync(file, JSON.stringify(run, null, 2) + '\n')
  console.log(JSON.stringify(run, null, 2))
  console.log('wrote', file)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
