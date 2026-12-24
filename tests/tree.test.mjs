import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stages, stageFor, crowns, crownFor } from '../src/tree/stages.js'
import { growth, tiers, projectBranch } from '../src/tree/growth.js'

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

test('Stage thresholds are inclusive, and the final stage has no fictitious goal', () => {
  assert.deepEqual(
    stages.map((s) => s.from),
    [110, 150, 220, 440, 880, 1760],
  )
  stages.forEach(({ from }, index) => {
    assert.equal(stageFor(from - 1).index, Math.max(0, index - 1))
    assert.deepEqual(stageFor(from), { index, from, next: stages[index + 1]?.from ?? null })
  })
  assert.equal(stageFor(Number.MAX_SAFE_INTEGER).next, null)
})

const seeds = crowns.map((crown, index) => {
  if (index >= 4) return { seed: index + 10, crown: crown.id }
  const seed = Array.from({ length: 20 }, (_, i) => i + 1).find((seed) => crownFor({ seed }) === crown)
  assert.ok(seed)
  return { seed }
})

test('All species express the seed silhouette and broaden as they mature', () => {
  for (const species of ['fir', 'spruce', 'pine']) {
    const widths = {}
    for (const identity of seeds) {
      const tree = { ...base, species, ...identity }
      const mature = { ...tree, height: 1760, color: 'blue', secondary: 'violet' }
      assert.equal(crownFor(tree), crownFor(mature))
      const reach = (model, tier) => {
        const boughs = model.branches.filter((b) => b.i === tier && b.pitch > 1)
        return boughs.reduce((sum, b) => sum + b.length * Math.sin(b.pitch), 0) / boughs.length
      }
      const grown = growth(mature)
      assert.ok(reach(grown, 0) > 1.5 * reach(growth(tree), 0))
      widths[crownFor(tree).id] = [reach(grown, 0), reach(grown, 14)]
    }
    const { spire, classic, bell, oval } = widths
    assert.ok(spire[0] < classic[0] * 0.85)
    assert.ok(bell[1] < classic[1] * 0.85)
    assert.ok(oval[1] > classic[1] * 1.3)
  }
})

test('Existing boughs move continuously across every new whorl', () => {
  for (const identity of seeds) {
    for (let n = 9; n <= 28; n++) {
      const height = 110 * 2 ** ((n - 8) / 5)
      assert.equal(tiers(height), n)
      const before = growth({ ...base, ...identity, height: height - 1e-6 })
      const after = growth({ ...base, ...identity, height })
      assert.equal(after.branches.length - before.branches.length, after.profile.count + 1)
      before.branches.slice(0, -1).forEach((b, j) => {
        const next = after.branches[j]
        assert.equal(next.yaw, b.yaw)
        assert.equal(next.pitch, b.pitch)
        assert.equal(next.needles, b.needles)
        assert.ok(Math.abs(next.length - b.length) < 1e-5)
        assert.ok(Math.abs(next.origin - b.origin) < 1e-5)
      })
    }
  }
})

test('Lights stay on front-facing boughs and have space in the camera projection', () => {
  for (const species of ['fir', 'spruce', 'pine']) {
    for (const identity of seeds) {
      const mounts = new Map()
      for (const { from: height } of stages) {
        const { bulbs, branches } = growth({ ...base, ...identity, height, species })
        assert.ok(bulbs.length > 10 && bulbs.length < 110)
        bulbs.forEach(({ branch, fraction, x, y }, index) => {
          const b = branches[branch]
          assert.ok(Math.cos(b.yaw) > 0 && b.pitch > 1 && fraction > 0 && fraction <= 1)
          if (mounts.has(branch)) assert.equal(fraction, mounts.get(branch))
          mounts.set(branch, fraction)
          const projected = projectBranch(b, fraction)
          assert.equal(x, projected.x * 100)
          assert.equal(y, projected.y * 100)
          for (const other of bulbs.slice(0, index)) {
            assert.ok(Math.hypot((x - other.x) * 0.8, y - other.y) >= 4.2)
          }
        })
      }
    }
  }
})
