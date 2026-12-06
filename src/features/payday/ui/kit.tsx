// Payday design kit, mirrored from the Figma frames: Inter, deep green
// primary, mint accent, soft mint background waves, rounded white cards.

import Ionicons from '@expo/vector-icons/Ionicons'
import { router } from 'expo-router'
import type { ComponentProps, ReactNode } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg'

import { useTheme } from '@/features/shell/data-access/use-theme'

export const F = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  heavy: 'Inter_800ExtraBold',
}

const LIGHT = {
  bg: '#F7FBF9',
  card: '#FFFFFF',
  ink: '#0F1A14',
  muted: '#5B6B63',
  faint: '#8A9A92',
  border: '#E2EDE7',
  primary: '#0E7A4F',
  onPrimary: '#FFFFFF',
  mint: '#2BD98E',
  mintSoft: '#E7F7EF',
  wave: '#D9F3E6',
  amber: '#C98A00',
  amberBtn: '#F5B92E',
  amberSoft: '#FFF5DD',
  red: '#E5484D',
  redSoft: '#FDECEC',
  greenText: '#0E7A4F',
}
const DARK: typeof LIGHT = {
  bg: '#0A1C15',
  card: '#12291F',
  ink: '#ECF6F0',
  muted: '#A3B8AD',
  faint: '#7D958A',
  border: '#1F3B2F',
  primary: '#5EE9A8',
  onPrimary: '#06301F',
  mint: '#2BD98E',
  mintSoft: '#163A2A',
  wave: '#103326',
  amber: '#F5B92E',
  amberBtn: '#F5B92E',
  amberSoft: '#3A2E10',
  red: '#FF6B6F',
  redSoft: '#3A1A1C',
  greenText: '#5EE9A8',
}
export type Palette = typeof LIGHT

export function useColors(): Palette {
  return useTheme().isDark ? DARK : LIGHT
}

/** The Payday mark: a forward-leaning P whose bowl ends in a rising arrow. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <Svg height={size} viewBox="0 0 64 64" width={size}>
      <Defs>
        <LinearGradient id="pd" x1="0" x2="1" y1="1" y2="0">
          <Stop offset="0" stopColor="#0E9F63" />
          <Stop offset="1" stopColor="#3BE89E" />
        </LinearGradient>
      </Defs>
      <Path d="M14 58 L24 8 H42 C54 8 60 15 58 25 C56.5 33 50 38 41 38 H31 L27 58 Z M33 28 H40 C44 28 46.5 26 47 23 C47.5 20 45.5 18 42 18 H35.2 Z" fill="url(#pd)" />
      <Path d="M30 40 L46 24 M38 23 H47 V32" fill="none" stroke="#FFFFFF" strokeLinecap="round" strokeLinejoin="round" strokeWidth={4.5} />
    </Svg>
  )
}

export function Wordmark({ size = 22 }: { size?: number }) {
  const c = useColors()
  return (
    <View style={{ alignItems: 'center', flexDirection: 'row', gap: 8 }}>
      <Logo size={size * 1.35} />
      <Text style={{ color: c.ink, fontFamily: F.bold, fontSize: size }}>Payday</Text>
    </View>
  )
}

/** Soft mint curves along the bottom of every screen. */
function Waves() {
  const c = useColors()
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg height="100%" preserveAspectRatio="none" viewBox="0 0 400 900" width="100%">
        <Path d="M0 760 C120 700 220 820 400 720 V900 H0 Z" fill={c.wave} opacity={0.7} />
        <Path d="M0 820 C140 770 260 870 400 800 V900 H0 Z" fill={c.wave} />
        <Path d="M260 0 C330 60 360 120 400 140 V0 Z" fill={c.wave} opacity={0.5} />
      </Svg>
    </View>
  )
}

export function Screen({
  children,
  title,
  back,
  right,
  center,
  scroll = true,
  footer,
  bare,
}: {
  children: ReactNode
  title?: string
  back?: boolean
  right?: ReactNode
  center?: boolean
  scroll?: boolean
  footer?: ReactNode
  /** No top bar (welcome screen draws its own big logo). */
  bare?: boolean
}) {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const body = (
    <View style={[{ gap: 16, paddingHorizontal: 20, paddingBottom: 24 }, center && { flexGrow: 1, justifyContent: 'center' }]}>{children}</View>
  )
  return (
    <View style={{ backgroundColor: c.bg, flex: 1 }}>
      <Waves />
      {bare ? <View style={{ height: insets.top + 16 }} /> : (
      <View style={{ alignItems: 'center', flexDirection: 'row', height: 56, marginTop: insets.top, paddingHorizontal: 12 }}>
        <View style={{ width: 104 }}>
          {back ? (
            <Pressable accessibilityLabel="Back" hitSlop={8} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} style={{ padding: 8 }}>
              <Ionicons color={c.ink} name="arrow-back" size={24} />
            </Pressable>
          ) : null}
        </View>
        <View style={{ alignItems: 'center', flex: 1 }}>
          {title ? <Text style={{ color: c.ink, fontFamily: F.bold, fontSize: 18 }}>{title}</Text> : <Wordmark />}
        </View>
        <View style={{ alignItems: 'flex-end', width: 104 }}>{right}</View>
      </View>
      )}
      {scroll ? (
        <ScrollView contentContainerStyle={{ flexGrow: 1, paddingTop: 8 }} keyboardShouldPersistTaps="handled">
          {body}
        </ScrollView>
      ) : (
        <View style={{ flex: 1, paddingTop: 8 }}>{body}</View>
      )}
      {footer ? <View style={{ gap: 10, paddingBottom: insets.bottom + 12, paddingHorizontal: 20 }}>{footer}</View> : null}
    </View>
  )
}

