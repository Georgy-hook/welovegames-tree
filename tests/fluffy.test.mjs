import { test } from 'node:test'
import assert from 'node:assert/strict'
import { growth, branchCapacity } from '../src/tree/growth.js'
import { growthScale, stages, crownFor } from '../src/tree/stages.js'
import { growthTargets } from '../src/tree/perches.js'

test('Each feeding increases the fitted tree until the last stage, including portrait fits', () => {
  const start = stages[0].from
  const stop = stages.at(-1).from
  assert.equal(growthScale(0), growthScale(start))
  assert.equal(growthScale(start), 0.34)
  assert.ok(growthScale(220) > 0.63 && growthScale(440) > 0.81)
  assert.equal(growthScale(stop), 1)
  assert.equal(growthScale(Number.MAX_SAFE_INTEGER), 1)
  for (let height = start; height < stop; height += 10) {
    const delta = growthScale(height + 10) - growthScale(height)
    assert.ok(delta > 0 && delta < 0.047)
  }
  for (const [i, stage] of stages.entries()) {
    if (!i) continue
    const scale = growthScale(stage.from)
    assert.ok(scale - growthScale(stages[i - 1].from) > 0.04)
    assert.ok(Math.abs(scale - growthScale(stage.from - 0.00001)) < 1e-6)
  }
})

test('All silhouettes retain inner foliage between whorls without allocating extra branches', () => {
  const seeds = [1, 2, 3, 4, 5]
  assert.equal(new Set(seeds.map((seed) => crownFor({ seed }).id)).size, 4)
  for (const species of ['fir', 'spruce', 'pine']) {
    for (const seed of seeds) {
      for (const { from: height } of stages) {
        const input = { seed, species, height, color: 'green' }
        const model = growth(input)
        assert.deepEqual(model, growth(input))
        assert.ok(model.branches.length <= branchCapacity)
        const core = model.branches.filter((b) => b.pitch < 1)
        for (let i = 1; i < core.length; i++) {
          const lower = core[i - 1]
          const tip = lower.origin + lower.length * Math.cos(lower.pitch)
          // Inner sprays on consecutive tiers overlap at the trunk even
          // when there are just eight tiers and the gap is at its widest.
          assert.ok(tip + 0.4 * lower.needles >= core[i].origin)
        }
      }
    }
  }
})

test('Hooks saved on the original saplings retain their bough and fractional position', () => {
  // Actual normalized seats from the previous geometry at diameter 10, seed 7.
  const legacy = [
    ['fir', 0.5658279228060831, 0.5589287779492573, 60, 0.3125],
    ['spruce', 0.567389652771074, 0.5529372524503942, 80, 0.875],
    ['pine', 0.5673746561949891, 0.5470430550276932, 48, 0.53125],
  ]
  for (const [species, x, y, branchIndex, t] of legacy) {
    for (const { from: height } of stages) {
      const model = growth({ seed: 7, species, height })
      const [seat] = growthTargets([{ placedHeight: 110, x, y }], model, 10)
      assert.equal(seat.branchIndex, branchIndex)
      assert.equal(seat.t, t)
      if (height === 110) assert.equal(seat.x, x)
    }
  }
})
