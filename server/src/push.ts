// Expo push notifications. The "payday" category carries the Invest buttons
// the app registers (Save 10% / Save 20% / Not now).

import { fromBaseUnits } from '../../src/core/money'
import type { Fetch } from './coingecko'

export interface PushMessage {
  to: string
  title: string
  body: string
  data: Record<string, unknown>
  categoryId?: string
  channelId?: string
  priority?: 'default' | 'normal' | 'high'
  sound?: 'default' | null
}

export function paymentPush(opts: {
  pushToken: string
  amount: bigint
  decimals: number
  saveAmount: bigint
  percentBps: number
  signature: string
  cluster: string
  localText?: string
  /** The stock the user invests in, e.g. "SP500 xStock"; "stocks" if unknown. */
  stockName?: string
}): PushMessage {
  const got = fromBaseUnits(opts.amount, opts.decimals)
  const save = fromBaseUnits(opts.saveAmount, opts.decimals)
  const pct = opts.percentBps / 100
  return {
    to: opts.pushToken,
    title: `You got paid $${got}${opts.localText ? ` (${opts.localText})` : ''}`,
    body: `Invest ${pct}% ($${save}) in ${opts.stockName || 'stocks'}? Payday checks the price first.`,
    data: { kind: 'payment', signature: opts.signature, amount: opts.amount.toString(), save: opts.saveAmount.toString(), cluster: opts.cluster },
    categoryId: 'payday',
    channelId: 'payments',
    priority: 'high',
    sound: 'default',
  }
}

/** v2: the payment came through the Payday link and was invested on the way in. Nothing to tap. */
export function autoInvestPush(opts: {
  pushToken: string
  total: bigint
  invest: bigint
  stockName: string
  signature: string
  cluster: string
  localText?: string
  /** The token the client paid with, when it was not USDC. */
  paidWith?: string
}): PushMessage {
  const got = fromBaseUnits(opts.total, 6)
  const inv = fromBaseUnits(opts.invest, 6)
  const via = opts.paidWith ? `Your client paid in ${opts.paidWith}. ` : ''
  return {
    to: opts.pushToken,
    title: `You got paid $${got}${opts.localText ? ` (${opts.localText})` : ''}`,
    body: `${via}$${inv} went into ${opts.stockName} on the way in, at a fair price. Nothing to do.`,
    data: { kind: 'autoinvest', signature: opts.signature, amount: opts.total.toString(), invest: opts.invest.toString(), cluster: opts.cluster },
    channelId: 'payments',
    priority: 'high',
    sound: 'default',
  }
}

export function isExpoPushToken(t: string): boolean {
  return /^Expo(nent)?PushToken\[[^\]]+\]$/.test(t)
}

export class Pusher {
  constructor(
    private readonly f: Fetch = fetch,
    private readonly url = 'https://exp.host/--/api/v2/push/send',
  ) {}

  async send(msg: PushMessage): Promise<{ ok: boolean; error?: string }> {
    if (!isExpoPushToken(msg.to)) return { ok: false, error: 'Not an Expo push token' }
    const res = await this.f(this.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(msg),
    })
    const body = (await res.json().catch(() => ({}))) as { data?: { status?: string; message?: string } }
    if (!res.ok || body.data?.status === 'error') return { ok: false, error: body.data?.message ?? `HTTP ${res.status}` }
    return { ok: true }
  }
}
