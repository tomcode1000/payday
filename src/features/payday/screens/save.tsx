// Invest flow: amount → price check → verdict (fair / high / stopped) → wallet → invested.

import Ionicons from '@expo/vector-icons/Ionicons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Image, Linking, Pressable, TextInput, View } from 'react-native'

import { parseSaveParams, pct, saveFromPayment } from '@/core/app-logic'
import { fromBaseUnits, toBaseUnits, USDC_DECIMALS } from '@/core/money'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { formatError } from '@/features/wallet/util/format-error'

import { api, type CheckResult } from '../api'
import { explorerTx, type Mode } from '../config'
import { useSettings } from '../settings'
import { signAndSubmit } from '../sign-and-submit'
import { useMoney, useOwner, usePaydayMode, useStocks } from '../use-payday'
import { Btn, Card, Compare, F, H1, IconBubble, Pill, Row, Screen, T, useColors } from '../ui/kit'
import { Dayo, moodForVerdict } from '../ui/dayo'
import { ResearchCard } from './research-card'
import { InfoNote, LoadingState } from './states'

function isAmount(v: string) {
  try {
    return toBaseUnits(v, USDC_DECIMALS) > 0n
  } catch {
    return false
  }
}

export function Save() {
  const params = useLocalSearchParams<{ payment?: string; bps?: string; from?: string }>()
  const s = useSettings()
  const { payment, bps } = parseSaveParams(params, s.percentBps)
  const [usdc, setUsdc] = useState(payment ? fromBaseUnits(saveFromPayment(payment, bps), USDC_DECIMALS) : '10')
  const [checking, setChecking] = useState(Boolean(payment))
  const owner = useOwner()
  const { signTransactions } = useMobileWallet()
  const { client } = useAppCluster()
  const { mode, apiCluster } = usePaydayMode()
  const money = useMoney()
  const stocks = useStocks()
  const qc = useQueryClient()
  const stock = stocks.data?.stocks.find((x) => x.id === s.stockId)
  const ok = isAmount(usdc)

  const check = useQuery({
    queryKey: ['check', s.stockId, usdc, s.maxPremiumBps],
    queryFn: () => api.check(s.stockId, usdc, s.maxPremiumBps),
    enabled: checking && ok,
    refetchInterval: 30_000,
    retry: 1,
  })

  const buy = useMutation({
    mutationFn: async (force: boolean) => {
      if (!owner) throw new Error('Connect your wallet first.')
      const built = mode === 'judge' ? await api.judgeBuy(owner, s.stockId, usdc, force, s.maxPremiumBps) : await api.swap(owner, s.stockId, usdc, force, s.maxPremiumBps)
      const signature = await signAndSubmit({ txBase64: built.tx, mode, signTransactions, client })
      await api.saved({ owner, cluster: apiCluster, signature, usdc, stockId: s.stockId, termsHash: built.check.termsHash, from: params.from || undefined }).catch(() => {})
      return { signature, check: built.check }
    },
    onSuccess: () => void qc.invalidateQueries({ predicate: (q) => ['holdings', 'ledger', 'events'].includes(String(q.queryKey[0])) }),
  })

  if (buy.data) return <Saved check={buy.data.check} image={stock?.image} mode={mode} signature={buy.data.signature} usdc={usdc} />
  if (buy.isPending) return <WaitingForWallet />

  // Step 1: amount
  if (!checking || !ok) {
    return (
      <Screen back footer={<Btn disabled={!ok} label="Check price" onPress={() => setChecking(true)} />} title="Invest">
        {payment ? <Pill icon="cash" label={`You got paid ${money.local(Number(fromBaseUnits(payment, USDC_DECIMALS)))} · investing ${bps / 100}%`} /> : null}
        <H1 align="center" style={{ marginTop: 8 }}>
          How much do you want to invest?
        </H1>
        <T align="center" muted>
          Payday checks the real market price before you buy.
        </T>
        <AmountInput onChange={setUsdc} value={usdc} />
        {ok && money.currency !== 'usd' ? (
          <T align="center" muted>{`≈ ${money.local(Number(usdc))}`}</T>
        ) : null}
        <StockRow image={stock?.image} name={stock?.name} symbol={stock?.symbol} />
        <ResearchCard stockId={s.stockId} symbol={stock?.symbol} />
      </Screen>
    )
  }

  // Step 2: checking
  if (check.isLoading || (!check.data && !check.error)) {
    return (
      <Screen back title="Invest">
        <LoadingState mood="signing" note="Comparing the Jupiter price with CoinGecko's market price. This takes a few seconds." title="Checking the price…" />
      </Screen>
    )
  }
  if (check.error || !check.data) {
    return (
      <Screen back footer={<Btn icon="refresh" label="Try again" onPress={() => void check.refetch()} />} title="Invest">
        <Dayo mood="guard" />
        <H1 align="center">Couldn&apos;t check the price</H1>
        <T align="center" muted>
          {formatError(check.error)}
        </T>
      </Screen>
    )
  }

  // Step 3: verdict
  return <Verdict c={check.data} busy={buy.isPending} error={buy.error ? formatError(buy.error) : null} onBuy={(force) => buy.mutate(force)} onChange={() => setChecking(false)} usdc={usdc} />
}

function AmountInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const c = useColors()
  return (
    <View style={{ alignItems: 'center', backgroundColor: c.card, borderColor: c.border, borderRadius: 20, borderWidth: 1, flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingVertical: 14 }}>
      <T muted size={28} weight="bold">
        $
      </T>
      <TextInput
        accessibilityLabel="Amount in USDC"
        keyboardType="decimal-pad"
        onChangeText={(v) => onChange(v.replace(',', '.'))}
        placeholder="0"
        placeholderTextColor={c.faint}
        style={{ color: c.ink, flex: 1, fontFamily: F.heavy, fontSize: 34, padding: 0 }}
        value={value}
      />
      {value ? (
        <Pressable accessibilityLabel="Clear amount" hitSlop={10} onPress={() => onChange('')}>
          <Ionicons color={c.muted} name="close" size={22} />
        </Pressable>
      ) : null}
    </View>
  )
}

function StockRow({ image, name, symbol }: { image?: string; name?: string; symbol?: string }) {
  return (
    <Card style={{ alignItems: 'center', flexDirection: 'row', gap: 12 }}>
      {image ? <Image source={{ uri: image }} style={{ borderRadius: 18, height: 36, width: 36 }} /> : <IconBubble name="trending-up" size={36} />}
      <View style={{ flex: 1 }}>
        <T muted size={13}>
          Into
        </T>
        <T weight="bold">{name ? `${name} (${symbol})` : 'Loading stocks…'}</T>
      </View>
      <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push('/settings')}>
        <T color={useColors().greenText} weight="semibold">
          Change
        </T>
      </Pressable>
    </Card>
  )
}

const usd2 = (n: number | null) => (n == null ? '—' : `$${n.toFixed(2)}`)

