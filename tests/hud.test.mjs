import { test } from 'node:test'
import assert from 'node:assert/strict'
import { arrange, visiblePosition } from '../src/tree/layout.js'
import { reach, anchor } from '../src/tree/attachments.js'

const bunch = (n) => Array.from({ length: n }, (_, id) => ({ id, x: 0.5, y: 0.55, placedHeight: 110 }))
test('Stacked toys remain individually reachable on both full trees without edits to saves', () => {
  for (const size of [4, 150, 500]) {
    const items = bunch(size)
    const { positions, diameter } = arrange(items, 2100)
    assert.deepEqual(items, bunch(size))
    assert.equal(positions.length, size)
    assert.deepEqual(positions[0].point, anchor(items[0], 2100))
    for (let i = 0; i < positions.length; i++) {
      const { x, y } = positions[i].point
      assert.ok(y >= 0.17 && y <= 0.87 && Math.abs(0.5 - x) <= reach(y))
      for (let j = 0; j < i; j++) {
        const p = positions[j].point
        assert.ok(Math.hypot((x - p.x) * 0.8, y - p.y) >= diameter * 0.00799)
      }
    }
  }
})
test('Starting a move leaves the previously displayed neighbours in place', () => {
  const items = bunch(30)
  const { positions } = arrange(items, 110)
  for (const i of [0, 5, 21]) {
    const moving = arrange(items, 110, items[i])
    assert.deepEqual(moving.start, positions[i].point)
    assert.deepEqual(
      moving.positions,
      positions.filter((p) => p.item.id !== i),
    )
    assert.deepEqual(moving.nearest(moving.start), moving.start)
  }
})
test('Preview and submitted branch stay in the camera page even at maximum zoom', () => {
  const moving = arrange(bunch(70), 110, { id: 'new' })
  for (const page of [0, 1]) {
    for (const size of [1.01, 1.45, 1.69]) {
      const visible = (p) => visiblePosition(p, size, page, true)
      for (const x of [0, 0.5, 1])
        for (const y of [0, 0.17, 0.55, 0.87, 1]) {
          const point = moving.nearest(visible({ x, y }), (p) => visible(p).y === p.y)
          assert.deepEqual(point, visible(point))
          assert.ok(Math.abs(point.x - 0.5) <= reach(point.y) + 1e-10)
          const projected = 0.983 - size + page * (size - 0.965) + size * point.y
          assert.ok(projected >= 0.06 && projected <= 0.94)
        }
    }
  }
})
