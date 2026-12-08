// Dayo, Payday's character: the brand's "P", in soft green felt, holding the pay (a gold coin),
// with the logo's growth arrow as a sprout on top. Poses were designed in Google Flow
// (assets/dayo/source) and cut out by assets/dayo/cutout.py; the motion is code.
//
// Each mood is a pose plus one motion, and the important moments also buzz the phone:
//   calm      breathing                 (home, welcome)
//   paid      squash, jump, land        a payment arrived            success buzz
//   invested  pop and a little wiggle   money went into a stock      success buzz
//   guard     a step back, shield up    the price was not fair       warning buzz
//   skipped   settles down              a save was skipped
//   signing   gentle sway               waiting for the wallet       light tap

import * as Haptics from 'expo-haptics'
import { useEffect } from 'react'
import { Platform, View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated'

import { hapticFor, type DayoMood } from '@/core/dayo-mood'

export { moodForEvent, moodForLinkPayment, moodForVerdict, type DayoMood } from '@/core/dayo-mood'

const POSES: Record<DayoMood, number> = {
  calm: require('../../../../assets/dayo/calm.png'),
  paid: require('../../../../assets/dayo/paid.png'),
  invested: require('../../../../assets/dayo/invested.png'),
  guard: require('../../../../assets/dayo/guard.png'),
  skipped: require('../../../../assets/dayo/skipped.png'),
  signing: require('../../../../assets/dayo/signing.png'),
}

export const DAYO_LABEL: Record<DayoMood, string> = {
  calm: 'Dayo, the Payday character, standing calmly',
  paid: 'Dayo jumping: you got paid',
  invested: 'Dayo proud, sprout grown: money was invested',
  guard: 'Dayo holding up a shield: the price was not fair, so Payday waited',
  skipped: 'Dayo sitting down: this save was skipped',
  signing: 'Dayo looking at a phone: waiting for your wallet',
}

function buzz(mood: DayoMood) {
  if (Platform.OS === 'web') return
  const kind = hapticFor(mood)
  const run =
    kind === 'success'
      ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      : kind === 'warning'
        ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
        : kind === 'light'
          ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
          : null
  run?.catch(() => {})
}

const soft = Easing.inOut(Easing.sin)

export function Dayo({ mood = 'calm', size = 160, haptics = true }: { mood?: DayoMood; size?: number; haptics?: boolean }) {
  const reduce = useReducedMotion()
  const y = useSharedValue(0)
  const x = useSharedValue(0)
  const sx = useSharedValue(1)
  const sy = useSharedValue(1)
  const rot = useSharedValue(0)

  useEffect(() => {
    for (const v of [y, x, sx, sy, rot]) cancelAnimation(v)
    y.value = 0
    x.value = 0
    sx.value = 1
    sy.value = 1
    rot.value = 0
    if (haptics) buzz(mood)
    if (reduce) return
    const jump = size * 0.14
    switch (mood) {
      case 'calm':
        // Breathing: a slow rise and fall, forever.
        sy.value = withRepeat(withSequence(withTiming(1.018, { duration: 1500, easing: soft }), withTiming(1, { duration: 1500, easing: soft })), -1)
        break
      case 'paid':
        // Anticipation squash, jump, land with a squash, settle; then a smaller second hop.
        sy.value = withSequence(withTiming(0.88, { duration: 130 }), withTiming(1.08, { duration: 170 }), withTiming(1, { duration: 220 }), withTiming(0.9, { duration: 90 }), withSpring(1, { damping: 7 }))
        sx.value = withSequence(withTiming(1.1, { duration: 130 }), withTiming(0.95, { duration: 170 }), withTiming(1, { duration: 220 }), withTiming(1.08, { duration: 90 }), withSpring(1, { damping: 7 }))
        y.value = withSequence(
          withTiming(0, { duration: 130 }),
          withTiming(-jump, { duration: 260, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 240, easing: Easing.in(Easing.quad) }),
          withDelay(260, withSequence(withTiming(-jump * 0.4, { duration: 180, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: 180, easing: Easing.in(Easing.quad) }))),
        )
        break
      case 'invested':
        // A proud pop, then a little side-to-side wiggle.
        sx.value = withSequence(withTiming(0.94, { duration: 120 }), withSpring(1, { damping: 6, stiffness: 180 }))
        sy.value = withSequence(withTiming(1.07, { duration: 120 }), withSpring(1, { damping: 6, stiffness: 180 }))
        rot.value = withDelay(260, withSequence(withTiming(-4, { duration: 110 }), withTiming(4, { duration: 140 }), withTiming(-2, { duration: 120 }), withTiming(0, { duration: 120 })))
        break
      case 'guard':
        // A firm step back with the shield, a tiny brace, then hold.
        x.value = withSequence(withTiming(-size * 0.05, { duration: 140, easing: Easing.out(Easing.quad) }), withSpring(0, { damping: 9 }))
        rot.value = withSequence(withTiming(-3, { duration: 140 }), withTiming(2, { duration: 120 }), withSpring(0, { damping: 9 }))
        sy.value = withDelay(500, withRepeat(withSequence(withTiming(1.01, { duration: 1800, easing: soft }), withTiming(1, { duration: 1800, easing: soft })), -1))
        break
      case 'skipped':
        // Settles down slowly, then barely breathes.
        y.value = withTiming(size * 0.015, { duration: 700, easing: soft })
        sy.value = withSequence(withTiming(0.97, { duration: 700, easing: soft }), withRepeat(withSequence(withTiming(0.985, { duration: 2200, easing: soft }), withTiming(0.97, { duration: 2200, easing: soft })), -1))
        break
      case 'signing':
        // Gentle sway while it waits for the wallet.
        rot.value = withRepeat(withSequence(withTiming(-2.5, { duration: 900, easing: soft }), withTiming(2.5, { duration: 900, easing: soft })), -1, true)
        break
    }
  }, [mood, reduce, size, haptics, y, x, sx, sy, rot])

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { rotate: `${rot.value}deg` }, { scaleX: sx.value }, { scaleY: sy.value }],
  }))

  return (
    <View accessibilityLabel={DAYO_LABEL[mood]} accessibilityRole="image" style={{ alignSelf: 'center', height: size, width: size }}>
      <Animated.View style={[{ height: size, transformOrigin: 'bottom', width: size }, style]}>
        <Animated.Image
          entering={FadeIn.duration(160)}
          exiting={FadeOut.duration(120)}
          key={mood}
          resizeMode="contain"
          source={POSES[mood]}
          style={{ height: size, position: 'absolute', width: size }}
        />
      </Animated.View>
    </View>
  )
}
