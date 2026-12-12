// Runs when Android adds, resizes or refreshes the widget (every 30 min), even with the app closed.
// Redraws from the saved snapshot at once, then refreshes it from the public ledger if it can.
import type { WidgetTaskHandlerProps } from 'react-native-android-widget'

import { ledgerPath, snapshotFrom, widgetView, type WidgetSnapshot } from '@/core/widget'

import { API_URL } from '../config'
import { PaydayWidget, TOGGLE_PRIVACY } from './payday-widget'
import { loadHidden, loadSnapshot, saveHidden, saveSnapshot } from './store'

async function refresh(s: WidgetSnapshot): Promise<WidgetSnapshot> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 8_000)
  try {
    const res = await fetch(`${API_URL}${ledgerPath(s)}`, { signal: ctrl.signal })
    if (!res.ok) return s
    const next = snapshotFrom(s, await res.json(), Date.now())
    saveSnapshot(next)
    return next
  } catch {
    return s
  } finally {
    clearTimeout(t)
  }
}

export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  if (props.widgetAction === 'WIDGET_DELETED') return
  if (props.widgetAction === 'WIDGET_CLICK') {
    if (props.clickAction !== TOGGLE_PRIVACY) return
    const hidden = !loadHidden()
    saveHidden(hidden)
    props.renderWidget(<PaydayWidget view={widgetView(loadSnapshot(), Date.now(), hidden)} />)
    return
  }
  const saved = loadSnapshot()
  const hidden = loadHidden()
  props.renderWidget(<PaydayWidget view={widgetView(saved, Date.now(), hidden)} />)
  if (saved && props.widgetAction === 'WIDGET_UPDATE') {
    const fresh = await refresh(saved)
    props.renderWidget(<PaydayWidget view={widgetView(fresh, Date.now(), hidden)} />)
  }
}
