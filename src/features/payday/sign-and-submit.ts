// Sign a server-built transaction in the user's wallet (Mobile Wallet
// Adapter) and submit it.
//   live:  Jupiter swap, user is fee payer; we send it to mainnet ourselves.
//   judge: devnet buy partially signed by the treasury; the server checks and relays it.

import {
  getBase64Decoder,
  getBase64Encoder,
  getSignatureFromTransaction,
  getTransactionDecoder,
  getTransactionEncoder,
  type Base64EncodedWireTransaction,
} from '@solana/kit'
import type { useMobileWallet } from '@wallet-ui/react-native-kit'

import type { SolanaClient } from '@/features/cluster/data-access/create-solana-client'

import { api } from './api'
import type { Mode } from './config'

type SignTransactions = ReturnType<typeof useMobileWallet>['signTransactions']

export async function signAndSubmit(opts: {
  txBase64: string
  mode: Mode
  signTransactions: SignTransactions
  client: SolanaClient
}): Promise<string> {
  const { txBase64, mode, signTransactions, client } = opts
  const tx = getTransactionDecoder().decode(getBase64Encoder().encode(txBase64))
  const signed = await signTransactions(tx as Parameters<SignTransactions>[0])
  const wire = getBase64Decoder().decode(getTransactionEncoder().encode(signed as typeof tx))

  if (mode === 'judge') {
    const { signature } = await api.judgeSubmit(wire)
    return signature
  }

  const signature = getSignatureFromTransaction(signed as Parameters<typeof getSignatureFromTransaction>[0])
  await client.rpc.sendTransaction(wire as Base64EncodedWireTransaction, { encoding: 'base64' }).send()
  for (let i = 0; i < 30; i++) {
    const { value } = await client.rpc.getSignatureStatuses([signature]).send()
    const s = value[0]
    if (s?.err) throw new Error('The swap failed on-chain. Nothing was bought.')
    if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') return signature
    await new Promise((r) => setTimeout(r, 1000))
  }
  return signature
}
