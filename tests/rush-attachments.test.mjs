import { test } from 'node:test'
import assert from 'node:assert/strict'
import { growth } from '../src/tree/growth.js'
import { growthTargets, rememberPlacement, seats } from '../src/tree/perches.js'
import { attach, hookPixel } from '../src/tree/support.js'
import { mounting } from '../src/tree/mounts.js'

test('fresh snapshots reuse only the old projection, never a previous diameter or vertical match', () => {
  for (const [seed, species] of [
    [0, 'fir'],
    [1, 'pine'],
    [3, 'spruce'],
  ]) {
    const tree = { seed, species, height: 110 }
    const p = seats(growth(tree), 2).find((q) => q.y > 0.4 && q.y < 0.6)
    const saved = { id: 'same', x: p.x, y: p.y, placedHeight: tree.height }
    const shifted = { ...saved, y: p.y + 0.055 }
    for (const height of [110, 150, 220, 440, 880, 1760, 3960]) {
      const current = growth({ ...tree, height })
      const target = (item, d) => growthTargets([{ ...item }], current, d)[0]
      const original = target(saved, 2)
      assert.equal(original.branchIndex, p.branchIndex)
      const other = growth({ ...tree, seed: seed + 100, height })
      assert.equal(growthTargets([saved], other, 2)[0].branchIndex, undefined)
      assert.equal(target(shifted, 2).branchIndex, undefined)
      assert.equal(target(shifted, 10).branchIndex, p.branchIndex)
      assert.equal(target(shifted, 2).branchIndex, undefined)
      assert.deepEqual(target(saved, 2), original)
    }
  }
})

function surface(read) {
  return {
    width: 400,
    height: 500,
    pixels: new Proxy(
      {},
      {
        get(_, key) {
          const i = (Number(key) - 3) / 4
          return read(i % 400, Math.floor(i / 400))
        },
      },
    ),
  }
}

test('equal distances choose top then left even when the previous surface supported another side', () => {
  const point = Object.freeze({ x: 0.5, y: 0.5 })
  const sides = surface((x) => (Math.abs(x - 200) === 4 ? 160 : 0))
  const all = surface((x, y) => (Math.abs(x - 200) === 4 || Math.abs(y - 230) === 4 ? 160 : 0))
  const pixel = (map) => hookPixel(map, attach(map, point, 10, [point]), 10)
  assert.deepEqual(pixel(sides), { x: 196, y: 230, side: 40 })
  assert.deepEqual(pixel(all), { x: 200, y: 226, side: 40 })
  assert.deepEqual(pixel(sides), { x: 196, y: 230, side: 40 })
})

test('mount depth matches the full sorted disc with holes, duplicate depths and sparse edges', () => {
  const point = { x: 0.5, y: 0.5 }
  for (let count = 0; count <= 57; count++) {
    const samples = Array.from({ length: count }, (_, i) => 80 + ((i * 13) % 17))
    let i = 0
    const map = surface((x, y) => (x === 200 && y === 230 ? 0 : (samples[i++] ?? 0)))
    const { pin } = mounting(map, point, 10)
    assert.equal(i, 57)
    const depth = samples.sort((a, b) => a - b)[Math.floor(count * 0.9)]
    assert.equal(pin, depth ? (depth / 255 - 0.5) * 88 : 0)
  }
})

test('unlit placement trees preserve every branch and share the same hooks as a lit tree', () => {
  for (const species of ['fir', 'pine', 'spruce']) {
    for (const seed of [0, 1, 2, 3, 30814134]) {
      for (const height of [110, 150, 210, 220, 440, 880, 1760, 2190, 3960, 9110]) {
        const input = { seed, species, height, color: 'green', secondary: 'gold' }
        const tree = growth(input)
        const hooks = growth(input, { lights: false })
        assert(tree.bulbs.length)
        assert.deepEqual(hooks.bulbs, [])
        assert.deepEqual(hooks.branches, tree.branches)
      }
    }
  }
})

test('cold client recovery matches full server projections after switching trees', () => {
  for (const species of ['fir', 'pine', 'spruce']) {
    for (const seed of [0, 1, 2, 3, 30814134]) {
      const current = growth({ seed, species, height: 4100 })
      const past = [110, 219.99999, 220, 880, 1760, 4200].map((height) =>
        growth({ seed, species, height }, { lights: false }),
      )
      const items = past.flatMap((model) => {
        const hooks = seats(model, 4)
        const placedHeight = model.height
        const saved = [hooks[0], hooks[Math.floor(hooks.length / 2)], hooks.at(-1)]
        return saved.flatMap(({ x, y }) => [
          { x, y, placedHeight },
          { x, y: y + 0.045, placedHeight },
          { x: x + 2e-10, y, placedHeight },
        ])
      })
      const recover = () => [4, 10, 0.25].map((diameter) => growthTargets(items, current, diameter))
      const cold = recover()
      for (const model of past) rememberPlacement(model)
      assert.deepEqual(cold, recover())
    }
  }
})
