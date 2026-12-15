// Welcome / connect. The hero is the product itself: the payday notification.

import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { type ComponentRef, useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'

import { formatError } from '@/features/wallet/util/format-error'

import { useSession } from '../session'
import { Dayo, type DayoMood } from '../ui/dayo'
import { Btn, H1, Logo, Screen, T, useColors, Wordmark } from '../ui/kit'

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

// Both ways to invest, as two cards you swipe between, so the screen fits a phone. It slides to the next
// card by itself until the user swipes or taps a dot.
const WAYS = [
  { title: 'When a client pays through your link', alert: LINK_ALERT, note: "Nothing to do: it's already invested." },
  { title: 'Paid any other way? Invest in 2 taps', alert: TAP_ALERT, note: 'Tap Invest, then Buy, and approve in your wallet.' },
]

function WaysCarousel() {
  const c = useColors()
  const ref = useRef<ComponentRef<typeof ScrollView>>(null)
  const [width, setWidth] = useState(0)
  const [page, setPage] = useState(0)
  const [touched, setTouched] = useState(false)

  function go(i: number) {
    setPage(i)
    ref.current?.scrollTo({ x: i * width, animated: true })
  }

  useEffect(() => {
    if (touched || !width) return
    const id = setTimeout(() => go((page + 1) % WAYS.length), 4500)
    return () => clearTimeout(id)
  })

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ gap: 10 }}>
      <ScrollView
        horizontal
        onMomentumScrollEnd={(e) => width && setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
        onScrollBeginDrag={() => setTouched(true)}
        pagingEnabled
        ref={ref}
        showsHorizontalScrollIndicator={false}
      >
        {WAYS.map((w) => (
          <View key={w.title} style={{ gap: 8, paddingVertical: 4, width }}>
            <T align="center" size={14} weight="semibold">
              {w.title}
            </T>
            <View style={{ paddingHorizontal: 4 }}>
              <NotificationPreview alert={w.alert} />
            </View>
            <T align="center" muted size={13}>
              {w.note}
            </T>
          </View>
        ))}
      </ScrollView>
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 8, justifyContent: 'center' }}>
        {WAYS.map((w, i) => (
          <Pressable
            accessibilityLabel={w.title}
            accessibilityRole="button"
            hitSlop={10}
            key={w.title}
            onPress={() => {
              setTouched(true)
              go(i)
            }}
          >
            <View style={{ backgroundColor: i === page ? c.primary : c.border, borderRadius: 999, height: 8, width: i === page ? 22 : 8 }} />
          </Pressable>
        ))}
      </View>
    </View>
  )
}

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
            Opens Phantom, Solflare, your Seeker wallet or Solana Mobile&apos;s Fake Wallet. Want to try it first? Turn on test mode in Settings.
          </T>
        </>
      }
    >
      <View style={{ alignItems: 'center' }}>
        <Wordmark size={30} />
      </View>
      <Dayo cycle={SHOWCASE} haptics={false} size={120} />
      <View style={{ gap: 10 }}>
        <H1 align="center" style={{ fontSize: 32, lineHeight: 38 }}>
          {'Get paid.\nAlready invested.'}
        </H1>
        <T align="center" muted size={15}>
          Every payment you receive invests a slice in US stocks, only if CoinGecko says the price is fair.
        </T>
      </View>
      <WaysCarousel />
    </Screen>
  )
}
