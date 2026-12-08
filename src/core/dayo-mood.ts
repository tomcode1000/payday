// Which pose Dayo (Payday's character) shows for each moment. Kept here, free of React Native,
// so the rule is tested like every other rule.

export const DAYO_MOODS = ['calm', 'paid', 'invested', 'guard', 'skipped', 'signing'] as const
export type DayoMood = (typeof DAYO_MOODS)[number]

/** A new event in the log: a payment makes Dayo jump, an investment makes Dayo proud. */
export function moodForEvent(kind: 'payment' | 'save' | 'push' | undefined): DayoMood {
  return kind === 'save' ? 'invested' : kind === 'payment' ? 'paid' : 'calm'
}

/** The fair-price verdict: a fair price keeps Dayo calm; a high or unsafe price raises the shield. */
export function moodForVerdict(v: 'buy' | 'wait' | 'block'): DayoMood {
  return v === 'buy' ? 'calm' : 'guard'
}

/** A link payment: invested on the way in, or the price wasn't fair and it all landed as USDC. */
export function moodForLinkPayment(decision: string): DayoMood {
  return decision === 'invest' ? 'invested' : 'guard'
}

/** Which sound, if any, a mood plays: only the money moments. Calm, waiting and skipped stay quiet. */
export function soundFor(mood: DayoMood): 'paid' | 'invested' | 'guard' | null {
  return mood === 'paid' || mood === 'invested' || mood === 'guard' ? mood : null
}

/** Which haptic, if any, a mood plays. */
export function hapticFor(mood: DayoMood): 'success' | 'warning' | 'light' | null {
  return mood === 'paid' || mood === 'invested' ? 'success' : mood === 'guard' ? 'warning' : mood === 'signing' ? 'light' : null
}
