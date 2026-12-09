// Settings: your Payday rule (percent, stock, currency), network, theme, wallet.

import Ionicons from '@expo/vector-icons/Ionicons'
import type { SolanaClusterId } from '@wallet-ui/react-native-kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { Image, Linking, Pressable, View } from 'react-native'

import { CURRENCY_CHOICES, PERCENT_CHOICES } from '@/core/app-logic'
import { DEFAULT_PREMIUM_BPS, PREMIUM_CHOICES_BPS, premiumLimitBps } from '@/core/fair-price'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { useTheme } from '@/features/shell/data-access/use-theme'

import { formatError } from '@/features/wallet/util/format-error'

import { api } from '../api'
import { API_URL } from '../config'
import { dropSession } from '../session'
import { updateSettings, useSettings } from '../settings'
import { syncWidget } from '../widget/sync'
import { ResearchCard } from './research-card'
import { useJudgeConfig, useOwner, usePaydayMode, useStocks } from '../use-payday'
import { Btn, Card, Chip, H1, IconBubble, Screen, Segmented, T, TestModePill, useColors } from '../ui/kit'
import { AlertsCard } from './alerts-card'
import { InfoNote } from './states'

const FLAGS: Record<string, string> = { usd: '🇺🇸', ngn: '🇳🇬', kes: '🇰🇪', ghs: '🇬🇭', zar: '🇿🇦', inr: '🇮🇳', php: '🇵🇭', brl: '🇧🇷', eur: '🇪🇺', gbp: '🇬🇧' }

function Section({ icon, title, note, children }: { icon: ComponentProps<typeof Ionicons>['name']; title: string; note: string; children: ReactNode }) {
  return (
    <Card>
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 12 }}>
        <IconBubble name={icon} />
        <View style={{ flex: 1 }}>
          <T weight="bold">{title}</T>
          <T muted size={13}>
            {note}
          </T>
        </View>
      </View>
      {children}
    </Card>
  )
}

function Picker<T extends { key: string }>({ items, selected, render, onPick }: { items: T[]; selected?: T; render: (i: T) => ReactNode; onPick: (i: T) => void }) {
  const c = useColors()
  const [open, setOpen] = useState(false)
  return (
    <View style={{ borderColor: c.border, borderRadius: 14, borderWidth: 1, overflow: 'hidden' }}>
      <Pressable accessibilityRole="button" onPress={() => setOpen(!open)} style={{ alignItems: 'center', flexDirection: 'row', gap: 10, minHeight: 50, paddingHorizontal: 14 }}>
        <View style={{ flex: 1 }}>{selected ? render(selected) : <T muted>Loading…</T>}</View>
        <Ionicons color={c.muted} name={open ? 'chevron-up' : 'chevron-down'} size={20} />
      </Pressable>
      {open
        ? items
            .filter((i) => i.key !== selected?.key)
            .map((i) => (
              <Pressable
                accessibilityRole="button"
                key={i.key}
                onPress={() => {
                  onPick(i)
                  setOpen(false)
                }}
                style={{ borderColor: c.border, borderTopWidth: 1, justifyContent: 'center', minHeight: 50, paddingHorizontal: 14 }}
              >
                {render(i)}
              </Pressable>
            ))
        : null}
    </View>
  )
}

