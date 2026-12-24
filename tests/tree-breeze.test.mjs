import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bendFrames, exposedToys, watchBreeze } from '../src/tree/breeze.js'
import { startWind, windAt, windDuration } from '../src/parade/wind.js'
import { nudge } from '../src/tree/sway.js'

function fixture(t) {
  globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) })
  globalThis.document = Object.assign(new EventTarget(), { documentElement: { dataset: {} } })
  const root = new EventTarget()
  const bends = [],
    cues = [],
    swings = []
  function animate(frames) {
    const motion = {
      frames,
      cancel() {
        this.cancelled = true
      },
    }
    bends.push(motion)
    return motion
  }
  const toys = Array.from({ length: 150 }, (_, i) => {
    const target = { animate }
    return {
      style: { left: ((i % 10) + 1) * 9 + '%', top: 16 + Math.floor(i / 10) * 5 + '%' },
      dataset: { ornament: String(i) },
      querySelector: () => target,
      dispatchEvent: ({ detail }) => swings.push(detail),
      hasAttribute: () => true,
      getBoundingClientRect() {
        throw Error('A crowded tree must not force layout')
      },
    }
  })
  Object.assign(root, {
    animate,
    parentElement: { matches: () => false },
    hasAttribute: () => false,
    querySelector: () => null,
    querySelectorAll: () => toys,
  })
  root.addEventListener('fir-cue', (e) => cues.push(e.detail))
  const controller = new AbortController()
  const clear = watchBreeze(root, windAt)
  t.after(() => {
    controller.abort()
    clear()
    delete globalThis.window
    delete globalThis.document
  })
  return { root, toys, bends, cues, swings, controller }
}

test('the tree follows actual airborne snow with inertia, bracing its base and returning to rest', (t) => {
  const { controller } = fixture(t)
  const start = performance.now()
  startWind('left', controller.signal, start)
  const frames = bendFrames(start, windDuration, windAt)
  const lean = frames.map(({ transform }) => -parseFloat(transform.slice(6)))
  assert.equal(lean[0] === 0 && lean.at(-1) === 0, true)
  assert.ok(lean.every((angle) => Math.abs(angle) <= 0.012))
  const peak = Math.max(...lean)
  assert.ok(peak >= 0.011)
  assert.ok(lean.indexOf(peak) / (lean.length - 1) > 0.27)
  assert.ok(lean[Math.round(lean.length * 0.44)] < lean[Math.round(lean.length * 0.65)])
  assert.ok(frames.every((frame) => !('scale' in frame || 'translate' in frame)))
})

test('a 150-ornament tree exposes at most eight windward pendants per impulse, in both directions', (t) => {
  const { root } = fixture(t)
  for (const direction of [1, -1]) {
    const toys = exposedToys(root, direction)
    assert.equal(toys.length, 8)
    for (const { node } of toys) assert.equal(node.style.left, direction > 0 ? '9%' : '90%')
  }
})

test('wind impulses drive the usual worker swing and branch events; skip preserves a later touch', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { root, toys, controller, cues, swings, bends } = fixture(t)
  startWind('right', controller.signal)
  assert.equal(bends.length, 1)
  t.mock.timers.tick(Math.ceil(windDuration * 0.32))
  assert.equal(cues.length, 1)
  assert.equal(cues[0].kind, 'breeze')
  assert.ok(cues[0].x > 0.5)
  assert.equal(swings.length, 8)
  assert.ok(swings.every((s) => s.angles[5] > 0))
  const hand = nudge(toys[Number(swings[0].id)], -1)
  controller.abort()
  assert.equal(bends[0].cancelled, true)
  assert.equal(cues[0].signal.aborted, true)
  assert.ok(!hand.cancelled)
  t.mock.timers.tick(windDuration)
  assert.equal(cues.length, 1)
  assert.equal(windAt(), 0)
  root.dispatchEvent(new Event('pointerdown'))
  assert.equal(bends.length, 10)
})

test('motion opt-out, zoom, touch and visibility changes keep interaction stable', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { root, controller, cues, bends } = fixture(t)
  document.documentElement.dataset.motion = 'off'
  startWind('left', controller.signal)
  document.documentElement.dataset.motion = 'on'
  root.parentElement.matches = () => true
  startWind('left', controller.signal)
  assert.equal(bends.length, 0)
  root.parentElement.matches = () => false
  startWind('left', controller.signal)
  root.dispatchEvent(new Event('pointerdown'))
  assert.equal(bends[0].cancelled, true)
  startWind('left', controller.signal)
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(bends.at(-1).cancelled, true)
  t.mock.timers.tick(windDuration)
  assert.equal(cues.length, 0)
})
