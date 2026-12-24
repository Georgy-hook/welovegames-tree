import test from 'node:test'
import assert from 'node:assert/strict'
import { hitPosition, hitsNeedles, resetHitPose, syncHitPose } from '../src/tree/hitPose.js'
import { followMount } from '../src/tree/mounts.js'
import { canHoldGrowth, growthDelay } from '../src/tree/sharedGrowth.js'
import { growth, projectBranch, wavePeriod } from '../src/tree/growth.js'
import { nudge } from '../src/tree/sway.js'

test('a tap can bridge a small gap in a spray but the depth map rules out empty sky', () => {
  const map = { width: 400, height: 500, pixels: new Uint8Array(400 * 500 * 4) }
  map.pixels[4 * (250 * 400 + 200) + 3] = 90
  assert.equal(hitsNeedles(map, null, 0.5, 0.5), true)
  assert.equal(hitsNeedles(map, null, 0.507, 0.5), true)
  assert.equal(hitsNeedles(map, null, 0.5, 0.6), false)
  assert.equal(hitsNeedles(map, null, NaN, 0.5), false)
})

test('worker and fallback taps follow boughs of the current tree without a depth readback', () => {
  for (const species of ['pine', 'spruce', 'fir']) {
    const model = growth({ seed: 53, height: 1760, species })
    for (const surface of [null, { layout: {} }]) {
      for (const branch of model.branches) {
        const { x, y } = projectBranch(branch, 0.74)
        assert.ok(hitsNeedles(surface, model, x, y))
      }
      assert.equal(hitsNeedles(surface, model, 0.04, 0.2), false)
    }
  }
})

test('the 150 live tap areas follow the actual mount, through reversals and camera changes', () => {
  const close = (x, y) => assert(Math.abs(x - y) < 1e-8)
  const center = ({ x, y, size }) => ({ x: x / 80 + 0.5, y: 1 - (y - size / 2) / 100 })
  for (let i = 0; i < 150; i++) {
    const style = {
      removeProperty(key) {
        delete this[key]
      },
    }
    const node = { style }
    const from = { x: i * 0.1 - 10, y: i * 0.2 + 10, size: 10, z: 1, pin: 1 }
    const mount = { x: -from.x, y: 80 - i * 0.2, size: 3 + i * 0.001, z: 2, pin: 1 }
    const toy = { node, mount, from, start: 0 }
    for (const [time, zoom] of [
      [0, 360],
      [72, 768],
      [208, 425],
      [262, 568],
      [400, 844],
      [560, 844],
      [800, 390],
    ]) {
      const current = followMount(toy, time)
      syncHitPose(toy, current)
      const actual = hitPosition(node, center(toy.mount))
      close(actual.x, center(current).x)
      close(actual.y, center(current).y)
      if (toy.from) {
        const [tx, ty] = style.translate.split(' ').map(parseFloat)
        const target = center(toy.mount)
        close(target.x * zoom * 0.8 + ((tx + 50) * toy.mount.size * zoom) / 10000, actual.x * zoom * 0.8)
        close(target.y * zoom + ((ty + 50) * toy.mount.size * zoom) / 10000, actual.y * zoom)
        close(Number(style.scale || 1) * toy.mount.size, current.size)
      }
      if (time === 208) {
        // A second feed arrives before the first movement settles.
        toy.from = current
        toy.mount = from
        toy.start = time
      }
    }
    assert.equal(style.translate, undefined)
    assert.equal(style.scale, undefined)
    syncHitPose(toy, mount)
    resetHitPose(node)
    assert.equal(style.translate, undefined)
    assert.equal(hitPosition(node, from), from)
  }
})

test('coalescing has a deadline even when feeding never stops', () => {
  assert.equal(growthDelay(Infinity), 0)
  assert.equal(growthDelay(0), 280)
  assert.equal(growthDelay(wavePeriod - 5), 5)
  assert.equal(growthDelay(wavePeriod + 10), 0)
})

test('an invisible fallback keeps the same pendulum and timing as a visible print', (t) => {
  for (const [name, value] of Object.entries({
    document: { documentElement: { dataset: {} } },
    window: { matchMedia: () => ({ matches: false }) },
  })) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => (saved ? Object.defineProperty(globalThis, name, saved) : delete globalThis[name]))
  }
  function swing(projected) {
    const target = {
      animate(frames, options) {
        return { frames, options, cancel() {}, currentTime: 270 }
      },
    }
    const result = []
    const el = {
      hasAttribute: () => projected,
      querySelector: () => target,
      dataset: { ornament: '1', shape: 'drop' },
      dispatchEvent: (e) => result.push(e.detail),
    }
    nudge(el, 0.85)
    nudge(el, -1)
    return result
  }
  const visible = swing(false),
    solid = swing(true)
  for (const i of [0, 1]) {
    assert.deepEqual(visible[i].angles, solid[i].angles)
    assert.deepEqual(visible[i].motion.options, solid[i].motion.options)
    assert.equal(visible[i].motion.frames.length, 55)
    assert.equal(solid[i].motion.frames.length, 0)
  }
})

test('a burst can share a branch extension but never lose a newly unlocked hook', () => {
  assert.equal(canHoldGrowth(null, 6110, 150), false)
  assert.equal(canHoldGrowth(6110, 3110, 130), false)
  assert.equal(canHoldGrowth(1760, 2200, 100), true)
  assert.equal(canHoldGrowth(1760, 2200, 101), false)
  assert.equal(canHoldGrowth(3110, 4200, 130), true)
  assert.equal(canHoldGrowth(3110, 4200, 131), false)
  assert.equal(canHoldGrowth(6110, 9110, 150), true)
})
