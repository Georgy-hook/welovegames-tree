// node scripts/bench-layout.mjs <baseline checkout>
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'
import { distance2, minGap, neighbourhood } from '../src/tree/perches.js'

if (!process.argv[2]) throw new Error('Pass the baseline checkout as the first argument')
const { arrange: before } = await import(pathToFileURL(resolve(process.argv[2], 'src/tree/layout.js')))

function compare(items, spec, selected, legacy = false) {
  const model = legacy ? undefined : growth(spec)
  const a = before(items, spec.height, selected, model)
  const b = arrange(items, spec.height, selected, model)
  // Pre-limit builds used a different spacing rule and actively moved a
  // neighbour to reserve a hook on each page. Compare the same inventory,
  // then check today's spacing independently of those retired coordinates.
  const sameRules = !!a.alternative
  if (sameRules) {
    assert.deepEqual(b.positions, a.positions)
    assert.deepEqual(b.start, a.start)
    assert.equal(b.diameter, a.diameter)
  } else {
    assert.deepEqual(
      b.positions.map(({ item }) => item.id),
      a.positions.map(({ item }) => item.id),
    )
    assert.equal(!!b.start, !!a.start)
    const close = new Uint8Array(b.positions.length)
    for (let i = 0; i < b.positions.length; i++) {
      for (let j = 0; j < i; j++) {
        const d = distance2(b.positions[i].point, b.positions[j].point)
        assert.ok(d >= minGap(b.diameter) ** 2)
        if (d < neighbourhood(b.diameter) ** 2) {
          assert.ok(++close[i] <= 1)
          assert.ok(++close[j] <= 1)
        }
      }
    }
  }
  for (const point of [
    { x: 0.1, y: 0.17 },
    { x: 0.5, y: 0.55 },
    { x: 0.65, y: 0.87 },
  ]) {
    for (const allowed of [undefined, (p) => p.y >= 0.49, (p) => p.y <= 0.51, () => false]) {
      const hook = b.nearest(point, allowed)
      if (sameRules) assert.deepEqual(hook, a.nearest(point, allowed))
      else if (selected) assert.ok(hook && !b.blocked(hook))
    }
  }
  return a.positions.map(({ item, point: { x, y } }) => ({
    id: item.id,
    x,
    y,
    placedHeight: spec.height,
  }))
}

const stacked = (n) => Array.from({ length: n }, (_, id) => ({ id, x: 0.5, y: 0.55, placedHeight: 110 }))
for (const [seed, species] of [
  [6, 'spruce'],
  [30814134, 'fir'],
  [3, 'pine'],
  [0, 'fir'],
]) {
  const spec = { seed, species, height: 110 }
  for (const count of [3, 150, 500]) {
    const items = stacked(count)
    const saved = compare(items, spec, null)
    for (const height of [110, 150, 220, 440, 880, 1760, 9000]) {
      compare(saved, { ...spec, height }, saved[0])
      compare(items, { ...spec, height }, { id: 'new' })
      const mixed = saved.map((item, i) => ({
        ...item,
        placedHeight: [110, 150, 220, height][i % 4],
        x: i % 3 ? item.x : item.x + 1e-10,
      }))
      compare(mixed, { ...spec, height }, mixed[1])
    }
  }
}
compare(stacked(500), { height: 2100 }, { id: 26 }, true)
console.log('All layouts and placement previews passed.')

function measure(name, run) {
  const times = [[], []]
  const variants = [before, arrange]
  for (let i = -5; i < 21; i++) {
    for (const v of i % 2 ? [1, 0] : [0, 1]) {
      const t = performance.now()
      run(variants[v])
      if (i >= 0) times[v].push(performance.now() - t)
    }
  }
  const [a, b] = times.map((values) => values.sort((x, y) => x - y)[10])
  console.log(name, a.toFixed(3), '->', b.toFixed(3), 'ms median', (a / b).toFixed(2) + 'x')
}
for (const n of [10, 150, 500]) {
  const spec = { seed: 30814134, species: 'fir', height: 2100 }
  const tree = growth(spec)
  const items = stacked(n)
  const saved = compare(items, spec, null)
  measure(n + ' stacked', (fn) => fn(items, spec.height, null, tree))
  measure(n + ' saved', (fn) => fn(saved, spec.height, null, tree))
  measure(n + ' move', (fn) => fn(saved, spec.height, saved[1], tree))
  measure(n + ' growth', (fn) => fn(saved, 2400, null, growth({ ...spec, height: 2400 })))
}
