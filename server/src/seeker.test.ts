import { describe, expect, it } from 'vitest'

import { makeSeekerLookup, noSeekerLookup, type SeekerSources } from './seeker'

const OWNER = '9X1mfkNLvYkFXx9J7BJgCMtQXBtdnrx56AwzE7ThQJen'

function fakes(over: Partial<SeekerSources> = {}) {
  const calls = { primary: 0, owned: 0, genesis: 0 }
  const src: SeekerSources = {
    primary: async () => (calls.primary++, 'tolu.skr'),
    owned: async () => (calls.owned++, ['tolu.skr']),
    genesis: async () => (calls.genesis++, true),
    ...over,
  }
  return { src, calls }
}

describe('Seeker lookup', () => {
  it('reads the primary .skr name and the Genesis Token', async () => {
    const { src, calls } = fakes()
    expect(await makeSeekerLookup(src)(OWNER)).toEqual({ name: 'tolu.skr', genesis: true })
    expect(calls.owned).toBe(0) // a primary name means no need to list every name
  })

  it('falls back to the only name the wallet owns', async () => {
    const { src } = fakes({ primary: async () => null, owned: async () => ['john.skr'] })
    expect((await makeSeekerLookup(src)(OWNER)).name).toBe('john.skr')
  })

  it('shows no name when the wallet owns several and chose none', async () => {
    const { src } = fakes({ primary: async () => null, owned: async () => ['a.skr', 'b.skr'] })
    expect((await makeSeekerLookup(src)(OWNER)).name).toBeNull()
  })

  it('caches per wallet so a busy payment page does not hammer the RPC', async () => {
    const { src, calls } = fakes()
    let t = 0
    const look = makeSeekerLookup(src, { now: () => t, ttlMs: 1000 })
    await look(OWNER)
    await look(OWNER)
    expect(calls.primary).toBe(1)
    t = 1001
    await look(OWNER)
    expect(calls.primary).toBe(2)
  })

  it('never throws: a failing RPC means no name and no badge, retried sooner', async () => {
    const boom = async () => {
      throw new Error('429')
    }
    let t = 0
    let fail = true
    const src: SeekerSources = { primary: async () => (fail ? boom() : 'tolu.skr'), owned: boom, genesis: async () => (fail ? boom() : true) }
    const look = makeSeekerLookup(src, { now: () => t, ttlMs: 60_000, failTtlMs: 1000 })
    expect(await look(OWNER)).toEqual({ name: null, genesis: false })
    fail = false
    t = 1001
    expect(await look(OWNER)).toEqual({ name: 'tolu.skr', genesis: true })
  })

  it('gives up on a slow RPC instead of holding the wallet up', async () => {
    const never = () => new Promise<never>(() => {})
    const look = makeSeekerLookup({ primary: never, owned: never, genesis: never }, { timeoutMs: 20 })
    const started = Date.now()
    expect(await look(OWNER)).toEqual({ name: null, genesis: false })
    expect(Date.now() - started).toBeLessThan(500)
  })

  it('a server without mainnet access names nobody', async () => expect(await noSeekerLookup(OWNER)).toEqual({ name: null, genesis: false }))
})
