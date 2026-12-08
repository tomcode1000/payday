// Dayo's sounds, for the money moments only: a payment arrived, money was invested, or the price guard
// stepped in. Made by assets/sounds/make-sounds.py. They mix with other audio (music keeps playing),
// stay quiet when the phone is on silent, and can be turned off in Settings.

import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio'
import { Platform } from 'react-native'

import { soundFor, type DayoMood } from '@/core/dayo-mood'

const SOURCES = {
  paid: require('../../../../assets/sounds/paid.wav'),
  invested: require('../../../../assets/sounds/invested.wav'),
  guard: require('../../../../assets/sounds/guard.wav'),
}

let players: Partial<Record<keyof typeof SOURCES, AudioPlayer>> | null = null

function ready() {
  if (players) return players
  players = {}
  void setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => {})
  for (const k of Object.keys(SOURCES) as (keyof typeof SOURCES)[]) {
    try {
      players[k] = createAudioPlayer(SOURCES[k])
      players[k]!.volume = 0.7
    } catch {
      // No audio on this device: Dayo still moves and buzzes.
    }
  }
  return players
}

export function playMoodSound(mood: DayoMood, enabled: boolean) {
  const k = soundFor(mood)
  if (!k || !enabled || Platform.OS === 'web') return
  const p = ready()[k]
  if (!p) return
  void p
    .seekTo(0)
    .then(() => p.play())
    .catch(() => {})
}
