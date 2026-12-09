// Push notifications: the "payments" channel, the Invest buttons on the
// "You got paid" push, and routing a tap to the save screen.

import Constants from 'expo-constants'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import { router } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { AppState, Linking, Platform } from 'react-native'

import { paymentAlertText, percentForAction } from '@/core/app-logic'

export const CATEGORY = 'payday'

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
})

export async function setupNotifications() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('payments', {
      name: 'Payments',
      // eslint-disable-next-line import/namespace -- exported at runtime; the import plugin misreads the re-export
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 100, 200],
    })
  }
  await Notifications.setNotificationCategoryAsync(CATEGORY, [
    { identifier: 'save10', buttonTitle: 'Invest 10%', options: { opensAppToForeground: true } },
    { identifier: 'save20', buttonTitle: 'Invest 20%', options: { opensAppToForeground: true } },
    { identifier: 'later', buttonTitle: 'Not now', options: { opensAppToForeground: false } },
  ])
}

/** Expo push token, or a readable reason why there isn't one. */
export async function getPushToken(): Promise<{ token: string | null; reason?: string }> {
  if (!Device.isDevice) return { token: null, reason: 'Push needs a real device.' }
  const perm = await Notifications.getPermissionsAsync()
  let status = perm.status
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status
  if (status !== 'granted') return { token: null, reason: 'Notifications are turned off for Payday.' }
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined
  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId })
    return { token: data }
  } catch (e) {
    return { token: null, reason: `No push token: ${(e as Error).message}` }
  }
}

export type AlertStatus = 'on' | 'off' | 'blocked' | 'unsupported'

/** Show the "You got paid" alert from the phone itself, with the same Invest buttons as the push. */
export async function showPaymentAlert(p: { amount: string; signature?: string; bps: number; symbol: string; test?: boolean }) {
  const { title, body } = paymentAlertText(BigInt(p.amount), p.bps, p.symbol)
  await Notifications.scheduleNotificationAsync({
    content: {
      title: p.test ? `${title} (test)` : title,
      body,
      categoryIdentifier: CATEGORY,
      data: { kind: 'payment', amount: p.amount, signature: p.signature ?? '' },
      sound: 'default',
    },
    trigger: Platform.OS === 'android' ? { channelId: 'payments' } : null,
  })
}

/** Whether Payday alerts are on, plus the actions to turn them on. */
export function useAlerts() {
  const [status, setStatus] = useState<AlertStatus>(Platform.OS === 'web' ? 'unsupported' : 'off')
  const refresh = useCallback(async () => {
    if (Platform.OS === 'web') return
    const p = await Notifications.getPermissionsAsync()
    setStatus(p.granted ? 'on' : p.canAskAgain ? 'off' : 'blocked')
  }, [])
  useEffect(() => {
    // Reads the permission once on mount (async, from the OS), then again whenever the app comes back.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh()
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refresh()
    })
    return () => sub.remove()
  }, [refresh])
  const turnOn = useCallback(async () => {
    if (status === 'blocked') {
      await Linking.openSettings()
      return
    }
    await Notifications.requestPermissionsAsync()
    await refresh()
  }, [status, refresh])
  return { status, turnOn }
}

/** Open the save screen when the user taps the push or one of its buttons. */
export function useNotificationRouting(fallbackBps: number) {
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((res) => {
      const data = res.notification.request.content.data as { kind?: string; amount?: string; signature?: string }
      // Invested on the way in (v2 link payment): nothing to do, show the ledger.
      if (data?.kind === 'autoinvest') return router.push('/ledger')
      if (data?.kind !== 'payment' || !data.amount) return
      const bps = percentForAction(res.actionIdentifier, fallbackBps)
      if (bps == null) return
      router.push({ pathname: '/invest', params: { payment: data.amount, bps: String(bps), from: data.signature ?? '' } })
    })
    return () => sub.remove()
  }, [fallbackBps])
}
