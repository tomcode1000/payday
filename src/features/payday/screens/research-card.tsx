// Stock research card: earned, borrowed or not rising, from CoinGecko prices.
// Asks the server again every time it opens (today's price is live); past days are cached there.

import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'

import type { ResearchVerdict } from '@/core/research'

import { api } from '../api'
import { Card, T, useColors } from '../ui/kit'

const LABEL: Record<ResearchVerdict, string> = { earned: 'Earned', borrowed: 'Borrowed', 'not-rising': 'Not rising' }
const TONE: Record<ResearchVerdict, 'mint' | 'amber' | 'red'> = { earned: 'mint', borrowed: 'amber', 'not-rising': 'red' }
const ICON = { earned: 'trending-up', borrowed: 'pulse', 'not-rising': 'trending-down' } as const

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

export function ResearchCard({ stockId, symbol }: { stockId: string; symbol?: string }) {
  const c = useColors()
  const [open, setOpen] = useState(false)
  const [shown, setShown] = useState(0)
  const q = useQuery({
    queryKey: ['research', stockId],
    queryFn: () => api.research(stockId),
    staleTime: 0,
    refetchOnMount: 'always',
    retry: 1,
  })
  const r = q.data?.research
  const steps = r?.steps ?? []

  // Reveal the checks one at a time, like watching the research run.
  useEffect(() => {
    if (!open || shown >= steps.length) return
    const t = setTimeout(() => setShown((n) => n + 1), 260)
    return () => clearTimeout(t)
  }, [open, shown, steps.length])

  function toggle() {
    if (open) setOpen(false)
    else {
      setShown(0)
      setOpen(true)
      void q.refetch()
    }
  }

  if (q.isLoading) {
    return (
      <Card style={{ alignItems: 'center', flexDirection: 'row', gap: 10 }}>
        <ActivityIndicator color={c.greenText} />
        <T muted size={14}>{`Researching ${symbol ?? 'this stock'} on CoinGecko…`}</T>
      </Card>
    )
  }
  if (q.error || !q.data) {
    return (
      <Card>
        <T muted size={14}>
          Couldn&apos;t load the research just now.
        </T>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => void q.refetch()}>
          <T color={c.greenText} size={14} weight="semibold">
            Try again
          </T>
        </Pressable>
      </Card>
    )
  }
  if (!r) {
    return (
      <Card>
        <T muted size={14}>{`${symbol ?? 'This stock'} is too new to research: less than 20 days of prices.`}</T>
      </Card>
    )
  }

  const tone = TONE[r.verdict]
  const ink = tone === 'mint' ? c.greenText : tone === 'amber' ? c.amber : c.red
  return (
    <Card tone={tone}>
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 8 }}>
        <Ionicons color={ink} name={ICON[r.verdict]} size={18} />
        <T color={ink} size={13} weight="bold">
          {`RESEARCH · ${LABEL[r.verdict].toUpperCase()}`}
        </T>
      </View>
      <T weight="semibold">{r.headline}</T>

      {open ? (
        <View style={{ gap: 8 }}>
          {steps.slice(0, shown).map((s) => (
            <View key={s.title} style={{ flexDirection: 'row', gap: 8 }}>
              <Ionicons color={ink} name="checkmark-circle" size={16} style={{ marginTop: 2 }} />
              <View style={{ flex: 1 }}>
                <T size={13} weight="semibold">
                  {s.title}
                </T>
                <T muted size={13}>
                  {s.found}
                </T>
              </View>
            </View>
          ))}
          {shown < steps.length ? <ActivityIndicator color={ink} style={{ alignSelf: 'flex-start' }} /> : null}
        </View>
      ) : null}

      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 12 }}>
        <T muted size={12} style={{ flex: 1 }}>{`Checked ${time(q.data.checkedAtMs)} · ${q.data.attribution}`}</T>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={toggle}>
          <T color={ink} size={13} weight="semibold">
            {open ? 'Hide' : 'See the research'}
          </T>
        </Pressable>
      </View>
      {open && shown >= steps.length ? (
        <T muted size={12}>
          Facts from past prices, not advice. Past moves don&apos;t promise future ones.
        </T>
      ) : null}
    </Card>
  )
}
