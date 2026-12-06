import '../global.css'

import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold, useFonts } from '@expo-google-fonts/inter'
import * as SplashScreen from 'expo-splash-screen'
import { Stack } from 'expo-router/stack'
import { useEffect } from 'react'
import { Platform, View } from 'react-native'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { setupNotifications, useNotificationRouting } from '@/features/payday/notifications'
import { useSettings } from '@/features/payday/settings'
import { setTheme } from '@/features/shell/data-access/use-theme'
import { useColors } from '@/features/payday/ui/kit'

void SplashScreen.preventAutoHideAsync().catch(() => {})

export default function Layout() {
  const [loaded, error] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold })
  useEffect(() => {
    if (loaded || error) void SplashScreen.hideAsync().catch(() => {})
  }, [loaded, error])
  if (!loaded && !error) return null
  const app = (
    <AppProviders>
      <Root />
    </AppProviders>
  )
  // Browser preview: show the app at phone width so it can be compared with the design frames.
  if (Platform.OS !== 'web') return app
  return (
    <View style={{ alignItems: 'center', backgroundColor: '#DDE7E2', flex: 1 }}>
      <View style={{ flex: 1, maxWidth: 412, overflow: 'hidden', width: '100%' }}>{app}</View>
    </View>
  )
}

function Root() {
  const c = useColors()
  const { percentBps, theme } = useSettings()
  useNotificationRouting(percentBps)
  useEffect(() => setTheme(theme), [theme])
  useEffect(() => {
    void setupNotifications().catch(() => {})
  }, [])
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="save" />
    </Stack>
  )
}
