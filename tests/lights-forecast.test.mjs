import { test } from 'node:test'
import assert from 'node:assert/strict'
import { forecastLamps, projectLamps, trackLightMiss, HINT } from '../shared/lights.mjs'

test('one and two lamp previews agree with queued taps on both grids', () => {
  for (const size of [3, 4]) {
    const n = size * size
    for (const mask of [0, 0x5ba5, 0xeeee]) {
      const lamps = Object.freeze(Array.from({ length: n }, (_, i) => !!(mask & (1 << i))))
      const board = { size, lamps }
      for (let first = 0; first < n; first++) {
        const once = projectLamps(board, [first])
        for (let second = 0; second < n; second++) {
          const pair = first !== second && !once.every(Boolean)
          const expected = pair ? projectLamps(board, [first, second]) : once
          const plan = forecastLamps(lamps, size, first, second)
          assert.equal(plan.count, pair ? 2 : 1)
          assert.equal(plan.lit, expected.filter(Boolean).length)
          const result = plan.effects.map((effect, i) => {
            if (effect === 'same' || effect === null) {
              assert.equal(effect === 'same', once[i] !== lamps[i])
              return lamps[i]
            }
            return effect === 'on'
          })
          assert.deepEqual(result, expected)
        }
      }
    }
  }
})

test('a preview counts shared lamps once and never crosses a level boundary', () => {
  const dark = Array(9).fill(false)
  assert.equal(forecastLamps(dark, 3, null), null)
  assert.equal(forecastLamps(dark, 3, -1), null)
  assert.deepEqual(forecastLamps(dark, 3, 0, HINT), forecastLamps(dark, 3, 0))
  assert.deepEqual(forecastLamps(dark, 3, 0, 1), {
    count: 2,
    lit: 3,
    effects: ['same', 'same', 'on', 'on', 'on', null, null, null, null],
  })
  const last = projectLamps({ lamps: Array(9).fill(true), size: 3 }, [4])
  const result = forecastLamps(last, 3, 4, 8)
  assert.equal(result.count, 1)
  assert.equal(result.lit, 9)
})

test('mistake memory only marks confirmed taps from the same best board', () => {
  const start = {
    id: 42,
    level: 3,
    turn: 0,
    size: 4,
    lamps: Array(16).fill(false),
    distance: 4,
    canRestore: false,
  }
  const after = (before, cell) => ({
    ...before,
    turn: before.turn + 1,
    canRestore: true,
    distance: before.distance + 1,
    action: 'tap',
    lamps: projectLamps(before, [cell]),
  })
  const first = after(start, 15)
  const mark = trackLightMiss(null, start, 15, first)
  assert.equal(mark.cells, 1 << 15)
  assert.equal(trackLightMiss(null, start, 14, first), null)
  assert.equal(trackLightMiss(null, start, undefined, first), null)
  assert.equal(trackLightMiss(mark, first, 1, after(first, 1)), mark)
  const restored = { ...start, turn: 2, action: 'restore' }
  assert.equal(trackLightMiss(mark, first, 17, restored), mark)
  const second = after(restored, 0)
  const both = trackLightMiss(mark, restored, 0, second)
  assert.equal(both.cells, (1 << 15) | 1)
  assert.equal(trackLightMiss(both, restored, 0, { ...second, distance: 3 }), null)
  assert.equal(trackLightMiss(both, restored, 0, { ...second, blocked: true }), null)
  assert.equal(trackLightMiss(both, restored, 0, { ...second, id: 43 }), null)
  assert.equal(trackLightMiss(both, restored, 0, { ...second, level: 4 }), null)
})
