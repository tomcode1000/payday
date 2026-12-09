// Opening animation. The native splash (same green, same mark) hands over to
// this: the logo settles in, then zooms toward you as the app appears behind it.
// It waits until the app is ready (fonts, and a returning user's wallet
// restored) so nobody sees the welcome screen flash.

import { useEffect, useState } from 'react'
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text } from 'react-native'

import { F, Logo } from './kit'

export function AnimatedSplash({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  // Created once and kept for the component's life (state, not refs, so they are safe to read while rendering).
  const [scale] = useState(() => new Animated.Value(0.86))
  const [fade] = useState(() => new Animated.Value(1))
  const [word] = useState(() => new Animated.Value(0))
  const [settled, setSettled] = useState(false)

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, friction: 6, tension: 60, useNativeDriver: true }),
      Animated.timing(word, { toValue: 1, duration: 380, delay: 120, useNativeDriver: true }),
    ]).start(() => setSettled(true))
  }, [scale, word])

  useEffect(() => {
    if (!ready || !settled) return
    let cancelled = false
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return
      const exit = reduce
        ? Animated.timing(fade, { toValue: 0, duration: 200, useNativeDriver: true })
        : Animated.parallel([
            Animated.timing(scale, { toValue: 9, duration: 520, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
            Animated.timing(word, { toValue: 0, duration: 160, useNativeDriver: true }),
            Animated.timing(fade, { toValue: 0, duration: 380, delay: 200, useNativeDriver: true }),
          ])
      exit.start(onDone)
    })
    return () => {
      cancelled = true
    }
  }, [ready, settled, fade, scale, word, onDone])

  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', backgroundColor: '#0A4D33', justifyContent: 'center', opacity: fade }]}>
      <Animated.View style={{ transform: [{ scale }] }}>
        <Logo size={120} />
      </Animated.View>
      <Animated.View style={{ alignItems: 'center', marginTop: 18, opacity: word }}>
        <Text style={{ color: '#FFFFFF', fontFamily: F.bold, fontSize: 34 }}>Payday</Text>
        <Text style={{ color: '#BDEBD3', fontFamily: F.medium, fontSize: 16, marginTop: 4 }}>Get paid. Already invested.</Text>
      </Animated.View>
    </Animated.View>
  )
}
