import { seats, distance2 } from '../src/tree/perches.js'
import { growth, projectBranch } from '../src/tree/growth.js'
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
        const distance = Math.hypot((x - p.x) * 0.8, y - p.y)
        assert.ok(distance / (diameter * 0.008) - 0.16 >= 0.7 - 1e-10)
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

test('A saved centre keeps its front bough when new whorls emerge and the camera changes', () => {
  const tree = { height: 110, seed: 4, species: 'spruce' }
  const first = arrange([], 110, { id: 1 }, growth(tree)).nearest({ x: 0.6, y: 0.38 })
  const save = [{ id: 1, x: first.x, y: first.y, placedHeight: 110 }]
  for (const height of [110, 120, 130, 220, 440, 880, 1760, 9000]) {
    const model = growth({ ...tree, height })
    const { positions, diameter } = arrange(save, height, null, model)
    const p = positions[0].point
    assert.equal(p.branchIndex, first.branchIndex)
    assert.equal(p.t, first.t)
    const branch = model.branches[p.branchIndex]
    assert.ok(branch.pitch > 1 && Math.cos(branch.yaw) > 0)
    const axis = projectBranch(branch, p.t * (1 + (0.5 * branch.needles) / branch.length))
    const offset = Math.hypot((p.x - axis.x) * 80, (p.y - axis.y) * 100 - diameter * 0.4 * p.scale)
    assert.ok(offset <= 0.4 * branch.needles + 1e-10)
    if (height === 110) assert.deepEqual(p, first)
  }
})

test('Even legacy stacks have a valid reachable replacement for every move', () => {
  for (const [seed, species, height, count] of [
    [6, 'spruce', 110, 500],
    [30814134, 'fir', 2500, 150],
    [3, 'pine', 440, 500],
  ]) {
    const items = bunch(count).map((item) => ({ ...item, y: 0.23 }))
    const model = growth({ seed, species, height })
    const index = Math.floor(count * 0.6)
    const before = arrange(items, height, null, model)
    const moving = arrange(items, height, items[index], model)
    assert.deepEqual(
      moving.positions,
      before.positions.filter(({ item }) => item.id !== index),
    )
    assert.deepEqual(moving.nearest(moving.start), moving.start)
    for (const page of [0, 1]) {
      const allowed = (p) => visiblePosition(p, 1.69, page, true).y === p.y
      const p = moving.nearest({ x: 0.5, y: page ? 0.87 : 0.17 }, allowed)
      assert.ok(allowed(p) || visiblePosition(p, 1.69, 1 - page, true).y === p.y)
      assert.ok(!moving.blocked(p))
      assert.deepEqual(moving.nearest(p, allowed), p)
      const next = items.slice()
      next[index] = { id: index, x: p.x, y: p.y, placedHeight: height }
      const saved = arrange(next, height, null, growth({ seed, species, height }))
      assert.deepEqual(saved.positions[index].point, p)
      for (let i = 0; i < count; i++) {
        const a = saved.positions[i].point
        assert.ok(a.scale >= 0.9 && a.scale <= 1)
        assert.ok(Math.abs(a.x - 0.5) <= reach(a.y))
        let close = 0
        for (let j = 0; j < count; j++) {
          if (j === i) continue
          const b = saved.positions[j].point
          const ratio = Math.hypot((a.x - b.x) * 0.8, a.y - b.y) / (saved.diameter * 0.008)
          assert.ok(ratio - 0.16 >= 0.7 - 1e-10)
          if (ratio < 1.45) close++
        }
        assert.ok(close <= 1)
      }
    }
  }
})

test('A full zoom page offers the other half without displacing existing ornaments on confirmation', () => {
  const tree = { height: 110, seed: 0, species: 'spruce' }
  const items = []
  let switched = false
  for (let id = 0; id < 18; id++) {
    const preview = arrange(items, 110, { id }, growth(tree))
    const p = preview.nearest({ x: 0.5, y: 0.23 }, (q) => q.y <= 0.51)
    if (p.y > 0.51) {
      switched = true
      const upper = seats(growth(tree), preview.diameter).filter((q) => q.y <= 0.51)
      assert.ok(upper.every(preview.blocked))
    }
    assert.ok(!preview.blocked(p))
    items.unshift({ id, x: p.x, y: p.y, placedHeight: 110 })
    const after = arrange(items, 110, null, growth(tree))
    assert.deepEqual(after.positions[0].point, p)
    assert.deepEqual(after.positions.slice(1), preview.positions)
  }
  assert.ok(switched)
})

test('Packing agrees with an exhaustive search after removing hooks across cell boundaries', () => {
  const model = growth({ seed: 725, species: 'pine', height: 880 })
  for (const n of [12, 150, 500]) {
    const items = bunch(n).map((item, i) => ({
      ...item,
      placedHeight: 880,
      x: 0.25 + (i % 9) / 16,
      y: 0.45 + ((i * 3) % 8) / 20,
    }))
    const { diameter, positions } = arrange(items, 880, null, model)
    let free = seats(model, diameter)
    const spacing = diameter * 0.008
    const paired = new Set()
    const nearby = new Map()
    const used = []
    for (const { item, point } of positions) {
      const target = anchor(item, 880)
      const best = free.reduce((a, b) => (distance2(a, target) <= distance2(b, target) ? a : b))
      assert.deepEqual(point, best)
      const close = (p) => distance2(best, p) < (spacing * 1.45) ** 2
      const other = used.find(close)
      if (other) {
        paired.add(other)
        paired.add(best)
      }
      used.push(best)
      free = free.filter((p) => {
        if (distance2(best, p) < (spacing * 0.86) ** 2) return false
        if (paired.has(nearby.get(p))) return false
        if (!close(p)) return true
        if (nearby.has(p) || other) return false
        nearby.set(p, best)
        return true
      })
    }
  }
})
