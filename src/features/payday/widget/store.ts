// The widget's snapshot, kept on the phone so the home-screen widget can draw without the app open.
import { createMMKV } from 'react-native-mmkv'

import { parseSnapshot, type WidgetSnapshot } from '@/core/widget'

const storage = createMMKV({ id: 'payday-widget' })
const KEY = 'snapshot'

export function loadSnapshot(): WidgetSnapshot | null {
  return parseSnapshot(storage.getString(KEY))
}

const HIDDEN_KEY = 'hidden'

/** Whether the widget's amounts are hidden (tap the numbers to switch). */
export function loadHidden(): boolean {
  return storage.getBoolean(HIDDEN_KEY) ?? false
}

export function saveHidden(hidden: boolean) {
  storage.set(HIDDEN_KEY, hidden)
}

export function saveSnapshot(s: WidgetSnapshot | null) {
  if (s) storage.set(KEY, JSON.stringify(s))
  else storage.remove(KEY)
}
