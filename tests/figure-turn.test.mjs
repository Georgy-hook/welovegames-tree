import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFigureTurn } from '../src/tree/figureTurn.js'
import { figureIntent } from '../src/tree/useFigureInput.js'

const point = (clientX, timeStamp, clientY = 0) => ({ clientX, timeStamp, clientY })

function fixture(t, options = {}) {
  const queue = new Map()
  const draws = [],
    saved = []
  let next = 0
  globalThis.requestAnimationFrame = (fn) => {
    queue.set(++next, fn)
    return next
  }
  globalThis.cancelAnimationFrame = (handle) => queue.delete(handle)
  t.after(() => {
    delete globalThis.requestAnimationFrame
    delete globalThis.cancelAnimationFrame
  })
  const turn = createFigureTurn({
    draw: (angle) => draws.push(angle),
    finish: (angle) => saved.push(angle),
    allowMotion: () => true,
    ...options,
  })
  function step(after = 0) {
    const callbacks = Array.from(queue.values())
    queue.clear()
    callbacks.forEach((fn) => fn(performance.now() + after))
  }
  return { turn, step, draws, saved, queue }
}

test('horizontal movement wins even after holding, lift first to move, use the first significant sample', () => {
  const origin = point(0, 0)
  assert.equal(figureIntent(origin, point(4, 450, 3), true), undefined)
  assert.equal(figureIntent(origin, point(-22, 450, 11), true), 'turn')
  assert.equal(figureIntent(origin, point(9, 90, 2), false), 'turn')
  assert.equal(figureIntent(origin, point(2, 460, -11), false), 'pan')
  assert.equal(figureIntent(origin, point(1, 120, 10), true), 'pan')
  assert.equal(
    figureIntent(origin, { ...point(30, 600, 10), getCoalescedEvents: () => [point(2, 380, 10)] }, true),
    'move',
  )
  assert.equal(
    figureIntent(origin, { ...point(0, 60), getCoalescedEvents: () => [point(12, 40)] }, true),
    'turn',
  )
})

test('coalesces repeated movement while held, crosses zero and several revolutions, ends precisely after a pause', (t) => {
  const { turn, step, queue, draws, saved } = fixture(t)
  turn.start(12, point(100, 0), 360)
  turn.move(point(121, 21))
  turn.move(point(145.5, 40))
  assert.equal(queue.size, 1)
  assert.equal(draws.length, 0)
  step()
  assert.equal(turn.angle, 326.5)
  turn.move(point(112, 90))
  step()
  turn.move(point(-665, 540))
  step()
  assert.deepEqual(draws, [326.5, 0, 57])
  assert.deepEqual(saved, [])
  turn.end(point(-665, 640))
  turn.end(point(-665, 660))
  assert.deepEqual(saved, [57])
  assert.equal(turn.running, false)
})

test('final pointerup is applied, reduced motion skips the throw and leaves no pending frames', (t) => {
  const { turn, step, queue, draws, saved } = fixture(t, { allowMotion: () => false })
  turn.start(0, point(35, 0), 180)
  turn.move(point(12, 8))
  turn.end(point(5, 14))
  step(600)
  assert.equal(queue.size, 0)
  assert.deepEqual(draws, [60])
  assert.deepEqual(saved, [60])
})

test('a quick flick continues in the final direction and settles once with bounded travel', (t) => {
  const { turn, step, draws, saved } = fixture(t, { immediate: true })
  turn.start(160, point(10, 0), 360)
  turn.move({ ...point(50, 27), getCoalescedEvents: () => [point(60, 12), point(53, 21)] })
  assert.deepEqual(draws, [120])
  turn.end(point(50, 30))
  assert.equal(turn.running, true)
  step(30)
  assert.ok(turn.angle > 120)
  const angle = turn.angle
  step(650)
  assert.ok(turn.angle > angle && turn.angle <= 220)
  assert.deepEqual(saved, [turn.angle])
  assert.equal(turn.running, false)
})

test('taking over an inertial spin and cancelling a pending draw cannot trigger stale writes', (t) => {
  const { turn, step, saved, draws } = fixture(t)
  turn.start(0, point(0, 0), 300)
  turn.end(point(32, 20))
  step(50)
  const caught = turn.angle
  turn.start(caught, point(110, 120), 300)
  turn.move(point(120, 130))
  step(600)
  assert.equal(turn.angle, caught - 12)
  turn.move(point(190, 185))
  turn.cancel()
  turn.end(point(220, 210))
  step(600)
  assert.equal(draws.at(-1), caught - 12)
  assert.deepEqual(saved, [])
  assert.equal(turn.running, false)
})
