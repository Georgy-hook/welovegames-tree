import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sweepGlass, carriedDepth, approach } from '../src/tree/glassImpact.js'
import { glassBody } from '../src/tree/tinselShapes.js'
import { deflection } from '../src/tree/sway.js'
import { glassMount, setGlassMount } from '../src/tree/hitPose.js'
import { recordGlass, receiveGlass } from '../src/tree/glassLayer.js'

const toy = (x, z = 12, size = 8, shape = 'round') => ({
  mount: { x, y: 44 + size * 0.574, z, size },
  shape,
  angle: 0,
})
const centre = { x: 0, y: 0 }

test('even a one-frame flick nudges the neighbour in the direction of travel, but a near miss stays silent', () => {
  const left = { x: -10, y: 0 },
    right = { x: 10, y: 0 }
  const fast = sweepGlass(left, right, centre, 4, 16)
  assert.equal(fast.side, 1)
  assert.equal(sweepGlass(right, left, centre, 4, 16).side, -1)
  assert.equal(sweepGlass(left, right, { x: 0, y: 4.02 }, 4, 16), undefined)
  assert.equal(sweepGlass(centre, right, { x: -1, y: 0 }, 4, 16), undefined)
  assert.equal(sweepGlass(left, left, centre, 4, 16), undefined)
  assert.ok(sweepGlass({ x: -4.3, y: 0 }, { x: -3.9, y: 0 }, centre, 4, 66).strength < fast.strength)
  for (const x of [-2, 2])
    assert.equal(sweepGlass({ x, y: -10 }, { x, y: 10 }, centre, 4, 17).side, -Math.sign(x))
})

test('the carried shell clears both the neighbouring glass and the extra lift from a tinsel turn', () => {
  const held = { x: -1, y: 37, z: 4, r: 3.3, lift: 0.65 }
  const other = { x: 1, y: 37, z: 8, r: 3, lift: 2.1 }
  const third = { x: -4, y: 36, z: 9, r: 3.4, lift: 1.75 }
  const neighbours = [other, held, third]
  const snapshot = structuredClone(neighbours)
  const lift = carriedDepth(held, neighbours)
  assert.deepEqual(neighbours, snapshot)
  for (const b of [other, third]) {
    const dz = held.z + lift - b.z - b.lift
    assert.ok(dz > 0 && Math.hypot(dz, held.x - b.x, held.y - b.y) > b.r + held.r)
  }
  assert.equal(lift, carriedDepth(held, [third, other]))
  assert.ok(Math.abs(carriedDepth({ ...held, x: 18 }, neighbours) - held.lift) < 1e-8)
})

test('a gust exchanges damped impulses only between approaching shells on the same layer', () => {
  const a = toy(0),
    b = toy(7.05)
  const hit = approach(a, b, -0.095, 0, 85)
  assert.equal(hit.side, 1)
  assert.ok(hit.strength > 0.1 && hit.strength < 1)
  assert.equal(hit.kick, hit.recoil)
  assert.equal(approach(a, toy(-7.05), 0.095, 0, 85).side, -1)
  for (const other of [toy(7.05, 19), toy(8.8), toy(7.05, 12, 8, 'drop')])
    assert.equal(approach(a, other, -0.095, 0, 85), undefined)
  assert.equal(approach(a, b, -0.095, -0.095, 85), undefined)
  assert.equal(approach(a, b, 0.095, 0, 85), undefined)
  assert.equal(approach(a, toy(6), 0, 0, 18), undefined)
  assert.equal(approach({ ...a, angle: -0.12 }, b, -0.095, 0, 18), undefined)
  const light = toy(6.6, 12, 7)
  const impulse = approach(a, light, -0.12, 0, 110)
  assert.ok(impulse.kick > impulse.recoil)
  const speed = 0.12 / 0.11
  assert.ok(8 * (speed - impulse.recoil) ** 2 + 7 * impulse.kick ** 2 < 8 * speed ** 2)
})

test('a delayed frame catches the peak of a wind stroke even after the glass has started returning', () => {
  const a = toy(0),
    b = toy(7.07)
  const angles = Array.from({ length: 55 }, (_, i) => deflection(i / 30, 0.102, -1.7))
  const final = angles[8]
  assert.equal(approach(a, b, final, 0, 8000 / 30), undefined)
  const hit = approach({ ...a, driver: { angles }, elapsed: 0 }, b, final, 0, 8000 / 30)
  assert.ok(hit.strength > 0.1)
  const p = glassBody(a.mount, a.shape, final)
  assert.ok(b.mount.x - p.x > 0.84 * 8)
})

test('a depth-only update from the shared worker reaches contacts without moving a button', () => {
  const node = {
    style: {
      left: '50%',
      top: '60%',
      width: '10%',
      setProperty() {},
      removeProperty(k) {
        delete this[k]
      },
    },
    dataset: { ornament: '1' },
    removeAttribute() {},
    toggleAttribute() {},
  }
  const root = { querySelectorAll: () => [node], querySelector: () => null }
  const dom = receiveGlass(root)
  const config = { items: [{ id: '1', point: { x: 0.5, y: 0.6 } }], diameter: 10 }
  dom.collect(config)
  const layer = recordGlass(
    (frame) => dom.apply(frame),
    () => 400,
  )
  const marker = layer.nodes(config).get('1')
  layer.show(marker, 'round')
  for (const z of [1, 15, 3]) {
    const mount = { x: 0, y: 44, size: 8, z }
    layer.position({ node: marker, mount }, mount)
    layer.present()
    assert.deepEqual(glassMount(node), mount)
    assert.equal(node.style.translate, undefined)
  }
  setGlassMount(node, null)
  assert.deepEqual(glassMount(node), { x: 0, y: 44, size: 8, z: 0 })
})
