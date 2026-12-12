// Shared state for the Payday screens: mode (from the wallet's cluster),
// the connected address, server data, and the user's token holdings.

import { address as toAddress } from '@solana/kit'
import { useQuery } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { Platform } from 'react-native'

import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'

import { formatLocal } from '@/core/money'

import { api } from './api'
import { MAINNET_USDC, TOKEN_2022_PROGRAM, TOKEN_PROGRAM, type Mode } from './config'
import { useSettings } from './settings'

export function usePaydayMode() {
  const { cluster } = useAppCluster()
  const mode: Mode = cluster.id === 'solana:mainnet' ? 'live' : 'judge'
  const apiCluster = mode === 'live' ? ('mainnet' as const) : ('devnet' as const)
  return { mode, apiCluster }
}

// Browser preview only (design checks): there is no wallet app in a browser, so a
// read-only address stands in. Never used on a phone.
// Opt in by opening the page once with ?preview (remembered for the browser tab).
function previewOwner(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null
  if (window.location.search.includes('preview')) window.sessionStorage.setItem('payday-preview', '1')
  return window.sessionStorage.getItem('payday-preview') ? (process.env.EXPO_PUBLIC_PREVIEW_OWNER ?? null) : null
}
const PREVIEW_OWNER = previewOwner()

export function useOwner(): string | null {
  const { account } = useMobileWallet()
  return account ? String(account.address) : PREVIEW_OWNER
}

export function useStocks() {
  return useQuery({ queryKey: ['stocks'], queryFn: api.stocks, staleTime: 5 * 60_000 })
}

export function useRate() {
  const { currency } = useSettings()
  return useQuery({
    queryKey: ['rate', currency],
    queryFn: () => (currency === 'usd' ? Promise.resolve({ currency, perUsd: 1 }) : api.rate(currency)),
    staleTime: 10 * 60_000,
  })
}

/** The connected wallet's .skr name and Seeker Genesis Token (read from mainnet by the server). */
export function useSeekerId() {
  const owner = useOwner()
  return useQuery({ queryKey: ['seeker', owner], queryFn: () => api.seeker(owner!), enabled: Boolean(owner), staleTime: 60 * 60 * 1000, retry: 1 })
}

export function useJudgeConfig() {
  const { mode } = usePaydayMode()
  return useQuery({ queryKey: ['judge-config'], queryFn: api.judgeConfig, enabled: mode === 'judge', staleTime: Infinity, retry: 1 })
}

export function useEvents() {
  const owner = useOwner()
  const { apiCluster } = usePaydayMode()
  return useQuery({
    queryKey: ['events', owner, apiCluster],
    queryFn: () => api.events(owner!, apiCluster),
    enabled: Boolean(owner),
    refetchInterval: 15_000,
  })
}

/** USDC balance and stock holdings, read from the cluster the wallet is on. */
export function useHoldings() {
  const owner = useOwner()
  const { client, cluster } = useAppCluster()
  const { mode } = usePaydayMode()
  const judge = useJudgeConfig()
  const stocks = useStocks()

  const usdcMint = mode === 'live' ? MAINNET_USDC : judge.data?.testUsdcMint
  // In judge mode the test stock mints stand in for the real ones; prices stay real.
  const stockByMint = new Map<string, { id: string; symbol: string; priceUsd: number }>()
  for (const s of stocks.data?.stocks ?? []) {
    const mint = mode === 'live' ? s.mint : judge.data?.testStocks[s.id]
    if (mint) stockByMint.set(mint, { id: s.id, symbol: s.symbol, priceUsd: s.priceUsd })
  }

  return useQuery({
    queryKey: ['holdings', cluster.id, owner, usdcMint, stockByMint.size],
    enabled: Boolean(owner && usdcMint),
    refetchInterval: 15_000,
    queryFn: async () => {
      const amounts = new Map<string, number>()
      for (const programId of [TOKEN_PROGRAM, TOKEN_2022_PROGRAM]) {
        const { value } = await client.rpc
          .getTokenAccountsByOwner(toAddress(owner!), { programId: toAddress(programId) }, { encoding: 'jsonParsed' })
          .send()
        for (const acc of value) {
          const info = (acc.account.data as { parsed: { info: { mint: string; tokenAmount: { uiAmountString: string } } } }).parsed.info
          amounts.set(info.mint, (amounts.get(info.mint) ?? 0) + Number(info.tokenAmount.uiAmountString))
        }
      }
      const usdc = amounts.get(usdcMint!) ?? 0
      // SOL counts toward your money on mainnet (test-mode SOL is worthless, so it is left out there).
      let sol = 0
      let solUsd = 0
      if (mode === 'live') {
        const [{ value: lamports }, price] = await Promise.all([
          client.rpc.getBalance(toAddress(owner!), { commitment: 'confirmed' }).send(),
          api.solPrice().catch(() => null),
        ])
        sol = Number(lamports) / 1e9
        solUsd = price ? sol * price.usd : 0
      }
      const held = [...stockByMint.entries()]
        .filter(([mint]) => (amounts.get(mint) ?? 0) > 0)
        .map(([mint, s]) => {
          const amount = amounts.get(mint)!
          return { mint, id: s.id, symbol: s.symbol, amount, valueUsd: amount * s.priceUsd }
        })
      return { usdc, sol, solUsd, stocks: held, stocksUsd: held.reduce((t, h) => t + h.valueUsd, 0) }
    },
  })
}

export function useLedger() {
  const owner = useOwner()
  const { apiCluster } = usePaydayMode()
  const { stockId, percentBps } = useSettings()
  return useQuery({
    queryKey: ['ledger', owner, apiCluster, stockId, percentBps],
    queryFn: () => api.ledger(owner!, apiCluster, stockId, percentBps),
    enabled: Boolean(owner),
    refetchInterval: 60_000,
  })
}

export function useHistory(id: string, days: number) {
  return useQuery({ queryKey: ['history', id, days], queryFn: () => api.history(id, days), staleTime: 30 * 60_000 })
}

/** Format a USD amount in the user's currency. */
export function useMoney() {
  const { currency } = useSettings()
  const rate = useRate()
  const perUsd = rate.data?.perUsd ?? 1
  return {
    currency,
    local: (usd: number) => formatLocal(usd, currency === 'usd' ? 1 : perUsd, currency),
    usd: (usd: number) => formatLocal(usd, 1, 'usd'),
  }
}
