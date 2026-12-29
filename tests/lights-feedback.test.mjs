import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLightInput, projectLamps, HINT, RESTORE } from '../shared/lights.mjs'
import { lightWave, lampChanges, lightFeedback } from '../src/games/lightsFeedback.js'
import { arcadeCues } from '../src/games/arcadeCues.js'
import { finishTime } from '../src/games/arcadeProgress.js'

test('a wave traverses every glass bulb via real links before the next panel', () => {
  for (const [size, final] of [
    [3, false],
    [4, false],
    [4, true],
  ]) {
    const wave = lightWave(size, final)
    const { route, start, step, tail } = wave
    const visited = route.map((_, order) => route.indexOf(order))
    assert.equal(route.length, size * size)
    assert.equal(visited[0], 0)
    assert(step > 0 && tail > step)
    for (let n = 1; n < visited.length; n++) {
      const a = visited[n - 1],
        b = visited[n]
      assert(b >= 0)
      assert.equal(
        Math.abs((a % size) - (b % size)) + Math.abs(Math.floor(a / size) - Math.floor(b / size)),
        1,
      )
    }
    const allotted = final ? finishTime({ kind: 'lights', lightFx: { wave } }) : 520
    assert(start + step * (route.length - 1) + tail < allotted)
    assert(start + (final ? 1160 : 440) < allotted, 'room for the recorded decay')
  }
})

test('a projected cross fires once, even with repeated taps and a second cross in flight', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const state = { id: 5, size: 3, level: 1, lamps: Array(9).fill(false), turn: 0, end: 6000, hint: null }
  const gestures = []
  const input = createLightInput(
    () => {},
    Date.now,
    (board, before, cell) => {
      gestures.push(lampChanges(before, projectLamps({ ...board, lamps: before }, [cell])))
    },
  )
  const sync = (turn) =>
    input.sync({ ...state, turn, lamps: projectLamps(state, [4, 5].slice(0, turn)) }, () => {})
  sync(0)
  input.press(4)
  input.press(4)
  input.press(5)
  input.press(HINT)
  input.press(RESTORE)
  assert.equal(gestures.length, 2)
  assert.equal(gestures[0].filter(Boolean).length, 5)
  assert.deepEqual(gestures[1].filter(Boolean), ['on', 'off', 'off', 'on'])
  sync(1)
  t.mock.timers.tick(100)
  sync(2)
  input.reset()
  assert.equal(gestures.length, 2)
})

test('a late event handler does not turn a double tap into a second switch', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const state = { id: 5, size: 3, level: 1, lamps: Array(9).fill(false), turn: 0, end: 6000 }
  const taps = []
  const input = createLightInput(
    () => {},
    Date.now,
    (_, __, cell) => taps.push(cell),
  )
  input.sync(state, () => {})
  input.press(3, 950)
  input.sync({ ...state, turn: 1, lamps: projectLamps(state, [3]) }, () => {})
  t.mock.timers.tick(370)
  input.press(3, 1090)
  assert.deepEqual(taps, [3])
  input.press(3, 1360)
  assert.deepEqual(taps, [3, 3])
  input.reset()
})

test('only a new clear starts the wave, restore follows actual changes and recovery is silent', () => {
  const before = {
    kind: 'lights',
    id: 'a',
    level: 2,
    size: 3,
    turn: 5,
    lamps: [true, false, true, false, false, true, true, true, true],
  }
  const after = { ...before, turn: 6, action: 'clear', blocked: true, lamps: Array(9).fill(true) }
  const fx = lightFeedback(before, after)
  assert.equal(fx.wave.final, false)
  const restored = lightFeedback(before, {
    ...after,
    action: 'restore',
    blocked: false,
    lamps: [false, true, ...before.lamps.slice(2)],
  })
  assert.deepEqual(restored.changes.filter(Boolean), ['off', 'on'])
  for (const delta of [
    { turn: 7 },
    { id: 'b' },
    { silent: true },
    { level: 3 },
    { turn: 5 },
    { lamps: before.lamps },
    { action: 'hint' },
    { action: 'tap' },
  ]) {
    assert.equal(lightFeedback(before, { ...after, ...delta }), undefined)
  }
  const fail = () => assert.fail('an inactive or recovered board must stay silent')
  arcadeCues(before, { ...after, lightFx: fx, silent: true, result: 'win' }, fail)
  arcadeCues(after, { ...after, lightFx: fx }, fail)
  arcadeCues(before, { ...after, level: 3, lightFx: fx }, fail)
})