export function Settings() {
  const c = useColors()
  const s = useSettings()
  const owner = useOwner()
  const { disconnect } = useMobileWallet()
  const { mode } = usePaydayMode()
  const { setCluster } = useAppCluster()
  const { isDark } = useTheme()
  const stocks = useStocks()
  const judge = useJudgeConfig()

  // Test mode can only settle the stocks the devnet treasury has test tokens for.
  const choices = (stocks.data?.stocks ?? [])
    .filter((x) => mode === 'live' || judge.data?.testStocks[x.id])
    .slice(0, 25)
    .map((x) => ({ key: x.id, ...x }))
  const currencies = CURRENCY_CHOICES.map((k) => ({ key: k }))

  return (
    <Screen right={mode === 'judge' ? <TestModePill /> : undefined}>
      <View style={{ gap: 4 }}>
        <H1>Settings</H1>
        <T muted>Your Payday rule.</T>
      </View>

      <AlertsCard />

      <Section icon="pie-chart" note="How much of each payment to invest." title="Invest percentage">
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {PERCENT_CHOICES.map((bps) => (
            <View key={bps} style={{ flex: 1 }}>
              <Chip label={`${bps / 100}%`} on={s.percentBps === bps} onPress={() => updateSettings({ percentBps: bps })} />
            </View>
          ))}
        </View>
      </Section>

      <Section
        icon="flash"
        note={`When a client pays through your Payday link, ${s.percentBps / 100}% goes into the stock as the money arrives, if the price is fair. Otherwise it all lands as USDC.`}
        title="Invest on the way in">
        <Segmented
          onChange={(k) => updateSettings({ autoInvest: k === 'on' })}
          options={[
            { key: 'on', label: 'On' },
            { key: 'off', label: 'Off' },
          ]}
          value={s.autoInvest ? 'on' : 'off'}
        />
      </Section>

      <Section icon="layers" note="The stock your investments buy." title="Stock">
        <Picker
          items={choices}
          onPick={(x) => updateSettings({ stockId: x.key })}
          render={(x) => (
            <View style={{ alignItems: 'center', flexDirection: 'row', gap: 10 }}>
              <Image source={{ uri: x.image }} style={{ borderRadius: 14, height: 28, width: 28 }} />
              <T style={{ flex: 1 }} weight="semibold">{`${x.name}`}</T>
              <T muted size={13}>
                {x.symbol}
              </T>
            </View>
          )}
          selected={choices.find((x) => x.key === s.stockId)}
        />
        <ResearchCard stockId={s.stockId} symbol={choices.find((x) => x.key === s.stockId)?.symbol} />
      </Section>

      <Section icon="cash" note="Amounts show in this currency." title="Currency">
        <Picker
          items={currencies}
          onPick={(x) => updateSettings({ currency: x.key })}
          render={(x) => <T weight="semibold">{`${FLAGS[x.key] ?? ''}  ${x.key.toUpperCase()}`}</T>}
          selected={currencies.find((x) => x.key === s.currency)}
        />
      </Section>

      <Section icon="git-network" note={mode === 'judge' ? 'Test tokens on Solana devnet. No real money.' : 'Real USDC and real stocks on Solana mainnet.'} title="Network">
        <Segmented
          onChange={(k) => setCluster((k === 'judge' ? 'solana:devnet' : 'solana:mainnet') as SolanaClusterId)}
          options={[
            { key: 'judge', label: 'Test mode' },
            { key: 'live', label: 'Real money' },
          ]}
          value={mode}
        />
      </Section>

      <Section icon="shield-checkmark" note={`The most Payday will pay above CoinGecko's price. If a buy costs more, Payday waits. We advise ${DEFAULT_PREMIUM_BPS / 100}%; above that you accept a worse price than the market.`} title="Price guard">
        <Segmented
          onChange={(k) => updateSettings({ maxPremiumBps: Number(k) })}
          options={PREMIUM_CHOICES_BPS.map((b) => ({ key: String(b), label: `${b / 100}%` }))}
          value={String(premiumLimitBps(s.maxPremiumBps))}
        />
      </Section>

      <Section icon="volume-medium" note="Dayo's sounds when you get paid, when money is invested, and when the price guard steps in." title="Sounds">
        <Segmented
          onChange={(k) => updateSettings({ sounds: k === 'on' })}
          options={[
            { key: 'on', label: 'On' },
            { key: 'off', label: 'Off' },
          ]}
          value={s.sounds === false ? 'off' : 'on'}
        />
      </Section>

      <Section icon="color-palette" note="Light or dark." title="Theme">
        <Segmented
          onChange={(k) => updateSettings({ theme: k })}
          options={[
            { key: 'light', label: 'Light' },
            { key: 'dark', label: 'Dark' },
          ]}
          value={isDark ? 'dark' : 'light'}
        />
      </Section>

      {owner ? (
        <Section icon="wallet" note={`${owner.slice(0, 6)}…${owner.slice(-6)}`} title="Wallet">
          <Btn icon="log-out-outline" kind="outline" label="Disconnect" onPress={() => {
              updateSettings({ lastOwner: null })
              void syncWidget(null)
              void disconnect()
            }} small />
        </Section>
      ) : null}

      {owner ? <DeleteData owner={owner} onDone={() => void disconnect()} /> : null}

      <Section icon="information-circle" note="Payday never holds your money or your keys. xStocks are not available to US persons." title="About">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Chip label="Privacy" on={false} onPress={() => void Linking.openURL(`${API_URL}/privacy.html`)} />
          <Chip label="Terms" on={false} onPress={() => void Linking.openURL(`${API_URL}/terms.html`)} />
          <Chip label="Website" on={false} onPress={() => void Linking.openURL(API_URL)} />
        </View>
      </Section>

      <View style={{ alignItems: 'center', backgroundColor: c.mintSoft, borderRadius: 14, padding: 12 }}>
        <T size={13} weight="semibold">
          Not financial advice. Stocks can go down as well as up. Not available to US persons.
        </T>
      </View>
      <InfoNote>Stock list, prices and exchange rates by CoinGecko</InfoNote>
    </Screen>
  )
}

/** Delete everything the Payday server keeps about this wallet (the store policy requires it). Two taps, then done. */
function DeleteData({ owner, onDone }: { owner: string; onDone: () => void }) {
  const c = useColors()
  const [armed, setArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  async function remove() {
    if (!armed) return setArmed(true)
    setBusy(true)
    setNote(null)
    try {
      await api.forget(owner)
      dropSession()
      updateSettings({ lastOwner: null })
      await syncWidget(null)
      onDone()
    } catch (e) {
      setNote(formatError(e))
      setArmed(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section icon="trash-outline" note="Deletes your settings, notification token, payment history and payment pages from Payday's server, on both networks. Your wallet, your money and payments already on Solana are not touched." title="Delete my data">
      <Btn busy={busy} icon="trash-outline" kind="outline" label={armed ? 'Tap again to delete' : 'Delete my data'} onPress={() => void remove()} small />
      {armed && !busy ? <T muted size={13}>This can&apos;t be undone. You can connect again any time to start fresh.</T> : null}
      {note ? (
        <T color={c.red} size={13}>
          {note}
        </T>
      ) : null}
    </Section>
  )
}
