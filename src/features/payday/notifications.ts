// Push notifications: the "payments" channel, the Save buttons on the
// "You got paid" push, and routing a tap to the save screen.

import Constants from 'expo-constants'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import { router } from 'expo-router'
import { useEffect } from 'react'
import { Platform } from 'react-native'

import { percentForAction } from '@/core/app-logic'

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
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 100, 200],
    })
  }
  await Notifications.setNotificationCategoryAsync(CATEGORY, [
    { identifier: 'save10', buttonTitle: 'Save 10%', options: { opensAppToForeground: true } },
    { identifier: 'save20', buttonTitle: 'Save 20%', options: { opensAppToForeground: true } },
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

/** Open the save screen when the user taps the push or one of its buttons. */
export function useNotificationRouting(fallbackBps: number) {
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((res) => {
      const data = res.notification.request.content.data as { kind?: string; amount?: string; signature?: string }
      if (data?.kind !== 'payment' || !data.amount) return
      const bps = percentForAction(res.actionIdentifier, fallbackBps)
      if (bps == null) return
      router.push({ pathname: '/save', params: { payment: data.amount, bps: String(bps), from: data.signature ?? '' } })
    })
    return () => sub.remove()
  }, [fallbackBps])
}
