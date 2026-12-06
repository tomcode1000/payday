// Home: what you hold (in your currency), quick actions, and recent payments.

import Ionicons from '@expo/vector-icons/Ionicons'
import { useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { Link, router } from 'expo-router'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Chip } from 'heroui-native/chip'
import { useToast } from 'heroui-native/toast'
import { useEffect, useRef, useState } from 'react'
import { Linking, Pressable, Text, View } from 'react-native'

import { fromBaseUnits, formatLocal, USDC_DECIMALS } from '@/core/money'
import { useTheme } from '@/features/shell/data-access/use-theme'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { ellipsify } from '@/features/wallet/util/ellipsify'
import { formatError } from '@/features/wallet/util/format-error'

import { api, type PaydayEvent } from './api'
import { explorerTx } from './config'
import { getPushToken } from './notifications'
import { useSettings } from './settings'
import { useEvents, useHoldings, useOwner, usePaydayMode, useRate } from './use-payday'

export function PaydayHome() {
  const { account, connect } = useMobileWallet()
  if (!account) return <Welcome connect={connect} />
  return <Connected />
}

function Welcome({ connect }: { connect: () => Promise<unknown> }) {
  return (
    <ShellUiPage centered>
      <View className="gap-3">
        <Text className="text-4xl font-bold text-foreground">Get paid. Keep some.</Text>
        <Text className="text-lg leading-relaxed text-muted">
          When USDC lands in your wallet, Payday asks if you want to save a slice into tokenized stocks. It checks the price
          against CoinGecko first, so you never overpay.
        </Text>
      </View>
      <WalletUiConnectButton connect={connect} size="lg">
        Connect wallet
      </WalletUiConnectButton>
      <Text className="text-center text-sm text-muted">Starts in Judge mode on devnet. No real money moves.</Text>
    </ShellUiPage>
  )
}

function useRegistration() {
  const owner = useOwner()
  const { apiCluster } = usePaydayMode()
  const s = useSettings()
  const [pushNote, setPushNote] = useState<string | null>(null)
  useEffect(() => {
    if (!owner) return
    let stale = false
    void (async () => {
      const { token, reason } = await getPushToken()
      try {
        await api.register({
          owner,
          cluster: apiCluster,
          pushToken: token,
          percentBps: s.percentBps,
          currency: s.currency,
          basket: [{ stockId: s.stockId, weightBps: 10_000 }],
        })
        if (!stale) setPushNote(token ? null : (reason ?? 'Push is off.'))
      } catch (e) {
        if (!stale) setPushNote(formatError(e))
      }
    })()
    return () => {
      stale = true
    }
  }, [owner, apiCluster, s.percentBps, s.currency, s.stockId])
  return pushNote
}

