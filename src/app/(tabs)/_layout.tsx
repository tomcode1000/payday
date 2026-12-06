import Ionicons from '@expo/vector-icons/Ionicons'
import { Tabs } from 'expo-router/js-tabs'
import type { ComponentProps } from 'react'

import { F, useColors } from '@/features/payday/ui/kit'
import { useOwner } from '@/features/payday/use-payday'

type Icon = ComponentProps<typeof Ionicons>['name']
const TABS: { name: string; title: string; icon: Icon; active: Icon }[] = [
  { name: 'index', title: 'Home', icon: 'home-outline', active: 'home' },
  { name: 'ledger', title: 'Ledger', icon: 'document-text-outline', active: 'document-text' },
  { name: 'get-paid', title: 'Get paid', icon: 'qr-code-outline', active: 'qr-code' },
  { name: 'settings', title: 'Settings', icon: 'settings-outline', active: 'settings' },
]

export default function TabsLayout() {
  const c = useColors()
  const owner = useOwner()
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: c.bg },
        tabBarActiveTintColor: c.greenText,
        tabBarInactiveTintColor: c.muted,
        tabBarHideOnKeyboard: true,
        tabBarLabelStyle: { fontFamily: F.semibold, fontSize: 12 },
        tabBarStyle: owner ? { backgroundColor: c.card, borderTopColor: c.border, height: 64, paddingTop: 6 } : { display: 'none' },
      }}
    >
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{ title: t.title, tabBarIcon: ({ color, focused, size }) => <Ionicons color={color as string} name={focused ? t.active : t.icon} size={size} /> }}
        />
      ))}
    </Tabs>
  )
}
