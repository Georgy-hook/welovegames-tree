import test from 'node:test'
import assert from 'node:assert/strict'
import { BufferGeometry } from 'three'
import { WORLD_TREE } from '../shared/ornaments.mjs'
import { growth } from '../src/tree/growth.js'
import { assignGlassSources, glassSources } from '../src/tree/glassLights.js'

test('150 moving ornaments reuse their lamp pairs and refit only a changed hook', () => {
  const count = 150
  const model = growth({ ...WORLD_TREE, height: 3960 })
  const geometry = new BufferGeometry()
  const sources = glassSources(count)
  sources.attach(geometry)
  const { lampA, lampB } = geometry.attributes
  assert.equal(lampA.data, lampB.data)
  const buffer = lampA.data
  assert.equal(buffer.array.byteLength, 4800)
  const batch = { count, sources }
  const batches = new Map([['round', batch]])
  const toys = Array.from({ length: count }, (_, slot) => ({
    slot,
    shape: 'round',
    mount: { x: ((slot % 10) - 4.5) * 2, y: 14 + Math.floor(slot / 10) * 2, z: 14, size: 2.4 },
  }))
  assignGlassSources(batches, toys, model, true)
  const initial = buffer.array.slice()
  assert.ok(initial.some(Boolean))
  assert.equal(buffer.version, 1)
  for (const toy of toys) {
    toy.tilt = 0.08
    toy.yaw = 0.5
  }
  assignGlassSources(batches, toys, model, false)
  assert.equal(buffer.version, 1)
  toys[67].mount = { ...toys[67].mount, x: 22 }
  assignGlassSources(batches, toys, model, false)
  assert.equal(buffer.version, 2)
  assert.deepEqual(buffer.updateRanges, [{ start: 8 * 67, count: 8 }])
  assert.notDeepEqual(buffer.array, initial)
  assert.deepEqual(buffer.array.slice(68 * 8), initial.slice(68 * 8))
  assignGlassSources(batches, toys, growth(model, { lights: false }), true)
  assert.ok(buffer.array.every((x) => x === 0))
  assert.equal(buffer.version, 3)
})
