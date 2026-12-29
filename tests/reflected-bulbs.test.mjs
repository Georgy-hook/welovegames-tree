import test from 'node:test'
import assert from 'node:assert/strict'
import { shapes } from '../shared/baubles.mjs'
import { WORLD_TREE } from '../shared/ornaments.mjs'
import { growth } from '../src/tree/growth.js'
import { arrangeView } from '../src/tree/layout.js'
import { lampSpill } from '../src/tree/needles.js'
import { bulbChannel, lampTints, reflectedBulbs, writeBulbs } from '../src/tree/reflectedBulbs.js'
import { glassBody } from '../src/tree/tinselShapes.js'

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + ' != ' + b)

test('glass, needles and DOM agree on lamp position, tint and pulse bank', () => {
  const tree = growth({ ...WORLD_TREE, height: 3960 })
  const lamps = reflectedBulbs(tree)
  assert.equal(reflectedBulbs(tree), lamps)
  assert.deepEqual(reflectedBulbs(), [])
  assert.deepEqual(reflectedBulbs(growth(tree, { lights: false })), [])
  const values = new Float32Array(tree.branches.length * 4)
  for (const palette of ['honey', 'aurora', 'ice', 'berry', 'unknown']) {
    lampSpill(values, tree, palette)
    const sides = [0, 0]
    lamps.forEach((lamp, i) => {
      const { x, y, branch } = tree.bulbs[i]
      const { yaw } = tree.branches[branch]
      close(lamp.x, (x - 50) * 0.8)
      close(lamp.y, 100 - y)
      close(lamp.z, values[branch * 4 + 3] * Math.cos(yaw))
      const index = lamp.code - 1
      const pulse = Math.floor(index / 3)
      assert.equal(index % 3, i % 3)
      assert.equal(pulse, 1 + (bulbChannel(i, x, sides) ?? -1))
      const color = lampTints(palette)[index % 3]
      for (let j = 1; j < 3; j++) close(values[branch * 4 + j] / values[branch * 4], color[j] / color[0])
    })
  }
})

test('hidden and coincident lamps leave room for a second distinct highlight', () => {
  const mount = { x: 2, y: 13, z: 8, size: 3 }
  const c = glassBody(mount, 'classic')
  const lamp = (x, y, z) => ({ x: c.x + x, y: c.y + y, z: c.z + z, strength: 1, code: 4 })
  const right = lamp(4, 0, 0),
    other = lamp(-5, 2, 0)
  const lamps = [lamp(0.25, 0, -1), lamp(2, 0, -7), lamp(4.5, 0.1, 0), right, other]
  const data = new Float32Array(24).fill(-1)
  writeBulbs(data, 8, lamps, mount, 'classic')
  close(data[8], right.x)
  close(data[12], other.x)
  assert.ok(data[11] > data[15] && data[11] < 5)
  writeBulbs(data, 8, [right], mount, 'classic')
  assert.ok(data[11] > 4)
  assert.ok(data.slice(12, 16).every((v) => v === 0))
  writeBulbs(data, 8, [], mount, 'classic')
  assert.ok(data.every((v, i) => v === (i >= 8 && i < 16 ? 0 : -1)))
})

test('a wider bottom tier does not crowd out a nearby upper highlight', () => {
  const mount = { x: 2, y: 13, z: 8, size: 3 }
  const c = glassBody(mount, 'classic')
  const lamp = (x, y) => ({ x: c.x + x, y: c.y + y, z: c.z, strength: 1, code: 4 })
  const bottom = lamp(2, -3),
    top = lamp(0, 6)
  const lamps = [lamp(-3, -3), bottom, top, lamp(1.38, 0)]
  const data = new Float32Array(8)
  writeBulbs(data, 0, lamps, mount, 'classic')
  close(data[1], bottom.y)
  close(data[5], top.y)
})

test('150 real hook positions keep both light sources when the glass turns', () => {
  const model = growth({ ...WORLD_TREE, height: 3960 })
  const items = Array.from({ length: 150 }, (_, id) => ({ id, x: 0.5, y: 0.55 }))
  const { positions, diameter } = arrangeView(items, model)
  const lamps = reflectedBulbs(model)
  const data = new Float32Array(150 * 8)
  const turned = new Float32Array(data.length)
  assert.equal(positions.length, 150)
  positions.forEach(({ point }, i) => {
    const b = model.branches[point.branchIndex]
    const size = point.scale * diameter * 0.8
    // Sample both the supporting twigs and deep hooks pulled forward by
    // snow-covered sprays. Rotation changes the pose, not the attachment.
    const mount = {
      x: (point.x - 0.5) * 80,
      y: (1 - point.y) * 100 + size / 2,
      z: Math.cos(b.yaw) * Math.sin(b.pitch) * b.length * point.t + (i % 9),
      size,
    }
    const shape = shapes[i % shapes.length]
    writeBulbs(data, i * 8, lamps, mount, shape)
    writeBulbs(turned, i * 8, lamps, { ...mount, yaw: i * 17, tilt: 0.21 }, shape)
    for (const j of [i * 8, i * 8 + 4]) {
      assert.ok(data[j + 3] > 1 && data[j + 3] < 10)
      const lamp = lamps.find((p) => Math.fround(p.x) === data[j] && Math.fround(p.y) === data[j + 1])
      assert.equal(Math.floor(data[j + 3]), lamp.code)
      close(data[j + 2], lamp.z)
    }
  })
  assert.deepEqual(turned, data)
})
