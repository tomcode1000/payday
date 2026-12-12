// Home: your money, the latest payment, and the four doors (Invest, Get paid, Ledger, Settings).

import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { router, type Href } from 'expo-router'
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { Pressable, View } from 'react-native'

import { fromBaseUnits, USDC_DECIMALS } from '@/core/money'
import { formatError } from '@/features/wallet/util/format-error'

import { api } from '../api'
import { getPushToken, showPaymentAlert, useAlerts } from '../notifications'
import { useSettings } from '../settings'
import { useEvents, useHoldings, useLedger, useMoney, useOwner, usePaydayMode, useRate, useSeekerId, useStocks } from '../use-payday'
import { syncWidget } from '../widget/sync'
import { snapshotFrom } from '@/core/widget'
import { SeekerTag } from '../ui/seeker-tag'
import { Btn, Card, IconBubble, Screen, T, TestModePill, useColors } from '../ui/kit'
import { Dayo, moodForEvent, type DayoMood } from '../ui/dayo'
import { restoreSession, useSession } from '../session'
import { AlertsCard } from './alerts-card'
import { OfflineState } from './states'
import { Welcome } from './welcome'

export function Home() {
  const owner = useOwner()
  useEffect(() => {
    restoreSession(owner)
  }, [owner])
  return owner ? <Connected /> : <Welcome />
}

/** Shown until this wallet has signed in on this phone (one free signature, not a transaction). */
function SignInCard({ owner }: { owner: string }) {
  const session = useSession(owner)
  if (session.signedIn) return null
  return (
    <Card tone="amber">
      <T weight="bold">Confirm it&apos;s your wallet</T>
      <T muted size={13}>
        One free signature, not a transaction. It makes sure only you can change your settings and payment pages.
      </T>
      <Btn busy={session.busy} icon="key" label="Sign in with wallet" onPress={() => void session.signIn()} />
      {session.error ? (
        <T size={13}>{session.error}</T>
      ) : null}
    </Card>
  )
}

function useRegistration() {
  const owner = useOwner()
  const { apiCluster } = usePaydayMode()
  const s = useSettings()
  const [note, setNote] = useState<string | null>(null)
  const { signedIn } = useSession(owner)
  useEffect(() => {
    if (!owner || !signedIn) return
    let stale = false
    void (async () => {
      const { token, reason } = await getPushToken()
      try {
        await api.register({ owner, cluster: apiCluster, pushToken: token, percentBps: s.percentBps, currency: s.currency, basket: [{ stockId: s.stockId, weightBps: 10_000 }], autoInvest: s.autoInvest, maxPremiumBps: s.maxPremiumBps })
        if (!stale) setNote(token ? null : (reason ?? 'Notifications are off.'))
      } catch (e) {
        if (!stale) setNote(formatError(e))
      }
    })()
    return () => {
      stale = true
    }
  }, [owner, signedIn, apiCluster, s.percentBps, s.currency, s.stockId, s.autoInvest, s.maxPremiumBps])
  return note
}

