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
import { useEffect, useState } from 'react'
import { Platform, Pressable, View } from 'react-native'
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

import { useSettings } from '../settings'
import { playMoodSound } from './sounds'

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
  skipped: 'Dayo sitting down: this one was skipped',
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

type Props = {
  mood?: DayoMood
  size?: number
  haptics?: boolean
  /** Show these moods in turn (the welcome screen shows off Dayo's reactions). */
  cycle?: DayoMood[]
  /** Tap Dayo and he jumps. On by default. */
  tappable?: boolean
}

export function Dayo({ mood = 'calm', size = 160, haptics = true, cycle, tappable = true }: Props) {
  const reduce = useReducedMotion()
  const { sounds } = useSettings()
  const [tapped, setTapped] = useState<DayoMood | null>(null)
  const [step, setStep] = useState(0)
  const shown: DayoMood = tapped ?? (cycle?.length ? cycle[step % cycle.length] : mood)

  // Float (y, rot, sy) runs all the time; hop (hy, sx) is the one-shot reaction on top of it.
  const y = useSharedValue(0)
  const hy = useSharedValue(0)
  const x = useSharedValue(0)
  const sx = useSharedValue(1)
  const sy = useSharedValue(1)
  const rot = useSharedValue(0)

  useEffect(() => {
    if (!cycle?.length) return
    const t = setInterval(() => setStep((s) => s + 1), 2600)
    return () => clearInterval(t)
  }, [cycle?.length])

  useEffect(() => {
    if (!tapped) return
    const t = setTimeout(() => setTapped(null), 1600)
    return () => clearTimeout(t)
  }, [tapped])

  useEffect(() => {
    for (const v of [y, hy, x, sx, sy, rot]) cancelAnimation(v)
    y.value = 0
    hy.value = 0
    x.value = 0
    sx.value = 1
    sy.value = 1
    rot.value = 0
    if (haptics && !cycle) buzz(shown)
    // Sounds only for real money moments: never on the welcome showcase or when Dayo is tapped.
    if (haptics && !cycle && !tapped) playMoodSound(shown, sounds !== false)
    if (reduce) return
    const jump = size * 0.16
    const lift = size * 0.035

    /** Always alive: floats up and down, sways a little, breathes. */
    const float = (speed = 1, sway = 1.6) => {
      y.value = withRepeat(
        withSequence(
          withTiming(-lift, { duration: 1300 * speed, easing: soft }),
          withTiming(0, { duration: 1300 * speed, easing: soft }),
        ),
        -1,
      )
      sy.value = withRepeat(
        withSequence(
          withTiming(1.025, { duration: 1300 * speed, easing: soft }),
          withTiming(0.99, { duration: 1300 * speed, easing: soft }),
        ),
        -1,
      )
      rot.value = withRepeat(
        withSequence(
          withTiming(-sway, { duration: 2600 * speed, easing: soft }),
          withTiming(sway, { duration: 2600 * speed, easing: soft }),
        ),
        -1,
        true,
      )
    }
    const hop = (h: number) =>
      withSequence(
        withTiming(-h, { duration: 240, easing: Easing.out(Easing.quad) }),
        withTiming(0, { duration: 220, easing: Easing.in(Easing.quad) }),
      )

    switch (shown) {
      case 'calm':
        float()
        // A little hello hop every few seconds.
        hy.value = withRepeat(withSequence(withDelay(3200, hop(size * 0.06)), withTiming(0, { duration: 10 })), -1)
        break
      case 'paid':
        // Squash, big jump, land with a squash, a smaller second hop, then float happily.
        sx.value = withSequence(
          withTiming(1.12, { duration: 130 }),
          withTiming(0.94, { duration: 180 }),
          withTiming(1, { duration: 200 }),
          withTiming(1.1, { duration: 90 }),
          withSpring(1, { damping: 7 }),
        )
        hy.value = withSequence(withTiming(0, { duration: 130 }), hop(jump), withDelay(160, hop(jump * 0.45)))
        rot.value = withSequence(
          withTiming(0, { duration: 130 }),
          withTiming(-6, { duration: 240 }),
          withTiming(5, { duration: 220 }),
          withSpring(0, { damping: 8 }),
        )
        y.value = withDelay(
          1300,
          withRepeat(
            withSequence(
              withTiming(-lift, { duration: 900, easing: soft }),
              withTiming(0, { duration: 900, easing: soft }),
            ),
            -1,
          ),
        )
        break
      case 'invested':
        // A proud pop and wiggle, then floats taller.
        sx.value = withSequence(withTiming(0.92, { duration: 120 }), withSpring(1, { damping: 6, stiffness: 180 }))
        sy.value = withSequence(withTiming(1.1, { duration: 120 }), withSpring(1, { damping: 6, stiffness: 180 }))
        hy.value = withSequence(withDelay(100, hop(size * 0.08)))
        rot.value = withDelay(
          300,
          withSequence(
            withTiming(-7, { duration: 110 }),
            withTiming(7, { duration: 140 }),
            withTiming(-4, { duration: 120 }),
            withTiming(0, { duration: 120 }),
          ),
        )
        y.value = withDelay(
          900,
          withRepeat(
            withSequence(
              withTiming(-lift, { duration: 1100, easing: soft }),
              withTiming(0, { duration: 1100, easing: soft }),
            ),
            -1,
          ),
        )
        break
      case 'guard':
        // A firm step back behind the shield, a brace, then holds steady and alert.
        x.value = withSequence(
          withTiming(-size * 0.07, { duration: 140, easing: Easing.out(Easing.quad) }),
          withSpring(0, { damping: 9 }),
        )
        rot.value = withSequence(
          withTiming(-5, { duration: 140 }),
          withTiming(3, { duration: 120 }),
          withSpring(0, { damping: 9 }),
        )
        sy.value = withDelay(
          500,
          withRepeat(
            withSequence(
              withTiming(1.02, { duration: 1200, easing: soft }),
              withTiming(1, { duration: 1200, easing: soft }),
            ),
            -1,
          ),
        )
        break
      case 'skipped':
        // Settles down, then breathes slowly.
        hy.value = withTiming(size * 0.02, { duration: 700, easing: soft })
        sy.value = withSequence(
          withTiming(0.96, { duration: 700, easing: soft }),
          withRepeat(
            withSequence(
              withTiming(0.985, { duration: 2000, easing: soft }),
              withTiming(0.96, { duration: 2000, easing: soft }),
            ),
            -1,
          ),
        )
        break
      case 'signing':
        // Sways and bobs while it waits for the wallet.
        float(0.7, 3.5)
        break
    }
  }, [shown, reduce, size, haptics, cycle, tapped, sounds, y, hy, x, sx, sy, rot])

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value },
      { translateY: y.value + hy.value },
      { rotate: `${rot.value}deg` },
      { scaleX: sx.value },
      { scaleY: sy.value },
    ],
  }))

  const body = (
    <Animated.View style={[{ height: size, transformOrigin: 'bottom', width: size }, style]}>
      <Animated.Image
        entering={FadeIn.duration(160)}
        exiting={FadeOut.duration(120)}
        key={shown}
        resizeMode="contain"
        source={POSES[shown]}
        style={{ height: size, position: 'absolute', width: size }}
      />
    </Animated.View>
  )
  const box = { alignSelf: 'center' as const, height: size, width: size }
  return tappable ? (
    <Pressable
      accessibilityHint="Tap to make Dayo jump"
      accessibilityLabel={DAYO_LABEL[shown]}
      accessibilityRole="image"
      onPress={() => {
        if (haptics) buzz('paid')
        setTapped(tapped === 'paid' ? 'invested' : 'paid')
      }}
      style={box}
    >
      {body}
    </Pressable>
  ) : (
    <View accessibilityLabel={DAYO_LABEL[shown]} accessibilityRole="image" style={box}>
      {body}
    </View>
  )
}
