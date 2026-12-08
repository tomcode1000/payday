// Welcome / connect. The hero is the product itself: the payday notification.

import Ionicons from '@expo/vector-icons/Ionicons'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useState } from 'react'
import { View } from 'react-native'

import { formatError } from '@/features/wallet/util/format-error'

import { useSession } from '../session'
import { Dayo, type DayoMood } from '../ui/dayo'
import { Btn, F, H1, Logo, Screen, T, useColors, Wordmark } from '../ui/kit'

// Dayo shows off his reactions on the first screen: calm, a payment arrives, it gets invested.
const SHOWCASE: DayoMood[] = ['calm', 'paid', 'invested']

const LINK_ALERT = { title: 'You got paid $500.', body: '$50 went into the S&P 500 on the way in, at a fair price.', buttons: ['Nothing to do'] }
const TAP_ALERT = { title: 'You got paid $500.', body: 'Invest 10% ($50) in the S&P 500? Payday checks the price first.', buttons: ['Invest 10%', 'Invest 20%'] }

export function NotificationPreview({ alert = LINK_ALERT }: { alert?: { title: string; body: string; buttons: string[] } }) {
  const c = useColors()
  return (
    <View style={{ backgroundColor: c.card, borderColor: c.border, borderRadius: 20, borderWidth: 1, gap: 10, padding: 16, shadowColor: '#0E7A4F', shadowOpacity: 0.12, shadowRadius: 18, elevation: 4 }}>
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 8 }}>
        <Logo size={18} />
        <T muted size={12}>
          Payday · now
        </T>
      </View>
      <View>
        <T weight="bold">{alert.title}</T>
        <T muted size={14}>
          {alert.body}
        </T>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {alert.buttons.map((l) => (
          <View key={l} style={{ alignItems: 'center', backgroundColor: c.mintSoft, borderRadius: 999, flex: 1, paddingVertical: 8 }}>
            <T size={13} weight="semibold">
              {l}
            </T>
          </View>
        ))}
      </View>
    </View>
  )
}

const FEATURES = [
  { icon: 'flash' as const, label: 'Invested on\nthe way in' },
  { icon: 'shield-checkmark' as const, label: 'Fair price\ncheck' },
  { icon: 'key' as const, label: 'Your keys,\nyour money' },
]

export function Welcome() {
  const c = useColors()
  const { connect } = useMobileWallet()
  const session = useSession(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onConnect() {
    setBusy(true)
    setError(null)
    try {
      const account = await connect()
      // One free signature proves this is your wallet, so only you can change your settings.
      await session.signIn(String(account.address))
    } catch (e) {
      const msg = formatError(e)
      setError(/cancel/i.test(msg) ? 'You closed the wallet before approving. Try again when ready.' : msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen
      bare
      center
      footer={
        <>
          <Btn busy={busy} icon="wallet" label="Connect wallet" onPress={() => void onConnect()} />
          {error ? (
            <T align="center" color={c.red} size={13}>
              {error}
            </T>
          ) : null}
          <T align="center" muted size={13}>
            Opens Phantom, Solflare or your Seeker wallet. Starts in test mode, no real money.
          </T>
        </>
      }
    >
      <View style={{ alignItems: 'center' }}>
        <Wordmark size={30} />
      </View>
      <Dayo cycle={SHOWCASE} haptics={false} size={150} />
      <View style={{ gap: 12 }}>
        <H1 align="center" style={{ fontSize: 34, lineHeight: 40 }}>
          {'Get paid.\nAlready invested.'}
        </H1>
        <T align="center" muted size={16}>
          Every payment you receive invests a slice in US stocks, only if CoinGecko says the price is fair.
        </T>
      </View>
      <View style={{ gap: 8 }}>
        <T align="center" size={14} weight="semibold">
          When a client pays through your link:
        </T>
        <NotificationPreview />
      </View>
      <View style={{ gap: 8 }}>
        <T align="center" size={14} weight="semibold">
          Paid without your link? Invest in 2 taps from your notification:
        </T>
        <NotificationPreview alert={TAP_ALERT} />
        <T align="center" muted size={13}>
          Tap Invest, then approve in your wallet.
        </T>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {FEATURES.map((f) => (
          <View key={f.icon} style={{ alignItems: 'center', backgroundColor: c.mintSoft, borderRadius: 16, flex: 1, gap: 6, paddingVertical: 14 }}>
            <Ionicons color={c.greenText} name={f.icon} size={22} />
            <T align="center" size={13} style={{ fontFamily: F.semibold }}>
              {f.label}
            </T>
          </View>
        ))}
      </View>
    </Screen>
  )
}
