// Save: check the price against CoinGecko, then buy with one wallet signature.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useLocalSearchParams } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Input } from 'heroui-native/input'
import { useState } from 'react'
import { Linking, Text, View } from 'react-native'

import { parseSaveParams, pct, saveFromPayment, verdictCopy } from '@/core/app-logic'
import { fromBaseUnits, formatLocal, toBaseUnits, USDC_DECIMALS } from '@/core/money'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { formatError } from '@/features/wallet/util/format-error'

import { api, type CheckResult } from './api'
import { explorerTx } from './config'
import { useSettings } from './settings'
import { signAndSubmit } from './sign-and-submit'
import { useOwner, usePaydayMode, useRate, useStocks } from './use-payday'

const TONE = { success: 'text-success', warning: 'text-warning', danger: 'text-danger' } as const

export function PaydaySave() {
  const params = useLocalSearchParams<{ payment?: string; bps?: string }>()
  const settings = useSettings()
  const { payment, bps } = parseSaveParams(params, settings.percentBps)
  const initial = payment ? fromBaseUnits(saveFromPayment(payment, bps), USDC_DECIMALS) : '10'
  const [usdc, setUsdc] = useState(initial)
  const owner = useOwner()
  const { connect, signTransactions } = useMobileWallet()
  const { client } = useAppCluster()
  const { mode, apiCluster } = usePaydayMode()
  const rate = useRate()
  const stocks = useStocks()
  const qc = useQueryClient()

  const stock = stocks.data?.stocks.find((s) => s.id === settings.stockId)
  const validAmount = (() => {
    try {
      return toBaseUnits(usdc, USDC_DECIMALS) > 0n
    } catch {
      return false
    }
  })()

  const check = useQuery({
    queryKey: ['check', settings.stockId, usdc],
    queryFn: () => api.check(settings.stockId, usdc),
    enabled: validAmount,
    refetchInterval: 30_000,
    retry: 1,
  })

  const buy = useMutation({
    mutationFn: async ({ force }: { force: boolean }) => {
      if (!owner) throw new Error('Connect your wallet first.')
      const built = mode === 'judge' ? await api.judgeBuy(owner, settings.stockId, usdc, force) : await api.swap(owner, settings.stockId, usdc, force)
      const signature = await signAndSubmit({ txBase64: built.tx, mode, signTransactions, client })
      await api.saved({ owner, cluster: apiCluster, signature, usdc, stockId: settings.stockId, termsHash: built.check.termsHash }).catch(() => {})
      return { signature, check: built.check }
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['holdings'] }),
  })

  const local = (usd: number) => formatLocal(usd, rate.data?.perUsd ?? 1, settings.currency)

  if (buy.data) return <Done signature={buy.data.signature} check={buy.data.check} mode={mode} />

  return (
    <ShellUiPage>
      {payment ? (
        <Text className="text-muted">{`You got paid ${local(Number(fromBaseUnits(payment, USDC_DECIMALS)))}. Saving ${bps / 100}%:`}</Text>
      ) : null}

      <View className="gap-2">
        <Text className="font-semibold text-foreground">Amount (USDC)</Text>
        <Input keyboardType="decimal-pad" onChangeText={setUsdc} value={usdc} />
        {validAmount && settings.currency !== 'usd' ? <Text className="text-muted">{`≈ ${local(Number(usdc))}`}</Text> : null}
      </View>

      <Text className="text-foreground">{stock ? `Into ${stock.name} (${stock.symbol})` : `Into ${settings.stockId}`}</Text>

      {check.isLoading ? <Text className="text-muted">Checking the price against CoinGecko…</Text> : null}
      {check.error ? <Text className="text-danger">{formatError(check.error)}</Text> : null}
      {check.data ? <VerdictCard c={check.data} usdc={usdc} /> : null}

      {check.data && owner ? (
        <ActionButton
          c={check.data}
          usdc={usdc}
          busy={buy.isPending}
          onBuy={(force) => buy.mutate({ force })}
        />
      ) : null}
      {!owner ? <WalletUiConnectButton connect={connect}>Connect wallet to buy</WalletUiConnectButton> : null}
      {buy.error ? <Text className="text-danger">{formatError(buy.error)}</Text> : null}

      <Text className="text-center text-xs text-muted">
        {mode === 'judge'
          ? 'Judge mode: the price check uses live mainnet data; the buy settles in devnet test tokens.'
          : 'Live: a real Jupiter swap on mainnet. You pay the network fee.'}
      </Text>
    </ShellUiPage>
  )
}

function VerdictCard({ c, usdc }: { c: CheckResult; usdc: string }) {
  const copy = verdictCopy(c.verdict, c.stock.symbol, usdc)
  const out = Number(fromBaseUnits(BigInt(c.stockOut), c.stockDecimals))
  return (
    <Card className="gap-3 p-5">
      <Text className={`text-2xl font-bold ${TONE[copy.tone]}`}>{copy.title}</Text>
      <Row label="You'd pay per share" value={`$${c.effectiveUsd.toFixed(2)}`} />
      <Row label="CoinGecko price" value={c.spotUsd != null ? `$${c.spotUsd.toFixed(2)}` : '—'} />
      <Row label="Difference" value={pct(c.premiumVsSpot)} />
      <Row label="You get" value={`${out.toFixed(6)} ${c.stock.symbol}`} />
      <Row label="Market" value={c.market.phase === 'open' ? 'US market open' : `US market closed (${c.market.reason})`} />
      <Row label="Route" value={c.route} />
      {c.reasons.map((r) => (
        <Text className="text-sm leading-relaxed text-foreground" key={r}>{`• ${r}`}</Text>
      ))}
      <Text className="text-xs text-muted">{c.attribution}</Text>
    </Card>
  )
}

function ActionButton({ c, usdc, busy, onBuy }: { c: CheckResult; usdc: string; busy: boolean; onBuy: (force: boolean) => void }) {
  const copy = verdictCopy(c.verdict, c.stock.symbol, usdc)
  if (!copy.action) return null
  return (
    <Button isDisabled={busy} variant={c.verdict === 'buy' ? 'primary' : 'outline'} onPress={() => onBuy(c.verdict === 'wait')} size="lg">
      {busy ? 'Waiting for your wallet…' : copy.action}
    </Button>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between gap-4">
      <Text className="text-muted">{label}</Text>
      <Text className="flex-shrink text-right text-foreground">{value}</Text>
    </View>
  )
}

function Done({ signature, check, mode }: { signature: string; check: CheckResult; mode: 'judge' | 'live' }) {
  return (
    <ShellUiPage centered>
      <Text className="text-3xl font-bold text-foreground">Saved.</Text>
      <Text className="text-lg text-muted">{`You bought ${check.stock.symbol} at a fair price.`}</Text>
      <Card className="gap-2 p-5">
        <Card.Description>Proof on-chain</Card.Description>
        <Text className="text-sm text-foreground">
          {mode === 'judge'
            ? `The transaction memo carries payday:v1:${check.termsHash.slice(0, 16)}…, the hash of the terms you agreed to.`
            : 'Your Jupiter swap is on Solana mainnet.'}
        </Text>
      </Card>
      <Button onPress={() => void Linking.openURL(explorerTx(signature, mode))}>View on Solana Explorer</Button>
    </ShellUiPage>
  )
}
