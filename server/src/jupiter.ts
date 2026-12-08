// Jupiter: executable quotes and swap transactions on Solana mainnet.

import type { Fetch } from './coingecko'

export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

export interface JupiterQuote {
  inputMint: string
  outputMint: string
  inAmount: string
  outAmount: string
  otherAmountThreshold: string
  priceImpactPct: string
  slippageBps: number
  routePlan: { swapInfo: { label?: string } }[]
  [k: string]: unknown
}

export class JupiterError extends Error {}

export class Jupiter {
  constructor(
    private readonly f: Fetch = fetch,
    private readonly base = 'https://lite-api.jup.ag/swap/v1',
  ) {}

  async quote(inputMint: string, outputMint: string, amount: bigint, slippageBps = 50, opts: { exactOut?: boolean; maxAccounts?: number } = {}): Promise<JupiterQuote> {
    if (amount <= 0n) throw new JupiterError('Amount must be positive.')
    const extra = `${opts.exactOut ? '&swapMode=ExactOut' : ''}${opts.maxAccounts ? `&maxAccounts=${opts.maxAccounts}` : ''}`
    const url = `${this.base}/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}&slippageBps=${slippageBps}&restrictIntermediateTokens=true${extra}`
    const res = await this.f(url)
    const body = (await res.json().catch(() => ({}))) as JupiterQuote & { error?: string }
    if (!res.ok || body.error || !body.outAmount) {
      throw new JupiterError(body.error ?? `Jupiter quote failed (${res.status})`)
    }
    return body
  }

  /** A ready-to-sign swap transaction (base64, versioned) for the user's wallet. */
  async swapTransaction(quote: JupiterQuote, userPublicKey: string): Promise<{ tx: string; lastValidBlockHeight: number }> {
    const res = await this.f(`${this.base}/swap`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        quoteResponse: quote,
        userPublicKey,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: 'auto',
      }),
    })
    const body = (await res.json().catch(() => ({}))) as { swapTransaction?: string; lastValidBlockHeight?: number; error?: string }
    if (!res.ok || !body.swapTransaction) throw new JupiterError(body.error ?? `Jupiter swap failed (${res.status})`)
    return { tx: body.swapTransaction, lastValidBlockHeight: body.lastValidBlockHeight ?? 0 }
  }

  /**
   * Swap instructions to compose into a bigger transaction (auto-invest links):
   * `payer` (the client) pays the USDC; the stock lands in `destinationTokenAccount`
   * (the freelancer's token account, created earlier in the same transaction).
   */
  async swapInstructions(quote: JupiterQuote, payer: string, destinationTokenAccount?: string, opts: { wrapSol?: boolean } = {}): Promise<JupSwapInstructions> {
    const res = await this.f(`${this.base}/swap-instructions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        quoteResponse: quote,
        userPublicKey: payer,
        ...(destinationTokenAccount ? { destinationTokenAccount } : {}),
        wrapAndUnwrapSol: opts.wrapSol === true,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: 'auto',
      }),
    })
    const body = (await res.json().catch(() => ({}))) as Partial<JupSwapInstructions> & { error?: string }
    if (!res.ok || body.error || !body.swapInstruction) throw new JupiterError(body.error ?? `Jupiter swap-instructions failed (${res.status})`)
    return {
      computeBudgetInstructions: body.computeBudgetInstructions ?? [],
      setupInstructions: body.setupInstructions ?? [],
      swapInstruction: body.swapInstruction,
      cleanupInstruction: body.cleanupInstruction ?? null,
      otherInstructions: body.otherInstructions ?? [],
      addressLookupTableAddresses: body.addressLookupTableAddresses ?? [],
    }
  }
}

export interface JupIx {
  programId: string
  accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[]
  data: string
}

export interface JupSwapInstructions {
  computeBudgetInstructions: JupIx[]
  setupInstructions: JupIx[]
  swapInstruction: JupIx
  cleanupInstruction: JupIx | null
  otherInstructions: JupIx[]
  addressLookupTableAddresses: string[]
}

export const routeLabel = (q: JupiterQuote) =>
  q.routePlan
    .map((r) => r.swapInfo.label)
    .filter(Boolean)
    .join(' > ') || 'unknown'
