import { describe, expect, it } from 'vitest'

import { cleanSkrName, payeeLabel, pickSkrName } from './seeker'

const OWNER = '9X1mfkNLvYkFXx9J7BJgCMtQXBtdnrx56AwzE7ThQJen'

describe('cleanSkrName', () => {
  it('accepts a .skr name in any case, with or without the suffix', () => {
    expect(cleanSkrName('Tolu.skr')).toBe('tolu.skr')
    expect(cleanSkrName(' tolu ')).toBe('tolu.skr')
    expect(cleanSkrName('pay-day2.skr')).toBe('pay-day2.skr')
  })
  it('rejects anything that could inject markup or pretend to be another name', () => {
    for (const bad of ['', '.skr', 'a.b.skr', 'tolu.sol', '<b>x</b>', 'tolu skr', '-tolu', 'x'.repeat(64), 42, null]) expect(cleanSkrName(bad)).toBeNull()
  })
})

describe('pickSkrName', () => {
  it('uses the primary name the owner chose', () => expect(pickSkrName('tolu.skr', ['other.skr', 'tolu.skr'])).toBe('tolu.skr'))
  it('uses the only name a wallet owns when it has no primary', () => expect(pickSkrName(null, ['john.skr'])).toBe('john.skr'))
  it('picks nothing from several names (anyone can send a wallet a name)', () => expect(pickSkrName(null, ['a.skr', 'b.skr'])).toBeNull())
  it('counts the same name twice as one', () => expect(pickSkrName(undefined, ['a.skr', 'A.skr'])).toBe('a.skr'))
  it('has no name for a wallet without any', () => {
    expect(pickSkrName(null, [])).toBeNull()
    expect(pickSkrName(null, null)).toBeNull()
  })
  it('skips junk names', () => expect(pickSkrName('<script>', ['bad name', 'good.skr'])).toBe('good.skr'))
})

describe('payeeLabel', () => {
  it('names the freelancer by .skr name, else by short address', () => {
    expect(payeeLabel(OWNER, { name: 'tolu.skr', genesis: true })).toBe('tolu.skr')
    expect(payeeLabel(OWNER, { name: null, genesis: true })).toBe('9X1m…QJen')
    expect(payeeLabel(OWNER, null)).toBe('9X1m…QJen')
  })
})
