// Compare two already-built checkouts on the same machine. Each trial uses a
// fresh Chromium and in-memory server. Swap the order to balance warm-up costs.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const [previous, runs = '5', ...only] = process.argv.slice(2)
const cases = {
  narrow: ['--motion'],
  desktop: ['--desktop', '--motion'],
  less: [],
  'desktop-less': ['--desktop'],
  flat: ['--no-webgl', '--motion'],
  warm: ['--motion', '--return'],
}
const pairs = Number(runs)
if (
  !previous ||
  !Number.isSafeInteger(pairs) ||
  pairs < 1 ||
  only.some((key) => !Object.hasOwn(cases, key))
)
  throw new Error(
    'Usage: node scripts/bench-compare.mjs ../before [pairs] [' + Object.keys(cases).join(' | ') + ']',
  )

const runner = fileURLToPath(new URL('./bench-web.mjs', import.meta.url))
const roots = { before: resolve(previous), after: resolve('.') }
function sample(root, options) {
  const output = execFileSync(process.execPath, [runner, root, '1', root, ...options], {
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const line = output.split(/\r?\n/).find((s) => s.startsWith('median '))
  if (!line) throw new Error('No benchmark result for ' + root)
  return JSON.parse(line.slice(7))
}

function medians(records) {
  const result = {}
  for (const key of Object.keys(records[0])) {
    const values = records.map((r) => r[key]).sort((a, b) => a - b)
    const middle = Math.floor(values.length / 2)
    result[key] = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2
  }
  return result
}

for (const [name, options] of Object.entries(cases)) {
  if (only.length && !only.includes(name)) continue
  const records = { before: [], after: [] }
  for (let i = 0; i < pairs; i++) {
    for (const key of i % 2 ? ['after', 'before'] : ['before', 'after']) {
      const row = sample(roots[key], options)
      records[key].push(row)
      console.log(name, i + 1, key, JSON.stringify(row))
    }
  }
  console.log(
    'median',
    name,
    JSON.stringify({ before: medians(records.before), after: medians(records.after) }),
  )
}
