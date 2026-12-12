// The home-screen widget (Android). Brand green, the totals in big type. Tap the numbers to hide or
// show them (privacy); tap anywhere else to open Payday.
import { FlexWidget, TextWidget } from 'react-native-android-widget'

import type { WidgetView } from '@/core/widget'

export const TOGGLE_PRIVACY = 'TOGGLE_PRIVACY'

export function PaydayWidget({ view }: { view: WidgetView }) {
  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        backgroundGradient: { from: '#0E7A4E', to: '#063F28', orientation: 'TL_BR' },
        borderRadius: 24,
        flexDirection: 'column',
        height: 'match_parent',
        justifyContent: 'space-between',
        padding: 16,
        width: 'match_parent',
      }}>
      <TextWidget style={{ color: view.testMode ? '#F5B92E' : '#3BE89E', fontSize: 13, fontWeight: '700' }} text={view.title} />
      <FlexWidget clickAction={TOGGLE_PRIVACY} style={{ flexDirection: 'column' }}>
        <TextWidget maxLines={1} style={{ adjustsFontSizeToFit: true, color: '#FFFFFF', fontSize: 24, fontWeight: '800' }} text={view.invested} />
        <TextWidget maxLines={1} style={{ color: '#CDEFDF', fontSize: 14, fontWeight: '500' }} text={view.skipped} />
      </FlexWidget>
      <TextWidget maxLines={1} style={{ color: '#A7D8C1', fontSize: 12 }} text={view.footer} />
    </FlexWidget>
  )
}