function Connected() {
  const owner = useOwner()!
  const { disconnect } = useMobileWallet()
  const { mode } = usePaydayMode()
  const settings = useSettings()
  const rate = useRate()
  const holdings = useHoldings()
  const events = useEvents()
  const pushNote = useRegistration()
  const { tintColor } = useTheme()
  const { toast } = useToast()
  const qc = useQueryClient()
  const [paying, setPaying] = useState(false)

  const perUsd = rate.data?.perUsd ?? 1
  const local = (usd: number) => formatLocal(usd, perUsd, settings.currency)
  const total = (holdings.data?.usdc ?? 0) + (holdings.data?.stocksUsd ?? 0)

  // Refresh balances when a new payment shows up in the event log.
  const lastSeen = useRef<number>(0)
  useEffect(() => {
    const newest = events.data?.events[0]?.atMs ?? 0
    if (lastSeen.current && newest > lastSeen.current) void qc.invalidateQueries({ queryKey: ['holdings'] })
    lastSeen.current = newest
  }, [events.data, qc])

  async function simulatePayment() {
    setPaying(true)
    try {
      const r = await api.judgePay(owner, '500')
      toast.show({
        label: 'A client paid you 500 test USDC',
        description: 'Watch for the Payday notification.',
        variant: 'success',
        actionLabel: 'View',
        onActionPress: () => void Linking.openURL(explorerTx(r.signature, 'judge')),
      })
      setTimeout(() => void qc.invalidateQueries(), 4000)
    } catch (e) {
      toast.show({ label: 'Payment failed', description: formatError(e), variant: 'danger' })
    } finally {
      setPaying(false)
    }
  }

  return (
    <ShellUiPage>
      <View className="flex-row items-center justify-between">
        <Chip color={mode === 'judge' ? 'warning' : 'success'} size="sm" variant="soft">
          <Chip.Label>{mode === 'judge' ? 'Judge mode · devnet' : 'Live · mainnet'}</Chip.Label>
        </Chip>
        <Pressable onPress={() => void disconnect()}>
          <Text className="text-sm text-muted">{ellipsify(owner, 4)} · Disconnect</Text>
        </Pressable>
      </View>

      <Card className="gap-1 p-5">
        <Card.Description>Your money</Card.Description>
        <Text className="text-4xl font-bold text-foreground">{holdings.isLoading ? '…' : local(total)}</Text>
        <Text className="text-muted">
          {`${local(holdings.data?.usdc ?? 0)} cash · ${local(holdings.data?.stocksUsd ?? 0)} in stocks`}
        </Text>
        {holdings.data?.stocks.length ? (
          <View className="mt-3 gap-2">
            {holdings.data.stocks.map((h) => (
              <View className="flex-row justify-between" key={h.mint}>
                <Text className="text-foreground">{`${h.symbol} · ${h.amount.toFixed(4)}`}</Text>
                <Text className="text-foreground">{local(h.valueUsd)}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {holdings.error ? <Text className="text-danger">{formatError(holdings.error)}</Text> : null}
      </Card>

      <View className="flex-row gap-3">
        <View className="flex-1">
          <Button onPress={() => router.push('/get-paid')}>Get paid</Button>
        </View>
        <View className="flex-1">
          <Button variant="outline" onPress={() => router.push('/save')}>
            Save now
          </Button>
        </View>
      </View>

      {mode === 'judge' ? (
        <Card className="gap-3 p-5">
          <View className="flex-row items-center gap-2">
            <Ionicons color={tintColor} name="flask-outline" size={20} />
            <Card.Title>Try it as a judge</Card.Title>
          </View>
          <Card.Description>
            Sends you 500 test USDC on devnet as if a client paid you. Payday spots it and asks if you want to save some.
          </Card.Description>
          <Button isDisabled={paying} variant="secondary" onPress={() => void simulatePayment()}>
            {paying ? 'Sending…' : 'Simulate a client payment'}
          </Button>
        </Card>
      ) : null}

      {pushNote ? <Text className="text-sm text-warning">{`Notifications: ${pushNote}`}</Text> : null}

      <View className="gap-2">
        <Text className="text-lg font-semibold text-foreground">Recent</Text>
        {(events.data?.events ?? []).slice(0, 8).map((e, i) => (
          <EventRow e={e} key={`${e.signature ?? ''}${i}`} mode={mode} local={local} bps={settings.percentBps} />
        ))}
        {events.data && events.data.events.length === 0 ? (
          <Text className="text-muted">No payments yet. Share your Get paid code, or simulate one above.</Text>
        ) : null}
      </View>

      <Link href="/settings" asChild>
        <Pressable>
          <Text className="text-center text-sm text-muted">
            {`Saving ${settings.percentBps / 100}% of each payment · change in Settings`}
          </Text>
        </Pressable>
      </Link>
    </ShellUiPage>
  )
}

function EventRow({ e, mode, local, bps }: { e: PaydayEvent; mode: 'judge' | 'live'; local: (usd: number) => string; bps: number }) {
  if (e.kind === 'push') return null
  const usd = e.amount ? Number(fromBaseUnits(BigInt(e.amount), USDC_DECIMALS)) : 0
  const when = new Date(e.atMs).toLocaleString()
  return (
    <Card className="flex-row items-center justify-between gap-3 p-4">
      <Pressable className="flex-1" onPress={() => e.signature && void Linking.openURL(explorerTx(e.signature, mode))}>
        <Text className="font-semibold text-foreground">{e.kind === 'payment' ? `Paid ${local(usd)}` : `Saved ${local(usd)}`}</Text>
        <Text className="text-sm text-muted">{when}</Text>
      </Pressable>
      {e.kind === 'payment' && e.amount ? (
        <Button size="sm" variant="outline" onPress={() => router.push({ pathname: '/save', params: { payment: e.amount!, bps: String(bps) } })}>
          Save
        </Button>
      ) : (
        <Ionicons color="#0B6E4F" name="checkmark-circle" size={22} />
      )}
    </Card>
  )
}
