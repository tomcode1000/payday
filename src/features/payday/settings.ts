// The user's Payday rule, stored on the phone.

import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { createMMKV } from 'react-native-mmkv'

export interface PaydaySettings {
  /** Share of each payment to save, basis points (1000 = 10%). */
  percentBps: number
  /** Price guard: the most to pay above CoinGecko's price, in bps. 25 to 100 (1% is the advised maximum). */
  maxPremiumBps: number
  /** Local currency code for display, e.g. "ngn". */
  currency: string
  /** CoinGecko id of the stock to save into. */
  stockId: string
  /** App theme. Light by default, as in the designs. */
  theme: 'light' | 'dark'
  /** v2: invest the saved share automatically when a client pays through my Payday link. */
  autoInvest: boolean
  /** Dayo's sounds for payments, investments and the price guard. */
  sounds: boolean
  /** Last connected wallet; lets launch wait for it to be restored. Cleared on disconnect. */
  lastOwner: string | null
}

export const DEFAULT_SETTINGS: PaydaySettings = {
  percentBps: 1000,
  maxPremiumBps: 100,
  currency: 'usd',
  stockId: 'sp500-xstock',
  theme: 'light',
  autoInvest: false,
  sounds: true,
  lastOwner: null,
}

const storage = createMMKV({ id: 'payday-settings' })
const KEY = 'settings'

function load(): PaydaySettings {
  try {
    const raw = storage.getString(KEY)
    return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<PaydaySettings>) } : DEFAULT_SETTINGS
  } catch {
    return DEFAULT_SETTINGS
  }
}

export const $settings = atom<PaydaySettings>(load())

export function updateSettings(patch: Partial<PaydaySettings>) {
  const next = { ...$settings.get(), ...patch }
  storage.set(KEY, JSON.stringify(next))
  $settings.set(next)
}

export function useSettings() {
  return useStore($settings)
}
