// Android only: lets the home-screen widget run Payday code in the background.
import { registerWidgetTaskHandler } from 'react-native-android-widget'

import { widgetTaskHandler } from './task-handler'

registerWidgetTaskHandler(widgetTaskHandler)
