// Runs eas-cli with EXPO_TOKEN read from .env.local (git-ignored).
// Usage: npm run eas -- build --profile development --platform android
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const env = { ...process.env }
if (!env.EXPO_TOKEN && existsSync('.env.local')) {
  const line = readFileSync('.env.local', 'utf8').split(/\r?\n/).find((l) => l.startsWith('EXPO_TOKEN='))
  const token = line?.slice('EXPO_TOKEN='.length).trim().replace(/^"|"$/g, '')
  if (token) env.EXPO_TOKEN = token
}
if (!env.EXPO_TOKEN) console.warn('No EXPO_TOKEN found in env or .env.local')
const r = spawnSync('npx', ['--yes', 'eas-cli@latest', ...process.argv.slice(2)], { stdio: 'inherit', env, shell: true })
process.exit(r.status ?? 1)