export function H1({ children, style, align }: { children: ReactNode; style?: StyleProp<TextStyle>; align?: 'center' | 'left' }) {
  const c = useColors()
  return <Text style={[{ color: c.ink, fontFamily: F.heavy, fontSize: 30, letterSpacing: -0.6, lineHeight: 36, textAlign: align ?? 'left' }, style]}>{children}</Text>
}

export function T({
  children,
  muted,
  size = 15,
  weight = 'regular',
  color,
  align,
  style,
  numberOfLines,
}: {
  children: ReactNode
  numberOfLines?: number
  muted?: boolean
  size?: number
  weight?: keyof typeof F
  color?: string
  align?: 'center' | 'left' | 'right'
  style?: StyleProp<TextStyle>
}) {
  const c = useColors()
  return (
    <Text numberOfLines={numberOfLines} style={[{ color: color ?? (muted ? c.muted : c.ink), fontFamily: F[weight], fontSize: size, lineHeight: Math.round(size * 1.4), textAlign: align }, style]}>
      {children}
    </Text>
  )
}

export function Card({ children, style, tone }: { children: ReactNode; style?: StyleProp<ViewStyle>; tone?: 'mint' | 'amber' | 'red' | 'green' }) {
  const c = useColors()
  const bg = tone === 'mint' ? c.mintSoft : tone === 'amber' ? c.amberSoft : tone === 'red' ? c.redSoft : tone === 'green' ? c.primary : c.card
  return <View style={[{ backgroundColor: bg, borderColor: tone ? 'transparent' : c.border, borderRadius: 20, borderWidth: 1, gap: 10, padding: 18 }, style]}>{children}</View>
}

type BtnKind = 'primary' | 'outline' | 'amber' | 'soft' | 'danger-soft'

export function Btn({
  label,
  onPress,
  kind = 'primary',
  icon,
  busy,
  disabled,
  small,
}: {
  label: string
  onPress?: () => void
  kind?: BtnKind
  icon?: ComponentProps<typeof Ionicons>['name']
  busy?: boolean
  disabled?: boolean
  small?: boolean
}) {
  const c = useColors()
  const s: Record<BtnKind, { bg: string; fg: string; border: string }> = {
    primary: { bg: c.primary, fg: c.onPrimary, border: c.primary },
    outline: { bg: 'transparent', fg: c.greenText, border: c.greenText },
    amber: { bg: c.amberBtn, fg: '#3A2A00', border: c.amberBtn },
    soft: { bg: c.mintSoft, fg: c.ink, border: c.mintSoft },
    'danger-soft': { bg: c.redSoft, fg: c.red, border: c.redSoft },
  }
  const k = s[kind]
  const off = disabled || busy
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: 'center',
        backgroundColor: k.bg,
        borderColor: k.border,
        borderRadius: 999,
        borderWidth: 1.5,
        flexDirection: 'row',
        gap: 8,
        justifyContent: 'center',
        minHeight: small ? 40 : 54,
        opacity: off ? 0.55 : pressed ? 0.85 : 1,
        paddingHorizontal: small ? 16 : 22,
      })}
    >
      {busy ? <ActivityIndicator color={k.fg} /> : icon ? <Ionicons color={k.fg} name={icon} size={small ? 16 : 20} /> : null}
      <Text style={{ color: k.fg, fontFamily: F.semibold, fontSize: small ? 14 : 16 }}>{label}</Text>
    </Pressable>
  )
}

export function Pill({ label, tone = 'mint', icon }: { label: string; tone?: 'mint' | 'amber' | 'red'; icon?: ComponentProps<typeof Ionicons>['name'] }) {
  const c = useColors()
  const map = { mint: [c.mintSoft, c.greenText], amber: [c.amberSoft, c.amber], red: [c.redSoft, c.red] } as const
  const [bg, fg] = map[tone]
  return (
    <View style={{ alignItems: 'center', alignSelf: 'flex-start', backgroundColor: bg, borderRadius: 999, flexDirection: 'row', gap: 6, paddingHorizontal: 12, paddingVertical: 6 }}>
      {icon ? <Ionicons color={fg} name={icon} size={14} /> : null}
      <Text numberOfLines={1} style={{ color: fg, fontFamily: F.semibold, fontSize: 13 }}>{label}</Text>
    </View>
  )
}