function Verdict({ c, usdc, busy, error, onBuy, onChange }: { c: CheckResult; usdc: string; busy: boolean; error: string | null; onBuy: (force: boolean) => void; onChange: () => void }) {
  const col = useColors()
  const out = Number(fromBaseUnits(BigInt(c.stockOut), c.stockDecimals))
  const v = c.verdict
  const copy = {
    buy: { mark: 'ok' as const, title: 'Fair price', sub: `You pay ${pct(c.premiumVsSpot)} versus CoinGecko's market price.`, tone: 'mint' as const },
    wait: { mark: 'warn' as const, title: 'Price is high', sub: `This price is ${pct(c.premiumVsSpot)} above the market right now.`, tone: 'amber' as const },
    block: { mark: 'stop' as const, title: 'Stopped', sub: c.reasons[0] ?? 'This price is not safe to buy at.', tone: 'red' as const },
  }[v]

  return (
    <Screen
      back
      footer={
        <>
          {v === 'buy' ? <Btn busy={busy} label={`Buy $${usdc} of ${c.stock.symbol}`} onPress={() => onBuy(false)} /> : null}
          {v === 'buy' ? <Btn kind="outline" label="Change amount" onPress={onChange} /> : null}
          {v === 'wait' ? <Btn label="Wait for a better price" onPress={() => router.back()} /> : null}
          {v === 'wait' ? <Btn busy={busy} kind="outline" label="Buy anyway" onPress={() => onBuy(true)} /> : null}
          {v === 'block' ? <Btn icon="time" kind="outline" label="Try later" onPress={() => router.back()} /> : null}
          {error ? (
            <T align="center" color={col.red} size={13}>
              {error}
            </T>
          ) : null}
          <InfoNote>{`${c.attribution} · Not financial advice`}</InfoNote>
        </>
      }
      title="Invest"
    >
      <Dayo mood={moodForVerdict(v)} />
      <H1 align="center">{copy.title}</H1>
      <T align="center" muted>
        {copy.sub}
      </T>
      <Card tone={copy.tone}>
        <Compare left={["You'd pay / share", usd2(c.effectiveUsd)]} right={['Market price', usd2(c.spotUsd)]} tone={copy.tone} />
        <View style={{ alignItems: 'center' }}>
          <Pill icon={v === 'buy' ? 'checkmark-circle' : 'arrow-up'} label={`${pct(c.premiumVsSpot)} vs market`} tone={copy.tone} />
        </View>
      </Card>
      <Card>
        <Row label="You get" value={`${out.toFixed(6)} ${c.stock.symbol}`} />
        <Row label="US market" value={c.market.phase === 'open' ? 'Open' : `Closed (${c.market.reason})`} />
        <Row label="Route" value={c.route} />
        {c.reasons.slice(v === 'block' ? 1 : 0).map((r) => (
          <T key={r} muted size={13}>{`• ${r}`}</T>
        ))}
      </Card>
    </Screen>
  )
}

function WaitingForWallet() {
  return (
    <Screen center scroll={false} title="Invest">
      <Dayo mood="signing" />
      <H1 align="center">Waiting for your wallet…</H1>
      <T align="center" muted>
        Approve the purchase in your wallet app. Payday never sees your keys.
      </T>
    </Screen>
  )
}

function Saved({ check, signature, mode, usdc, image }: { check: CheckResult; signature: string; mode: Mode; usdc: string; image?: string }) {
  const c = useColors()
  const money = useMoney()
  const out = Number(fromBaseUnits(BigInt(check.stockOut), check.stockDecimals))
  return (
    <Screen
      footer={
        <>
          <Btn icon="open-outline" label="View on Solana Explorer" onPress={() => void Linking.openURL(explorerTx(signature, mode))} />
          <Btn kind="outline" label="Done" onPress={() => router.replace('/')} />
        </>
      }
    >
      <Dayo mood="invested" />
      <H1 align="center">Invested.</H1>
      <T align="center" muted>{`You bought ${check.stock.symbol} at a fair price.`}</T>
      <Card>
        <View style={{ alignItems: 'center', gap: 6 }}>
          {image ? <Image source={{ uri: image }} style={{ borderRadius: 24, height: 48, width: 48 }} /> : null}
          <T size={20} weight="heavy">
            {check.stock.symbol}
          </T>
          <T muted size={13}>
            {check.stock.name}
          </T>
        </View>
        <Row icon="cash-outline" label="Amount" value={money.currency === 'usd' ? `$${usdc}` : `$${usdc} (${money.local(Number(usdc))})`} />
        <Row icon="layers-outline" label="You got" value={`${out.toFixed(6)} ${check.stock.symbol}`} />
        <Row icon="pricetag-outline" label="Price per share" value={usd2(check.effectiveUsd)} />
        <Row icon="time-outline" label="Time" value={new Date().toLocaleString()} />
      </Card>
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(explorerTx(signature, mode))}>
        <Card style={{ alignItems: 'center', flexDirection: 'row', gap: 12 }} tone="mint">
          <Ionicons color={c.greenText} name="shield-checkmark" size={26} />
          <View style={{ flex: 1 }}>
            <T weight="bold">Proof on Solana</T>
            <T muted size={13}>
              {mode === 'judge' ? `Memo payday:v1:${check.termsHash.slice(0, 10)}… · ${signature.slice(0, 6)}…${signature.slice(-4)}` : `${signature.slice(0, 6)}…${signature.slice(-4)}`}
            </T>
          </View>
          <Ionicons color={c.muted} name="chevron-forward" size={20} />
        </Card>
      </Pressable>
    </Screen>
  )
}
