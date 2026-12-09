// Ledger: what you invested (and what it's worth now), and what you skipped
// (and what it would be worth). Prices come from CoinGecko.

import Ionicons from '@expo/vector-icons/Ionicons'
import { useState } from 'react'
import { Image, View } from 'react-native'
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg'

import { pct } from '@/core/app-logic'

import type { LedgerItem } from '../api'
import { useSettings } from '../settings'
import { useHistory, useHoldings, useLedger, useMoney, useOwner, usePaydayMode, useStocks } from '../use-payday'
import { Card, Chip, H1, IconBubble, Pill, Screen, Segmented, T, TestModePill, useColors } from '../ui/kit'
import { EmptyPayments, InfoNote, LoadingState } from './states'
import { Welcome } from './welcome'

export function Ledger() {
  const owner = useOwner()
  const { mode } = usePaydayMode()
  const [tab, setTab] = useState<'saved' | 'skipped'>('saved')
  if (!owner) return <Welcome />
  return (
    <Screen right={mode === 'judge' ? <TestModePill /> : undefined}>
      <View style={{ gap: 4 }}>
        <H1>Ledger</H1>
        <T muted>What you invested, and what you skipped.</T>
      </View>
      <Segmented
        onChange={setTab}
        options={[
          { key: 'saved', label: 'Invested' },
          { key: 'skipped', label: 'Skipped' },
        ]}
        value={tab}
      />
      {tab === 'saved' ? <SavedTab /> : <SkippedTab />}
    </Screen>
  )
}

function SavedTab() {
  const c = useColors()
  const money = useMoney()
  const ledger = useLedger()
  const holdings = useHoldings()
  const stocks = useStocks()
  const invested = ledger.data?.totals.savedUsd ?? 0
  const worth = holdings.data?.stocksUsd ?? 0
  const gain = invested > 0 ? worth / invested - 1 : null
  const imageOf = (id: string) => stocks.data?.stocks.find((s) => s.id === id)?.image

  return (
    <>
      <Card tone="mint">
        <View style={{ alignItems: 'center', flexDirection: 'row', gap: 14 }}>
          <IconBubble name="layers" size={52} />
          <View style={{ flex: 1 }}>
            <T muted size={13}>
              Total invested
            </T>
            <T size={28} weight="heavy">
              {money.local(invested)}
            </T>
            {/* Never show "worth $0" just because the wallet could not be read. */}
            {gain != null && holdings.error ? (
              <T muted size={13}>
                Couldn&apos;t read your wallet just now. Retrying…
              </T>
            ) : gain != null && !holdings.data ? (
              <T muted size={13}>
                Checking what it&apos;s worth…
              </T>
            ) : gain != null ? (
              <T color={gain >= 0 ? c.greenText : c.red} size={14} weight="semibold">{`Worth ${money.local(worth)} now · ${pct(gain, 1)}`}</T>
            ) : (
              <T muted size={13}>
                Your first investment shows up here.
              </T>
            )}
          </View>
        </View>
      </Card>

      <PriceChart />

      <View style={{ gap: 10 }}>
        <T size={18} weight="bold">
          Your stocks
        </T>
        {(holdings.data?.stocks ?? []).map((h) => (
          <Card key={h.mint} style={{ alignItems: 'center', flexDirection: 'row', gap: 12, paddingVertical: 14 }}>
            {imageOf(h.id) ? <Image source={{ uri: imageOf(h.id) }} style={{ borderRadius: 18, height: 36, width: 36 }} /> : <IconBubble name="trending-up" size={36} />}
            <View style={{ flex: 1 }}>
              <T weight="bold">{h.symbol}</T>
              <T muted size={13}>
                {h.amount.toFixed(6)}
              </T>
            </View>
            <T weight="bold">{money.local(h.valueUsd)}</T>
          </Card>
        ))}
        {holdings.data && holdings.data.stocks.length === 0 ? <T muted>No stocks yet.</T> : null}
        {holdings.error && !holdings.data ? <T muted>Couldn&apos;t read your wallet just now. Retrying…</T> : null}
      </View>
    </>
  )
}

const RANGES = [
  { days: 7, label: '1W' },
  { days: 30, label: '1M' },
  { days: 90, label: '3M' },
]

