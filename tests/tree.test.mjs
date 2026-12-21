import { test } from 'node:test'
import assert from 'node:assert/strict'
import { growth, tiers } from '../src/tree/growth.js'

const base = { seed: 436732, species: 'fir', height: 110, color: 'green' }

test('The same seed recreates the same tree. Changing its dye leaves all branches in place', () => {
  const tree = growth(base)
  assert.deepEqual(tree, growth(base))
  assert.notDeepEqual(tree, growth({ ...base, seed: 1 }))
  const hybrid = growth({ ...base, color: 'blue', secondary: 'violet' })
  assert.deepEqual(new Set(hybrid.branches.map((b) => b.tint)), new Set(['blue', 'violet']))
  const shape = ({ branches }) => branches.map(({ tint, ...branch }) => branch)
  assert.deepEqual(shape(tree), shape(hybrid))
  assert.deepEqual(tree.bulbs, hybrid.bulbs)
})

test('Growth keeps every existing whorl and its azimuths and lengthens lateral branches', () => {
  for (const species of ['fir', 'spruce', 'pine']) {
    let previous = []
    for (const height of [110, 120, 130, 140, 200, 500, 1100, 1760, 10000]) {
      const current = growth({ ...base, species, height }).branches.filter((b) => b.pitch > 1)
      assert.ok(current.length >= previous.length)
      previous.forEach(({ i, yaw, length }, index) => {
        assert.equal(current[index].i, i)
        assert.equal(current[index].yaw, yaw)
        assert.ok(current[index].length > length)
      })
      previous = current
    }
  }
})

test('Large trees fit EZ Tree’s 16-bit indices and bound the number of lights', () => {
  assert.equal(tiers(110), 8)
  assert.equal(tiers(220), 13)
  assert.equal(tiers(Number.MAX_SAFE_INTEGER), 28)
  for (const species of ['fir', 'spruce', 'pine']) {
    const { branches, bulbs } = growth({ ...base, species, height: Number.MAX_SAFE_INTEGER })
    assert.ok(branches.length * 16 * 8 < 65536)
    assert.ok(bulbs.length < 110)
    assert.ok(bulbs.every(({ x, y }) => x > 0 && x < 100 && y > 0 && y < 100))
  }
})
