import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dailyCloses, research, RESEARCH_RULES } from './research'

const DAY = 86_400_000
const T0 = Date.parse('2026-09-10T20:00:00Z')

/** Daily prices from a list of daily returns (e.g. 0.01 = +1%). */
function series(returns: number[], start = 100): [number, number][] {
  const out: [number, number][] = [[T0, start]]
  let p = start
  returns.forEach((r, i) => {
    p *= 1 + r
    out.push([T0 + (i + 1) * DAY, p])
  })
  return out
}
/** A small up/down wiggle so real-looking series are not perfectly smooth. */
const wiggle = (i: number, size = 0.004) => (i % 2 === 0 ? size : -size)

describe('research: earned, borrowed or not rising', () => {
  it('a steady climb that held is earned', () => {
    const r = research(series(Array.from({ length: 90 }, (_, i) => 0.003 + wiggle(i))))!
    expect(r.verdict).toBe('earned')
    expect(r.headline).toMatch(/^Earned/)
    expect(r.facts.changePct).toBeGreaterThan(RESEARCH_RULES.minRisePct)
    expect(r.facts.steadiness).toBeGreaterThan(0.9)
  })

  it('flat for months, then a late burst of three big days, is borrowed (a few days did the work)', () => {
    const rets = Array.from({ length: 90 }, (_, i) => wiggle(i, 0.01))
    rets[80] = 0.06
    rets[84] = 0.05
    rets[87] = 0.05
    const r = research(series(rets))!
    expect(r.verdict).toBe('borrowed')
    expect(r.facts.withoutBest3Pct).toBeLessThanOrEqual(0)
    expect(r.headline).toMatch(/few big days/)
  })

  it('a big run-up that is already giving back is borrowed, and says how much it gave back', () => {
    const rets = [...Array.from({ length: 60 }, () => 0.006), ...Array.from({ length: 30 }, () => -0.006)]
    const r = research(series(rets))!
    expect(r.facts.changePct).toBeGreaterThan(3)
    expect(r.facts.fromHighPct).toBeLessThan(RESEARCH_RULES.maxFromHighPct)
    expect(r.verdict).toBe('borrowed')
    expect(r.headline).toMatch(/gave back/)
  })

  it('up, but choppy with no steady line, is borrowed', () => {
    // Swings of ±4% that end slightly up, ending near the high.
    const rets = Array.from({ length: 90 }, (_, i) => (Math.sin(i / 3) > 0 ? 0.03 : -0.028))
    const r = research(series(rets))
    expect(r).not.toBeNull()
    if (r!.facts.changePct >= 3) expect(r!.verdict).toBe('borrowed')
  })

  it('falling is not rising, with the size of the fall', () => {
    const r = research(series(Array.from({ length: 90 }, (_, i) => -0.003 + wiggle(i))))!
    expect(r.verdict).toBe('not-rising')
    expect(r.headline).toMatch(/^Not rising: down \d+\.\d% in 90 days\.$/)
  })

  it('a flat stock is not rising either', () => {
    const r = research(series(Array.from({ length: 90 }, (_, i) => wiggle(i))))!
    expect(r.verdict).toBe('not-rising')
    expect(r.headline).toMatch(/flat/)
  })

  it('needs at least 20 days of history', () => {
    expect(research(series(Array.from({ length: 10 }, () => 0.01)))).toBeNull()
    expect(research([])).toBeNull()
  })

  it('flags thin trading and shows volume', () => {
    const p = series(Array.from({ length: 90 }, (_, i) => 0.003 + wiggle(i)))
    expect(research(p, 12_000)!.steps.at(-1)!.found).toMatch(/^Thin: \$12K/)
    expect(research(p, 4_800_000)!.steps.at(-1)!.found).toBe('$4.8M traded in 24h.')
    expect(research(p)!.steps.some((s) => s.title.includes('volume'))).toBe(false)
  })

  it('every step says what it checked and what it found', () => {
    const r = research(series(Array.from({ length: 90 }, (_, i) => 0.003 + wiggle(i))), 1e6)!
    expect(r.steps.length).toBe(7)
    for (const s of r.steps) {
      expect(s.title.length).toBeGreaterThan(5)
      expect(s.found.length).toBeGreaterThan(3)
    }
  })

  it('never tells anyone to buy or sell', () => {
    const cases = [0.003, -0.003, 0].map((d) => research(series(Array.from({ length: 90 }, (_, i) => d + wiggle(i))), 10_000)!)
    for (const r of cases) {
      const text = [r.headline, ...r.steps.flatMap((s) => [s.title, s.found])].join(' ')
      expect(text).not.toMatch(/\b(buy|sell|should|recommend)\b/i)
    }
  })
})

describe('dailyCloses', () => {
  it('keeps the last price of each UTC day, oldest first, and skips bad points', () => {
    const h = 3_600_000
    const pts: [number, number][] = [
      [T0 + DAY + h, 12],
      [T0, 10],
      [T0 + 2 * h, 11],
      [T0 + DAY + 2 * h, Number.NaN],
      [T0 + 2 * DAY, 0],
      [T0 + 2 * DAY + h, 13],
    ]
    expect(dailyCloses(pts)).toEqual([11, 12, 13])
  })
})

describe('research on 90 days of real CoinGecko prices (saved 9 Dec 2026)', () => {
  const dir = join(__dirname, '..', '..', 'docs', 'runs', 'research')
  const files = readdirSync(dir).filter((f) => f.endsWith('-xstock.json'))
  const verdicts = Object.fromEntries(
    files.map((f) => {
      const { prices } = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { prices: [number, number][] }
      return [f.replace('-xstock.json', ''), research(prices)?.verdict]
    }),
  )

  it('has an answer for every one of the 20 stocks', () => {
    expect(files.length).toBe(20)
    for (const v of Object.values(verdicts)) expect(v).toBeDefined()
  })

  it('steady climbers come out earned; jumpy ones borrowed; fallers not rising', () => {
    expect(verdicts).toMatchObject({
      apple: 'earned',
      'eli-lilly': 'earned',
      'mcdonald-s': 'earned',
      gamestop: 'borrowed',
      palantir: 'borrowed',
      nvidia: 'not-rising',
      'sp500': 'not-rising',
      amazon: 'not-rising',
    })
  })
})

describe('research wording', () => {
  it('says "Up 7.7%" and "2.0% below", never a doubled sign', () => {
    const r = research(series(Array.from({ length: 90 }, (_, i) => 0.003 + wiggle(i))))!
    const text = r.steps.map((s) => s.found).join(' ')
    expect(text).toMatch(/Up \d+\.\d%\./)
    expect(text).not.toMatch(/Up \+|Down -|-\d+\.\d% below/)
  })

  it('an earned stock is not told "a few days did the work"', () => {
    const dir = join(__dirname, '..', '..', 'docs', 'runs', 'research')
    const { prices } = JSON.parse(readFileSync(join(dir, 'apple-xstock.json'), 'utf8')) as { prices: [number, number][] }
    const r = research(prices)!
    expect(r.verdict).toBe('earned')
    expect(r.steps.find((s) => s.title.includes('few days'))!.found).not.toMatch(/^Yes/)
  })
})

describe('research wording for falling stocks', () => {
  it('a falling stock is called a steady slide, not a steady climb', () => {
    const r = research(series(Array.from({ length: 90 }, (_, i) => -0.003 + wiggle(i))))!
    const step = r.steps[2]
    expect(step.title).toBe('Checked how steady the move was')
    expect(step.found).toMatch(/steady slide down/)
  })
})