function PriceChart() {
  const c = useColors()
  const { stockId } = useSettings()
  const money = useMoney()
  const stock = useStocks().data?.stocks.find((s) => s.id === stockId)
  const [days, setDays] = useState(30)
  const h = useHistory(stockId, days)
  const pts = h.data?.prices ?? []
  const W = 320
  const H = 140
  let path = ''
  let area = ''
  let last: [number, number] | null = null
  let change: number | null = null
  if (pts.length > 1) {
    const ys = pts.map((p) => p[1])
    const min = Math.min(...ys)
    const max = Math.max(...ys)
    const xy = pts.map((p, i) => [(i / (pts.length - 1)) * W, H - 8 - ((p[1] - min) / (max - min || 1)) * (H - 24)] as [number, number])
    path = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
    area = `${path} L${W} ${H} L0 ${H} Z`
    last = xy[xy.length - 1]
    change = ys[ys.length - 1] / ys[0] - 1
  }
  const up = (change ?? 0) >= 0
  const line = up ? c.greenText : c.red

  return (
    <Card>
      <View style={{ alignItems: 'flex-start', flexDirection: 'row', justifyContent: 'space-between' }}>
        <View>
          <T muted size={13}>{`${stock?.symbol ?? '…'} price`}</T>
          <T size={22} weight="heavy">
            {stock ? money.local(stock.priceUsd) : '…'}
          </T>
        </View>
        {change != null ? <Pill icon={up ? 'trending-up' : 'trending-down'} label={pct(change, 1)} tone={up ? 'mint' : 'red'} /> : null}
      </View>
      <View style={{ height: H }}>
        {path ? (
          <Svg height={H} preserveAspectRatio="none" viewBox={`0 0 ${W} ${H}`} width="100%">
            <Defs>
              <LinearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
                <Stop offset="0" stopColor={line} stopOpacity={0.22} />
                <Stop offset="1" stopColor={line} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Path d={area} fill="url(#fill)" />
            <Path d={path} fill="none" stroke={line} strokeLinejoin="round" strokeWidth={2.5} />
            {last ? <Circle cx={last[0]} cy={last[1]} fill={c.card} r={5} stroke={line} strokeWidth={2.5} /> : null}
          </Svg>
        ) : (
          <T muted>{h.isLoading ? 'Loading prices…' : 'No price history.'}</T>
        )}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {RANGES.map((r) => (
          <Chip key={r.days} label={r.label} on={days === r.days} onPress={() => setDays(r.days)} />
        ))}
      </View>
      <InfoNote>Price data by CoinGecko</InfoNote>
    </Card>
  )
}

function SkippedTab() {
  const c = useColors()
  const money = useMoney()
  const s = useSettings()
  const ledger = useLedger()
  const stock = useStocks().data?.stocks.find((x) => x.id === s.stockId)

  if (ledger.isLoading) return <LoadingState note="Pricing what you skipped with CoinGecko." title="Getting your ledger…" />
  if (ledger.error) return <T color={c.red}>Couldn&apos;t load the ledger. Pull down to retry.</T>
  const items = ledger.data?.items ?? []
  if (items.length === 0) return <EmptyPayments />

  const t = ledger.data!.totals
  const missed = t.missedUsd
  const pricedSkipped = t.skippedUsd > 0 && t.wouldBeUsd > 0
  return (
    <>
      <Card tone={missed >= 0 ? 'mint' : 'amber'}>
        <View style={{ alignItems: 'center', flexDirection: 'row', gap: 14 }}>
          <IconBubble name="ban" size={52} tone={missed >= 0 ? 'mint' : 'amber'} />
          <View style={{ flex: 1 }}>
            <T muted size={13}>
              Total skipped
            </T>
            <T size={28} weight="heavy">
              {money.local(t.skippedUsd)}
            </T>
            {pricedSkipped ? <T size={14} weight="semibold">{`Would be ${money.local(t.wouldBeUsd)} today`}</T> : null}
          </View>
        </View>
        {pricedSkipped ? (
          <T color={missed >= 0 ? c.greenText : c.amber} size={14} weight="semibold">
            {missed >= 0 ? `Investing would have earned you ${money.local(missed)} more.` : `Good call: skipping kept ${money.local(-missed)} you'd have lost.`}
          </T>
        ) : null}
      </Card>

      <View style={{ gap: 10 }}>
        <T size={18} weight="bold">
          History
        </T>
        {items.map((i) => (
          <HistoryRow i={i} key={i.signature} />
        ))}
      </View>
      <InfoNote>{`If you had invested ${s.percentBps / 100}% of each payment in ${stock?.symbol ?? 'the stock'}. Prices: CoinGecko.`}</InfoNote>
    </>
  )
}

function HistoryRow({ i }: { i: LedgerItem }) {
  const c = useColors()
  const money = useMoney()
  const saved = i.status === 'saved'
  const up = (i.change ?? 0) >= 0
  return (
    <Card style={{ alignItems: 'center', flexDirection: 'row', gap: 12, paddingVertical: 14 }}>
      <IconBubble name={saved ? 'checkmark' : 'close'} size={38} tone={saved ? 'mint' : 'red'} />
      <View style={{ flex: 1 }}>
        <T weight="bold">{saved ? 'Invested' : 'Skipped'}</T>
        <T muted size={12}>
          {new Date(i.atMs).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
        </T>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <T weight="bold">{money.local(i.usd)}</T>
        {!saved && i.wouldBeUsd != null ? (
          <T color={up ? c.greenText : c.amber} size={12} weight="semibold">{`now ${money.local(i.wouldBeUsd)} · ${pct(i.change, 1)}`}</T>
        ) : saved ? (
          <Ionicons color={c.greenText} name="shield-checkmark" size={14} />
        ) : null}
      </View>
    </Card>
  )
}
