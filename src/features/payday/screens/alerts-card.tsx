// "Payday alerts": the notification is the product, so its state is always visible.

import Ionicons from '@expo/vector-icons/Ionicons'
import { useState } from 'react'
import { View } from 'react-native'

import { formatError } from '@/features/wallet/util/format-error'

import { showPaymentAlert, useAlerts } from '../notifications'
import { useSettings } from '../settings'
import { useStocks } from '../use-payday'
import { Btn, Card, T, useColors } from '../ui/kit'

const COPY = {
  on: { title: 'Payday alerts are on', note: "The moment USDC lands, we'll ask if you want to invest some." },
  off: { title: 'Turn on Payday alerts', note: 'Payday asks on payday with a notification. Without it, you only see payments when you open the app.' },
  blocked: { title: 'Payday alerts are blocked', note: 'Notifications are turned off for Payday in your phone settings.' },
  unsupported: { title: 'Payday alerts', note: 'Alerts appear on your phone. This browser preview cannot show them.' },
}

export function AlertsCard() {
  const c = useColors()
  const { status, turnOn } = useAlerts()
  const { percentBps, stockId } = useSettings()
  const symbol = useStocks().data?.stocks.find((s) => s.id === stockId)?.symbol ?? 'SPYx'
  const [note, setNote] = useState<string | null>(null)
  const copy = COPY[status]
  const on = status === 'on'

  async function test() {
    setNote(null)
    try {
      await showPaymentAlert({ amount: '500000000', bps: percentBps, symbol, test: true })
      setNote('Sent. Pull down your notifications and try the Invest buttons.')
    } catch (e) {
      setNote(formatError(e))
    }
  }

  return (
    <Card tone={on ? undefined : 'mint'}>
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 12 }}>
        <View style={{ alignItems: 'center', backgroundColor: on ? c.primary : c.card, borderRadius: 20, height: 40, justifyContent: 'center', width: 40 }}>
          <Ionicons color={on ? c.onPrimary : c.greenText} name={on ? 'notifications' : 'notifications-off-outline'} size={20} />
        </View>
        <View style={{ flex: 1 }}>
          <T weight="bold">{copy.title}</T>
          <T muted size={13}>
            {copy.note}
          </T>
        </View>
      </View>
      {status === 'off' || status === 'blocked' ? (
        <Btn icon="notifications" label={status === 'blocked' ? 'Open phone settings' : 'Turn on alerts'} onPress={() => void turnOn()} small />
      ) : null}
      {on ? <Btn icon="paper-plane-outline" kind="soft" label="Send a test alert" onPress={() => void test()} small /> : null}
      {note ? <T size={13}>{note}</T> : null}
    </Card>
  )
}
