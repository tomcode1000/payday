// Runs the whole test suite and writes docs/assets/test-summary.json,
// which the README test badge reads. Exits non-zero if any test fails.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'

const tmp = 'docs/assets/.vitest-report.json'
mkdirSync('docs/assets', { recursive: true })
let failedRun = false
try {
  execFileSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--reporter=json', `--outputFile=${tmp}`], { stdio: 'inherit' })
} catch {
  failedRun = true
}
const r = JSON.parse(readFileSync(tmp, 'utf8'))
rmSync(tmp)
const byFile = r.testResults.map((f) => ({
  file: f.name.split('\\').join('/').replace(/^.*?\/(src|server|eval)\//, '$1/'),
  tests: f.assertionResults.length,
  passed: f.assertionResults.filter((a) => a.status === 'passed').length,
}))
const summary = {
  generatedAt: new Date().toISOString(),
  tests: r.numTotalTests,
  passed: r.numPassedTests,
  failed: r.numFailedTests,
  files: r.numTotalTestSuites ? byFile.length : 0,
  badge: `${r.numPassedTests} passing`,
  byFile: byFile.sort((a, b) => a.file.localeCompare(b.file)),
}
writeFileSync('docs/assets/test-summary.json', JSON.stringify(summary, null, 2) + '\n')
console.log(`test-summary: ${summary.passed}/${summary.tests} passed in ${summary.files} files`)
if (failedRun || summary.failed > 0) process.exit(1)