function ago(ms: number) {
  const m = Math.round((Date.now() - ms) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`
}

function Tile({ icon, title, note, href }: { icon: ComponentProps<typeof Ionicons>['name']; title: string; note: string; href: Href }) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(href)}
      style={({ pressed }) => ({ backgroundColor: c.card, borderColor: c.border, borderRadius: 20, borderWidth: 1, flex: 1, gap: 8, minHeight: 116, opacity: pressed ? 0.8 : 1, padding: 16 })}
    >
      <IconBubble name={icon} />
      <T weight="bold">{title}</T>
      <T muted numberOfLines={2} size={13}>
        {note}
      </T>
    </Pressable>
  )
}

function Connected() {
  const c = useColors()
  const owner = useOwner()!
  const { mode, apiCluster } = usePaydayMode()
  const s = useSettings()
  const money = useMoney()
  const holdings = useHoldings()
  const events = useEvents()
  const ledger = useLedger()
  const stocks = useStocks()
  const pushNote = useRegistration()
  const qc = useQueryClient()
  const health = useQuery({ queryKey: ['health'], queryFn: api.health, retry: 1 })
  const [paying, setPaying] = useState(false)
  const [payNote, setPayNote] = useState<string | null>(null)
  const alerts = useAlerts()
  const rate = useRate()

  // Keep the home-screen widget in step with the ledger.
  useEffect(() => {
    if (!ledger.data) return
    const base = { owner, cluster: apiCluster, stockId: s.stockId, bps: s.percentBps, currency: s.currency, perUsd: rate.data?.perUsd ?? 1 }
    void syncWidget(snapshotFrom(base, ledger.data, Date.now()))
  }, [ledger.data, owner, apiCluster, s.stockId, s.percentBps, s.currency, rate.data?.perUsd])

  // New payment in the log → refresh balances and the ledger.
  // Without a push token (no Firebase yet) the phone shows the payday alert itself.
  const newestEvent = events.data?.events[0]
  const newest = newestEvent?.atMs ?? 0
  const seen = useRef(0)
  const seeker = useSeekerId()
  // Dayo reacts to the newest event (jumps for a payment, proud for an investment), then calms down.
  const [mood, setMood] = useState<DayoMood>('calm')
  const symbol = stocks.data?.stocks.find((x) => x.id === s.stockId)?.symbol ?? 'SPYx'
  useEffect(() => {
    if (seen.current && newest > seen.current) {
      void qc.invalidateQueries({ predicate: (q) => ['holdings', 'ledger'].includes(String(q.queryKey[0])) })
      setMood(moodForEvent(newestEvent?.kind))
      if (pushNote && newestEvent?.kind === 'payment' && newestEvent.amount) {
        void showPaymentAlert({ amount: newestEvent.amount, signature: newestEvent.signature, bps: s.percentBps, symbol }).catch(() => {})
      }
    }
    seen.current = newest
  }, [newest, newestEvent, pushNote, qc, s.percentBps, symbol])
  useEffect(() => {
    if (mood === 'calm') return
    const t = setTimeout(() => setMood('calm'), 4000)
    return () => clearTimeout(t)
  }, [mood])

  if (health.isError) {
    return (
      <Screen>
        <OfflineState detail={formatError(health.error)} onRetry={() => void health.refetch()} />
      </Screen>
    )
  }

  const total = (holdings.data?.usdc ?? 0) + (holdings.data?.stocksUsd ?? 0) + (holdings.data?.solUsd ?? 0)
  const lastPayment = events.data?.events.find((e) => e.kind === 'payment' && e.amount)
  const lastUnsaved = lastPayment && ledger.data?.items.find((i) => i.signature === lastPayment.signature)?.status !== 'saved' ? lastPayment : undefined
  const stock = stocks.data?.stocks.find((x) => x.id === s.stockId)
  const skipped = ledger.data?.totals.skippedUsd ?? 0

  async function simulate() {
    setPaying(true)
    setPayNote(null)
    try {
      await api.judgePay(owner, '500')
      setPayNote('Sent. Your notification arrives in a few seconds.')
      setTimeout(() => void qc.invalidateQueries(), 4000)
    } catch (e) {
      setPayNote(formatError(e))
    } finally {
      setPaying(false)
    }
  }

  return (
    <Screen right={mode === 'judge' ? <TestModePill /> : undefined}>
      <SeekerTag id={seeker.data} owner={owner} />
      <SignInCard owner={owner} />
      <View style={{ gap: 2 }}>
        <T muted>Your money</T>
        <T size={38} style={{ letterSpacing: -1, lineHeight: 46 }} weight="heavy">
          {holdings.isLoading ? '…' : money.local(total)}
        </T>
        <T muted size={14}>
          {`${money.local(holdings.data?.usdc ?? 0)} cash · ${money.local(holdings.data?.stocksUsd ?? 0)} in stocks${holdings.data?.sol ? ` · ${money.local(holdings.data.solUsd)} in SOL` : ''}`}
        </T>
        <T muted size={12}>Prices by CoinGecko</T>
      </View>

      <Pressable
        accessibilityRole="button"
        onPress={() =>
          lastUnsaved ? router.push({ pathname: '/invest', params: { payment: lastUnsaved.amount!, bps: String(s.percentBps), from: lastUnsaved.signature ?? '' } }) : router.push('/get-paid')
        }
        style={{ alignItems: 'center', backgroundColor: c.primary, borderRadius: 22, flexDirection: 'row', gap: 14, padding: 18 }}
      >
        <View style={{ alignItems: 'center', backgroundColor: '#F6FAF7', borderRadius: 20, height: 72, justifyContent: 'center', overflow: 'hidden', width: 72 }}>
          <Dayo mood={mood === 'calm' && lastUnsaved ? 'paid' : mood} size={68} tappable={false} />
        </View>
        <View style={{ flex: 1 }}>
          {lastUnsaved ? (
            <>
              <T color={c.onPrimary} size={13}>{`You got paid · ${ago(lastUnsaved.atMs)}`}</T>
              <T color={c.onPrimary} size={22} weight="heavy">
                {money.local(Number(fromBaseUnits(BigInt(lastUnsaved.amount!), USDC_DECIMALS)))}
              </T>
              <T color={c.onPrimary} size={13}>{`Invest ${s.percentBps / 100}% in ${stock?.symbol ?? 'stocks'}`}</T>
            </>
          ) : (
            <>
              <T color={c.onPrimary} size={18} weight="bold">
                Ready for payday
              </T>
              <T color={c.onPrimary} size={13}>
                Share your code. We&apos;ll ask when the money lands.
              </T>
            </>
          )}
        </View>
        <Ionicons color={c.onPrimary} name="chevron-forward" size={22} />
      </Pressable>

      {/* Only when alerts need turning on; the test alert lives in Settings. */}
      {alerts.status === 'off' || alerts.status === 'blocked' ? <AlertsCard /> : null}

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Tile href="/invest" icon="wallet" note="Price checked first" title="Invest" />
        <Tile href="/get-paid" icon="qr-code" note="Show your QR code" title="Get paid" />
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Tile href="/ledger" icon="document-text" note={skipped > 0 ? `${money.local(skipped)} skipped` : 'Invested and skipped'} title="Ledger" />
        <Tile href="/settings" icon="settings" note={`Investing ${s.percentBps / 100}% · ${stock?.symbol ?? '…'}`} title="Settings" />
      </View>

      {mode === 'judge' ? (
        <Card tone="mint">
          <View style={{ alignItems: 'center', flexDirection: 'row', gap: 10 }}>
            <Ionicons color={c.greenText} name="flask" size={20} />
            <T weight="bold">Try a test payment (no link)</T>
          </View>
          <T muted size={14}>
            Get 500 test USDC on devnet, as if a client paid you without your link. Then invest from the notification in 2 taps.
          </T>
          <Btn busy={paying} icon="send" kind="primary" label="Simulate a client payment" onPress={() => void simulate()} small />
          {payNote ? <T size={13}>{payNote}</T> : null}
        </Card>
      ) : null}

      {holdings.error ? (
        <T align="center" color={c.red} size={13}>
          {formatError(holdings.error)}
        </T>
      ) : null}
    </Screen>
  )
}
