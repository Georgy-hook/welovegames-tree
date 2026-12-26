import test from 'node:test'
import assert from 'node:assert/strict'
import { spinFromSwipe } from '../src/tree/spin.js'
import { createTurns } from '../src/tree/useTreeTurns.js'
import { nudge, pendulumAngle } from '../src/tree/sway.js'

test('faster releases travel farther in either direction, bounded even for extreme input', () => {
  for (const speed of [0, -0.07, 0.1, NaN, Infinity]) assert.equal(spinFromSwipe(speed, 2), null)
  for (const scale of [0, -1, NaN, Infinity]) assert.equal(spinFromSwipe(1, scale), null)
  let previous = 0
  for (const speed of [0.2, 0.35, 0.6, 1, 2, 1000]) {
    const right = spinFromSwipe(speed, 1.6)
    const left = spinFromSwipe(-speed, 1.6)
    assert.ok(right.travel > previous && right.travel <= 150)
    assert.ok(right.duration <= 600 && right.duration > 0)
    assert.ok(right.swing < 0 && right.swing > -0.8)
    assert.deepEqual(left, { duration: right.duration, travel: -right.travel, swing: -right.swing })
    previous = right.travel
  }
  assert.ok(spinFromSwipe(0.5, 1).travel < spinFromSwipe(0.5, 2).travel)
})

function fixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const frames = new Map()
  const writes = []
  const errors = []
  let now = 0,
    index = 0
  t.mock.method(performance, 'now', () => now)
  const restore = []
  for (const [name, value] of Object.entries({
    document: { documentElement: { dataset: {} } },
    window: { matchMedia: () => ({ matches: false }) },
    requestAnimationFrame: (fn) => {
      frames.set(++index, fn)
      return index
    },
    cancelAnimationFrame: (id) => frames.delete(id),
  })) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    restore.push(() =>
      saved ? Object.defineProperty(globalThis, name, saved) : delete globalThis[name],
    )
  }
  const socket = {
    connected: true,
    on() {},
    off() {},
    timeout() {
      return this
    },
    emit(name, tree, ...args) {
      if (!tree) return
      const ack = args.pop()
      if (name === 'turn:set') writes.push(args)
      ack(null, { ok: true, angles: [] })
    },
  }
  const view = createTurns(socket, 'world', (code) => errors.push(code))
  const dispose = view.start()
  t.after(() => {
    dispose()
    for (const reset of restore) reset()
  })
  function step(ms) {
    now += ms
    t.mock.timers.tick(ms)
    const scheduled = [...frames.values()]
    frames.clear()
    for (const frame of scheduled) frame(now)
  }
  return { view, step, frames, writes, socket, errors }
}

test('the first and last samples can arrive together, with one write and no seam jump', (t) => {
  const { view, step, frames, writes } = fixture(t)
  const spin = spinFromSwipe(1, 1.6)
  assert.equal(view.release('a', 354, true, spin), spin.swing)
  assert.equal(view.angle('a'), 354)
  assert.equal(view.target('a'), spin.travel - 6)
  assert.deepEqual(writes, [['a', spin.travel - 6]])
  let previous = 0
  for (const dt of [16, 23, 106, 170, spin.duration - 315]) {
    step(dt)
    const offset = (view.angle('a') + 6) % 360
    assert.ok(offset > previous && offset <= spin.travel)
    previous = offset
  }
  assert.equal(view.angle('a'), spin.travel - 6)
  assert.equal(frames.size, 0)
  assert.equal(writes.length, 1)
})

test('reversing a moving toy interrupts just that toy, even on a frame shared by two throws', (t) => {
  const { view, step, frames, writes } = fixture(t)
  const spin = spinFromSwipe(-1, 1.5)
  view.release('a', 4, true, spin)
  view.release('b', 4, true, spin)
  assert.equal(frames.size, 1)
  step(40)
  const current = view.angle('a')
  assert.ok(current > view.target('a') && current < 360)
  view.preview('a', current + 5)
  assert.equal(view.angle('a'), current + 5)
  assert.equal(view.animating('a'), false)
  step(90)
  assert.equal(view.angle('a'), current + 5)
  assert.equal(view.release('a', 312, true), 0)
  // Regrabbing exactly at the destination must also cancel the old timeline.
  view.preview('b', view.target('b'))
  assert.equal(view.angle('b'), view.target('b'))
  step(700)
  assert.equal(view.angle('a'), 312)
  assert.equal(frames.size, 0)
  assert.deepEqual(writes.at(-1), ['a', 312])
})

test('guest inspection lasts through the glide, restores the author and never writes', (t) => {
  const { view, step, writes, frames } = fixture(t)
  const spin = spinFromSwipe(1, 1.5)
  view.placed({ id: 'toy', bagYaw: 42 })
  view.release('toy', 120, false, spin)
  step(spin.duration)
  step(1199)
  assert.equal(view.angle('toy'), 120 + spin.travel)
  step(1)
  step(300)
  assert.equal(view.angle('toy'), 42)
  assert.deepEqual(writes, [])
  assert.equal(frames.size, 0)
})

test('reduced motion stops a running spin and suppresses further throws, failed writes roll back', (t) => {
  const { view, step, socket, errors, writes } = fixture(t)
  const spin = spinFromSwipe(0.7, 1)
  view.release('a', 22, true, spin)
  document.documentElement.dataset.motion = 'off'
  step(16)
  assert.equal(view.angle('a'), 22 + spin.travel)
  assert.equal(view.release('b', 31.7, true, spin), 0)
  assert.equal(view.angle('b'), 32)
  document.documentElement.dataset.motion = 'on'
  socket.connected = false
  assert.equal(view.release('b', 126, true, spin), 0)
  step(700)
  assert.equal(view.angle('b'), 32)
  assert.deepEqual(errors, ['OFFLINE'])
  assert.deepEqual(writes, [
    ['a', 22 + spin.travel],
    ['b', 32],
  ])
})

test('release nudges the hook gently, shares the pendulum clock and settles after a second', (t) => {
  fixture(t)
  const glass = { animate: (_, options) => ({ options, currentTime: 0, cancel() {} }) }
  const events = []
  const toy = {
    dataset: { ornament: 'a', shape: 'drop' },
    querySelector: () => glass,
    dispatchEvent: (e) => events.push(e.detail),
  }
  nudge(toy, 1.35)
  nudge(toy, spinFromSwipe(2, 2).swing, { kind: 'turn' })
  const swing = events.at(-1)
  assert.ok(Math.max(...swing.angles.map(Math.abs)) < 0.07)
  swing.motion.currentTime = 120
  const pose = pendulumAngle(swing)
  assert.ok(pose < -0.03)
  nudge(toy, 0.6, { kind: 'turn' })
  assert.equal(events.at(-1).angles[0], pose)
  swing.motion.currentTime = swing.motion.options.duration
  assert.equal(pendulumAngle(swing), null)
  assert.equal(swing.angles.at(-1), 0)
})
