// Shared full-screen states from the frames: loading, empty, can't reach Payday.

import Ionicons from '@expo/vector-icons/Ionicons'
import { router } from 'expo-router'
import { ActivityIndicator, View } from 'react-native'

import { Dayo, type DayoMood } from '../ui/dayo'
import { Btn, Card, H1, IconBubble, StatusMark, T, useColors } from '../ui/kit'

export function LoadingState({ title, note, mood }: { title: string; note: string; mood?: DayoMood }) {
  const c = useColors()
  return (
    <View style={{ alignItems: 'center', gap: 16, paddingVertical: 40 }}>
      {mood ? <Dayo haptics={false} mood={mood} size={140} /> : <ActivityIndicator color={c.primary} size="large" />}
      <H1 align="center" style={{ fontSize: 24 }}>
        {title}
      </H1>
      <T align="center" muted>
        {note}
      </T>
    </View>
  )
}

export function EmptyPayments() {
  return (
    <View style={{ alignItems: 'center', gap: 14, paddingVertical: 32 }}>
      <IconBubble name="wallet-outline" size={88} />
      <H1 align="center" style={{ fontSize: 24 }}>
        No payments yet
      </H1>
      <T align="center" muted>
        When a client pays you in USDC, it shows up here and Payday asks if you want to invest some.
      </T>
      <Btn icon="qr-code" label="Show my payment code" onPress={() => router.push('/get-paid')} />
    </View>
  )
}

export function OfflineState({ onRetry, detail }: { onRetry: () => void; detail?: string }) {
  return (
    <View style={{ gap: 16, paddingVertical: 32 }}>
      <StatusMark kind="stop" />
      <H1 align="center" style={{ fontSize: 26 }}>
        Can&apos;t reach Payday
      </H1>
      <T align="center" muted>
        Check your internet connection, then try again. Your money is safe in your wallet either way.
      </T>
      {detail ? (
        <Card>
          <T muted size={12}>
            {detail}
          </T>
        </Card>
      ) : null}
      <Btn icon="refresh" label="Retry" onPress={onRetry} />
    </View>
  )
}

export function InfoNote({ children }: { children: string }) {
  const c = useColors()
  return (
    <View style={{ alignItems: 'center', flexDirection: 'row', gap: 6, justifyContent: 'center' }}>
      <Ionicons color={c.faint} name="information-circle" size={16} />
      <T color={c.faint} size={12}>
        {children}
      </T>
    </View>
  )
}
