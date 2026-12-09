// Web and iOS have no Payday widget: keep the snapshot only.
import type { WidgetSnapshot } from '@/core/widget'

import { saveSnapshot } from './store'

export const WIDGET_NAME = 'Payday'

export async function syncWidget(s: WidgetSnapshot | null) {
  saveSnapshot(s)
}
