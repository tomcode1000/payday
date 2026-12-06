// Settings card for the save rule: how much, which stock, which currency.

import { Card } from 'heroui-native/card'
import { Chip } from 'heroui-native/chip'
import { Pressable, Text, View } from 'react-native'

import { CURRENCY_CHOICES, PERCENT_CHOICES } from '@/core/app-logic'

import { updateSettings, useSettings } from './settings'
import { useJudgeConfig, usePaydayMode, useStocks } from './use-payday'

function Choice({ active, label, onPress }: { active: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress}>
      <Chip color={active ? 'accent' : 'default'} variant={active ? 'primary' : 'soft'}>
        <Chip.Label>{label}</Chip.Label>
      </Chip>
    </Pressable>
  )
}

export function PaydayRuleCard() {
  const s = useSettings()
  const { mode } = usePaydayMode()
  const stocks = useStocks()
  const judge = useJudgeConfig()
  // Judge mode can only settle the stocks the devnet treasury has test mints for.
  const choices = (stocks.data?.stocks ?? []).filter((x) => mode === 'live' || judge.data?.testStocks[x.id]).slice(0, 12)

  return (
    <Card className="gap-4 p-5">
      <Card.Title className="text-xl font-bold">Your Payday rule</Card.Title>

      <View className="gap-2">
        <Text className="text-muted">Save from each payment</Text>
        <View className="flex-row flex-wrap gap-2">
          {PERCENT_CHOICES.map((bps) => (
            <Choice active={s.percentBps === bps} key={bps} label={`${bps / 100}%`} onPress={() => updateSettings({ percentBps: bps })} />
          ))}
        </View>
      </View>

      <View className="gap-2">
        <Text className="text-muted">Into</Text>
        <View className="flex-row flex-wrap gap-2">
          {choices.map((x) => (
            <Choice active={s.stockId === x.id} key={x.id} label={x.symbol} onPress={() => updateSettings({ stockId: x.id })} />
          ))}
          {stocks.isLoading ? <Text className="text-muted">Loading stocks…</Text> : null}
          {stocks.error ? <Text className="text-danger">Can't load stocks from the Payday server.</Text> : null}
        </View>
      </View>

      <View className="gap-2">
        <Text className="text-muted">Show amounts in</Text>
        <View className="flex-row flex-wrap gap-2">
          {CURRENCY_CHOICES.map((c) => (
            <Choice active={s.currency === c} key={c} label={c.toUpperCase()} onPress={() => updateSettings({ currency: c })} />
          ))}
        </View>
      </View>
      <Text className="text-xs text-muted">Stock list and exchange rates from CoinGecko.</Text>
    </Card>
  )
}