/** Big status mark at the top of a result screen (check / alert / stop). */
export function StatusMark({ kind }: { kind: 'ok' | 'warn' | 'stop' | 'wait' }) {
  const c = useColors()
  const cfg = {
    ok: { ring: c.mintSoft, fill: c.primary, icon: 'checkmark' as const, fg: c.onPrimary },
    warn: { ring: c.amberSoft, fill: c.amberBtn, icon: 'alert' as const, fg: '#3A2A00' },
    stop: { ring: c.redSoft, fill: c.red, icon: 'hand-left' as const, fg: '#FFFFFF' },
    wait: { ring: c.mintSoft, fill: c.mintSoft, icon: 'wallet' as const, fg: c.primary },
  }[kind]
  return (
    <View style={{ alignItems: 'center', alignSelf: 'center', backgroundColor: cfg.ring, borderRadius: 72, height: 132, justifyContent: 'center', width: 132 }}>
      <View style={{ alignItems: 'center', backgroundColor: cfg.fill, borderRadius: 48, height: 88, justifyContent: 'center', width: 88 }}>
        {kind === 'wait' ? <ActivityIndicator color={c.primary} size="large" /> : <Ionicons color={cfg.fg} name={cfg.icon} size={46} />}
      </View>
    </View>
  )
}

export function Row({ label, value, icon, strong }: { label: string; value: string; icon?: ComponentProps<typeof Ionicons>['name']; strong?: boolean }) {
  const c = useColors()
  return (
    <View style={{ alignItems: 'center', flexDirection: 'row', gap: 10, minHeight: 28 }}>
      {icon ? <Ionicons color={c.greenText} name={icon} size={18} /> : null}
      <T muted style={{ flex: 1 }}>
        {label}
      </T>
      <T align="right" style={{ flexShrink: 1 }} weight={strong ? 'bold' : 'semibold'}>
        {value}
      </T>
    </View>
  )
}

/** Two numbers side by side with a divider, as on the verdict cards. */
export function Compare({ left, right, tone }: { left: [string, string]; right: [string, string]; tone?: 'mint' | 'amber' | 'red' }) {
  const c = useColors()
  return (
    <View style={{ flexDirection: 'row' }}>
      {[left, right].map(([label, value], i) => (
        <View key={label} style={{ alignItems: 'center', borderColor: tone === 'red' ? '#F6C9CB' : c.border, borderLeftWidth: i ? 1 : 0, flex: 1, gap: 2 }}>
          <T muted size={13}>
            {label}
          </T>
          <T size={22} weight="heavy">
            {value}
          </T>
        </View>
      ))}
    </View>
  )
}

export function Segmented<K extends string>({ options, value, onChange }: { options: { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  const c = useColors()
  return (
    <View style={{ backgroundColor: c.mintSoft, borderRadius: 999, flexDirection: 'row', padding: 4 }}>
      {options.map((o) => {
        const on = o.key === value
        return (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            key={o.key}
            onPress={() => onChange(o.key)}
            style={{ alignItems: 'center', backgroundColor: on ? c.primary : 'transparent', borderRadius: 999, flex: 1, minHeight: 44, justifyContent: 'center' }}
          >
            <T color={on ? c.onPrimary : c.ink} weight="semibold">
              {o.label}
            </T>
          </Pressable>
        )
      })}
    </View>
  )
}

export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={{ alignItems: 'center', backgroundColor: on ? c.primary : c.mintSoft, borderRadius: 999, minHeight: 44, justifyContent: 'center', minWidth: 64, paddingHorizontal: 16 }}
    >
      <T color={on ? c.onPrimary : c.ink} weight="semibold">
        {label}
      </T>
    </Pressable>
  )
}

export function IconBubble({ name, tone = 'mint', size = 40 }: { name: ComponentProps<typeof Ionicons>['name']; tone?: 'mint' | 'red' | 'amber'; size?: number }) {
  const c = useColors()
  const [bg, fg] = tone === 'red' ? [c.redSoft, c.red] : tone === 'amber' ? [c.amberSoft, c.amber] : [c.mintSoft, c.greenText]
  return (
    <View style={{ alignItems: 'center', backgroundColor: bg, borderRadius: size / 2, height: size, justifyContent: 'center', width: size }}>
      <Ionicons color={fg} name={name} size={size * 0.5} />
    </View>
  )
}

export function TestModePill() {
  return <Pill icon="flask" label="Test mode" tone="amber" />
}
