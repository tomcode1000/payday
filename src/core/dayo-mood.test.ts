import { describe, expect, it } from 'vitest'

import { DAYO_MOODS, hapticFor, moodForEvent, moodForLinkPayment, moodForVerdict, soundFor } from './dayo-mood'

describe('Dayo moods', () => {
  it('jumps for a payment and is proud for an investment', () => {
    expect(moodForEvent('payment')).toBe('paid')
    expect(moodForEvent('save')).toBe('invested')
  })
  it('stays calm for anything else', () => {
    expect(moodForEvent('push')).toBe('calm')
    expect(moodForEvent(undefined)).toBe('calm')
  })
  it('raises the shield whenever the price is not fair', () => {
    expect(moodForVerdict('buy')).toBe('calm')
    expect(moodForVerdict('wait')).toBe('guard')
    expect(moodForVerdict('block')).toBe('guard')
  })
  it('shows invested only when a link payment was actually invested', () => {
    expect(moodForLinkPayment('invest')).toBe('invested')
    expect(moodForLinkPayment('skip')).toBe('guard')
    expect(moodForLinkPayment('small')).toBe('guard')
  })
  it('buzzes success for good news, warning for the shield, and nothing when calm or skipped', () => {
    expect(hapticFor('paid')).toBe('success')
    expect(hapticFor('invested')).toBe('success')
    expect(hapticFor('guard')).toBe('warning')
    expect(hapticFor('signing')).toBe('light')
    expect(hapticFor('calm')).toBeNull()
    expect(hapticFor('skipped')).toBeNull()
  })
  it('plays a sound only for money moments', () => {
    expect(soundFor('paid')).toBe('paid')
    expect(soundFor('invested')).toBe('invested')
    expect(soundFor('guard')).toBe('guard')
    for (const m of ['calm', 'signing', 'skipped'] as const) expect(soundFor(m)).toBeNull()
  })
  it('has a sound file for every money moment', async () => {
    const { existsSync } = await import('node:fs')
    for (const s of ['paid', 'invested', 'guard']) expect(existsSync(`assets/sounds/${s}.wav`), s).toBe(true)
  })
  it('has a pose image for every mood', async () => {
    const { existsSync } = await import('node:fs')
    for (const m of DAYO_MOODS) expect(existsSync(`assets/dayo/${m}.png`), m).toBe(true)
  })
})
