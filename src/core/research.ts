// Stock research: reads CoinGecko price history and says whether a stock's recent rise looks
// "earned" (a steady climb that held) or "borrowed" (a few big days, choppy, or already giving back).
// Facts only, from public prices. It describes what already happened; it does not say what to buy.

export type ResearchVerdict = 'earned' | 'borrowed' | 'not-rising'

export interface ResearchStep {
  /** What was checked, e.g. "Measured the 90-day move". */
  title: string
  /** What it found, in plain words. */
  found: string
}

export interface Research {
  verdict: ResearchVerdict
  /** One line for the card, e.g. "Earned: a steady climb that held." */
  headline: string
  /** The checks, in the order they ran. */
  steps: ResearchStep[]
  facts: {
    days: number
    changePct: number
    upWeeks: number
    weeks: number
    /** How well the price follows one steady line, 0 to 1 (R² of log price over time). */
    steadiness: number
    /** % change over the window if its 3 best days had been flat days. */
    withoutBest3Pct: number
    fromHighPct: number
    worstDayPct: number
    /** Typical daily move (standard deviation of daily returns), in %. */
    dailySwingPct: number
    volume24hUsd: number | null
  }
}

/** Rules, kept together so tests and the eval read the same numbers. */
export const RESEARCH_RULES = {
  /** Below this 90-day gain there is no rise to judge. */
  minRisePct: 3,
  /** A steady climb follows one line at least this well. */
  minSteadiness: 0.5,
  /** ...rises in at least this share of weeks... */
  minUpWeekShare: 0.55,
  /** ...and is not more than this far below its high. */
  maxFromHighPct: -8,
  /** Less than this traded in 24h is thin: the price can jump. */
  thinVolumeUsd: 50_000,
  /** Fewer daily points than this is too little history. */
  minDays: 20,
} as const

/** One closing price per UTC day (the last point of each day), oldest first. */
export function dailyCloses(prices: [number, number][]): number[] {
  const byDay = new Map<number, number>()
  for (const [t, v] of [...prices].sort((a, b) => a[0] - b[0])) {
    if (Number.isFinite(t) && Number.isFinite(v) && v > 0) byDay.set(Math.floor(t / 86_400_000), v)
  }
  return [...byDay.keys()].sort((a, b) => a - b).map((k) => byDay.get(k)!)
}

const pctOf = (ratio: number) => (ratio - 1) * 100
const fmt = (n: number, digits = 1) => `${n > 0 ? '+' : ''}${n.toFixed(digits)}%`
const money = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}K` : `$${Math.round(n)}`)

function steadinessOf(closes: number[]): number {
  const n = closes.length
  const ys = closes.map(Math.log)
  const mx = (n - 1) / 2
  const my = ys.reduce((a, b) => a + b, 0) / n
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (let i = 0; i < n; i++) {
    sxy += (i - mx) * (ys[i] - my)
    sxx += (i - mx) ** 2
    syy += (ys[i] - my) ** 2
  }
  return syy === 0 || sxx === 0 ? 0 : (sxy * sxy) / (sxx * syy)
}

/**
 * Research a stock from its CoinGecko price history (hourly or daily points) and 24h volume.
 * Returns null when there is too little history to say anything.
 */
export function research(prices: [number, number][], volume24hUsd: number | null = null): Research | null {
  const R = RESEARCH_RULES
  const c = dailyCloses(prices)
  if (c.length < R.minDays) return null

  const days = c.length - 1
  const rets = c.slice(1).map((v, i) => v / c[i])
  const logs = rets.map(Math.log)
  const total = Math.log(c[c.length - 1] / c[0])
  const changePct = pctOf(Math.exp(total))
  const best3 = [...logs].sort((a, b) => b - a).slice(0, 3).filter((x) => x > 0).reduce((a, b) => a + b, 0)
  const withoutBest3Pct = pctOf(Math.exp(total - best3))
  const weekly: number[] = []
  for (let i = 7; i < c.length; i += 7) weekly.push(c[i] / c[i - 7])
  const upWeeks = weekly.filter((w) => w > 1).length
  const weeks = weekly.length
  const steadiness = steadinessOf(c)
  const fromHighPct = pctOf(c[c.length - 1] / Math.max(...c))
  const worstDayPct = pctOf(Math.min(...rets))
  const mean = logs.reduce((a, b) => a + b, 0) / logs.length
  const dailySwingPct = Math.sqrt(logs.reduce((a, b) => a + (b - mean) ** 2, 0) / logs.length) * 100

  const rising = changePct >= R.minRisePct
  const steady = steadiness >= R.minSteadiness
  const upMost = weeks > 0 && upWeeks / weeks >= R.minUpWeekShare
  const held = fromHighPct >= R.maxFromHighPct
  const verdict: ResearchVerdict = !rising ? 'not-rising' : steady && upMost && held ? 'earned' : 'borrowed'

  const steps: ResearchStep[] = [
    { title: `Read ${days} days of CoinGecko prices`, found: `${c.length} daily closes.` },
    {
      title: `Measured the ${days}-day move`,
      found: rising ? `Up ${changePct.toFixed(1)}%.` : changePct <= -R.minRisePct ? `Down ${Math.abs(changePct).toFixed(1)}%. No rise to judge.` : `Flat (${fmt(changePct)}). No rise to judge.`,
    },
    {
      title: rising ? 'Checked how steady the climb was' : 'Checked how steady the move was',
      found: `${upWeeks} of ${weeks} weeks closed higher. ${
        !steady ? 'Choppy: up and down, with no steady line.' : rising ? 'A steady climb.' : changePct <= -R.minRisePct ? 'A steady slide down.' : 'No clear direction.'
      }`,
    },
    {
      title: 'Checked if a few days did the work',
      found:
        verdict === 'borrowed' && withoutBest3Pct <= 0
          ? `Yes. Without its 3 best days it would be ${fmt(withoutBest3Pct)}.`
          : `Without its 3 best days: ${fmt(withoutBest3Pct)}.`,
    },
    {
      title: 'Checked what it gave back',
      found: fromHighPct > -1 ? 'At or near its high.' : `${Math.abs(fromHighPct).toFixed(1)}% below its ${days}-day high.`,
    },
    {
      title: 'Checked the risk',
      found: `Worst day ${fmt(worstDayPct)}. A typical day moves about ${dailySwingPct.toFixed(1)}%.`,
    },
  ]
  if (volume24hUsd != null) {
    steps.push({
      title: 'Checked trading volume',
      found: volume24hUsd < R.thinVolumeUsd ? `Thin: ${money(volume24hUsd)} traded in 24h. The price can jump.` : `${money(volume24hUsd)} traded in 24h.`,
    })
  }

  let headline: string
  if (verdict === 'earned') headline = 'Earned: a steady climb that held.'
  else if (verdict === 'not-rising') headline = changePct <= -R.minRisePct ? `Not rising: down ${Math.abs(changePct).toFixed(1)}% in ${days} days.` : `Not rising: flat over ${days} days.`
  else if (!held) headline = `Borrowed: it already gave back ${Math.abs(fromHighPct).toFixed(1)}% from its high.`
  else if (withoutBest3Pct <= 0) headline = 'Borrowed: a few big days did most of the work.'
  else headline = 'Borrowed: up, but choppy, with no steady climb.'

  return {
    verdict,
    headline,
    steps,
    facts: { days, changePct, upWeeks, weeks, steadiness, withoutBest3Pct, fromHighPct, worstDayPct, dailySwingPct, volume24hUsd },
  }
}
