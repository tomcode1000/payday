import '../global.css'

import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold, useFonts } from '@expo-google-fonts/inter'
import * as SplashScreen from 'expo-splash-screen'
import { Stack } from 'expo-router/stack'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useCallback, useEffect, useState } from 'react'
import { Platform, View } from 'react-native'

import { AppProviders } from '@/features/core/data-access/app-providers'
import { setupNotifications, useNotificationRouting } from '@/features/payday/notifications'
import { updateSettings, useSettings } from '@/features/payday/settings'
import { setTheme } from '@/features/shell/data-access/use-theme'
import { useColors } from '@/features/payday/ui/kit'
import { AnimatedSplash } from '@/features/payday/ui/splash'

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
  const { percentBps, theme, lastOwner } = useSettings()
  const { account } = useMobileWallet()
  const owner = account ? String(account.address) : null
  useNotificationRouting(percentBps)

  // Remember a connected wallet, so a returning user's launch waits for it to be
  // restored instead of flashing the welcome screen.
  useEffect(() => {
    if (owner && owner !== lastOwner) updateSettings({ lastOwner: owner })
  }, [owner, lastOwner])
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 2000)
    return () => clearTimeout(t)
  }, [])
  const ready = !lastOwner || Boolean(owner) || waited
  const [splash, setSplash] = useState(true)
  const hideSplash = useCallback(() => setSplash(false), [])

  useEffect(() => setTheme(theme), [theme])
  useEffect(() => {
    void setupNotifications().catch(() => {})
  }, [])
  return (
    <View style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="invest" />
      </Stack>
      {splash ? <AnimatedSplash onDone={hideSplash} ready={ready} /> : null}
    </View>
  )
}
