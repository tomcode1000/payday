const { getDefaultConfig } = require('expo/metro-config')
const { withUniwindConfig } = require('uniwind/metro') // make sure this import exists
const path = require('path')

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

// Apply uniwind modifications before exporting
const uniwindConfig = withUniwindConfig(config, {
  // relative path to your global.css file
  cssEntryFile: './src/global.css',
  // optional: path to typings
  dtsFile: './src/uniwind-types.d.ts',
})

// Cache transforms per project; the machine-wide Metro cache can serve stale transforms from other projects.
uniwindConfig.cacheStores = ({ FileStore }) => [
  new FileStore({ root: path.join(__dirname, 'node_modules', '.cache', 'metro') }),
]

// Web preview (design checks in the browser): swap native-only modules for no-op shims.
const WEB_SHIMS = new Set(['react-native-quick-crypto', 'react-native-quick-base64'])
const upstreamResolve = uniwindConfig.resolver.resolveRequest
uniwindConfig.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && WEB_SHIMS.has(moduleName)) {
    return { type: 'sourceFile', filePath: path.join(__dirname, 'web-shims', 'empty.js') }
  }
  return (upstreamResolve ?? context.resolveRequest)(context, moduleName, platform)
}

module.exports = uniwindConfig
