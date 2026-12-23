import { test } from 'node:test'
import assert from 'node:assert/strict'
import { growth } from '../src/tree/growth.js'
import { arrange, arrangeView } from '../src/tree/layout.js'
import { seats, nearbySeats, distance2, clearance } from '../src/tree/perches.js'

test('local searches preserve the full set and order of depth winners within range', () => {
  for (const species of ['pine', 'spruce', 'fir']) {
    const model = growth({ species, seed: 30814134, height: 4410 })
    for (const diameter of [0.25, 2.98, 10]) {
      const all = seats(model, diameter)
      for (const target of [all[0], all[Math.floor(all.length / 2)], all.at(-1)]) {
        const within = (p) => distance2(p, target) <= 0.05 ** 2
        assert.deepEqual(nearbySeats(model, diameter, target, 0.05).filter(within), all.filter(within))
      }
    }
  }
})

test('view positions and item identities match interactive placement through repairs and growth', () => {
  const tree = { seed: 30814134, species: 'fir', height: 3960 }
  const hooks = seats(growth(tree), 3)
  const items = []
  const clear = clearance(items, 0.024 ** 2, 0.035 ** 2)
  for (const { x, y } of hooks) {
    if (clear({ x, y })) items.push({ id: items.length, x, y, placedHeight: tree.height })
    if (items.length === 150) break
  }
  assert.equal(items.length, 150)
  function check(input, model) {
    const { diameter, positions } = arrange(input, model.height, null, model)
    const view = arrangeView(input, model)
    assert.deepEqual(view, { diameter, positions })
    for (let i = 0; i < positions.length; i++) assert.equal(view.positions[i].item, positions[i].item)
  }
  for (const height of [3960, 4110, 9110]) {
    const model = growth({ ...tree, height })
    check([], model)
    check([{ id: -1, x: null }, ...items.slice(0, 130)], model)
    for (const count of [0, 1, 2, 4, 20]) {
      const stacked = items.map((item, i) => (i < count ? { ...items.at(-1), id: i } : item))
      check(stacked, model)
    }
  }
})
