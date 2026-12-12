// Save the snapshot and redraw every Payday widget on the home screen.
import { requestWidgetUpdate } from 'react-native-android-widget'

import { widgetView, type WidgetSnapshot } from '@/core/widget'

import { PaydayWidget } from './payday-widget'
import { loadHidden, saveSnapshot } from './store'

export const WIDGET_NAME = 'Payday'

export async function syncWidget(s: WidgetSnapshot | null) {
  saveSnapshot(s)
  await requestWidgetUpdate({
    widgetName: WIDGET_NAME,
    renderWidget: () => <PaydayWidget view={widgetView(s, Date.now(), loadHidden())} />,
    widgetNotFound: () => {},
  }).catch(() => {})
}
