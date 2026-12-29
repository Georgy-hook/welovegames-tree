import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lights } from '../server/lights.mjs'
import {
  affects,
  createLightInput,
  lightShortcut,
  projectLamps,
  HINT,
  RESTORE,
} from '../shared/lights.mjs'

function round(t, medal = false) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const g = { medal }
  const results = []
  let frames = 0
  lights(g, {
    send: () => frames++,
    finish: (_, result, coins) => results.push({ result, coins }),
  })
  return {
    s: g.state,
    tick: (ms) => t.mock.timers.tick(ms),
    move: (i, turn = g.state.turn) => g.move(i, turn),
    results,
    frames: () => frames,
  }
}

// Independent check by enumerating sets of taps, bounded by the advertised
// minimum. Order is irrelevant and duplicate presses cancel out.
function solution({ lamps, size, distance }) {
  const dark = lamps.reduce((b, on, i) => (on ? b : b | (1 << i)), 0)
  const masks = lamps.map((_, i) => {
    let mask = 1 << i
    if (i >= size) mask |= 1 << (i - size)
    if (i + size < lamps.length) mask |= 1 << (i + size)
    if (i % size) mask |= 1 << (i - 1)
    if (i % size !== size - 1) mask |= 1 << (i + 1)
    return mask
  })
  function possible(board, start, left) {
    if (!left) return board ? null : []
    for (let i = start; i <= masks.length - left; i++) {
      const rest = possible(board ^ masks[i], i + 1, left - 1)
      if (rest) return [i, ...rest]
    }
    return null
  }
  for (let steps = 0; steps <= distance; steps++) {
    const taps = possible(dark, 0, steps)
    if (taps) return taps
  }
  assert.fail('No solution at the advertised distance')
}

test('Lights: preview and toggles exclude diagonals and never wrap across rows', () => {
  for (const [size, cell, expected] of [
    [3, 0, [0, 1, 3]],
    [3, 4, [1, 3, 4, 5, 7]],
    [4, 7, [3, 6, 7, 11]],
  ]) {
    const cells = Array.from({ length: size * size }, (_, i) => i)
    assert.deepEqual(
      cells.filter((i) => affects(size, cell, i)),
      expected,
    )
  }
})

test('Lights: three fair boards, optimal hints, streak bonus and one payout', (t) => {
  const { s, tick, move, results } = round(t)
  for (const [index, steps] of [2, 3, 5].entries()) {
    assert.equal(s.size, index === 2 ? 4 : 3)
    assert.equal(s.level, index + 1)
    assert.equal(s.cleared, index)
    assert.equal(s.distance, steps)
    assert.equal(solution(s).length, steps)
    for (let left = steps; left > 0; left--) {
      if (s.hintAt !== null) tick(Math.max(0, 76000 - Date.now() - s.hintAt))
      move(HINT)
      const before = s.lamps
      const i = s.hint
      assert.ok(Number.isInteger(i))
      move(i)
      assert.deepEqual(
        s.lamps,
        before.map((v, j) => (affects(s.size, i, j) ? !v : v)),
      )
      if (index === 0) assert.ok(before.every((v, j) => !v || s.lamps[j]))
      assert.equal(s.hint, null)
      assert.equal(s.distance, left - 1)
      assert.equal(s.streak, s.taps)
      assert.equal(s.charged, s.streak % 3 === 0)
      if (s.charged) assert.equal(s.hintAt, null)
      tick(100)
    }
    assert.ok(s.lamps.every(Boolean))
    assert.equal(s.action, 'clear')
    if (index < 2) {
      const turn = s.turn
      move(0)
      tick(420)
      move(0, turn)
      assert.equal(s.turn, turn + 1)
      assert.equal(s.blocked, false)
    }
  }
  assert.equal(s.bestStreak, 10)
  assert.equal(s.cleared, 3)
  move(0)
  tick(75000)
  assert.deepEqual(results, [{ result: 'win', coins: 30 }])
})

test('Lights: reject invalid or repeated input, preserve best position and pay progress only once', (t) => {
  const { s, tick, move, results, frames } = round(t)
  for (const i of [null, '0', 0.1, -1, 9, 15, RESTORE, 18, NaN]) move(i)
  for (const turn of [-1, 1, null, '0']) move(0, turn)
  assert.equal(frames(), 1)
  move(HINT)
  const i = s.hint
  move(HINT)
  move(i, 0)
  assert.equal(frames(), 2)
  move(i)
  const best = s.lamps
  move(i)
  assert.equal(frames(), 3)
  tick(100)
  move(i)
  assert.equal(s.canRestore, true)
  assert.equal(s.streak, 0)
  move(RESTORE)
  assert.deepEqual(s.lamps, best)
  assert.equal(s.canRestore, false)
  tick(100)
  move(i)
  tick(100)
  move(i)
  assert.equal(s.distance, 1)
  tick(7699)
  move(HINT)
  assert.equal(s.hint, null)
  tick(1)
  move(HINT)
  assert.ok(Number.isInteger(s.hint))
  tick(67000)
  move(s.hint)
  assert.deepEqual(results, [{ result: 'timeout', coins: 3 }])
})

test('Lights: expiration during a level transition cancels the next board', (t) => {
  const { s, tick, move, results, frames } = round(t)
  move(HINT)
  move(s.hint)
  tick(74999)
  move(HINT)
  move(s.hint)
  assert.equal(s.blocked, true)
  const count = frames()
  tick(1000)
  assert.equal(frames(), count)
  assert.deepEqual(results, [{ result: 'timeout', coins: 6 }])
})

test('Medal lights: 13 taps, one hint per level and exactly one transferable bonus', (t) => {
  const { s, tick, move, results } = round(t, true)
  let hints = 0
  for (const [index, steps] of [3, 4, 6].entries()) {
    assert.equal(s.size, index ? 4 : 3)
    assert.equal(s.level, index + 1)
    assert.equal(s.distance, steps)
    assert.equal(solution(s).length, steps)
    assert.equal(s.hintsLeft, index ? 2 : 1)
    for (let n = 0; n < (index === 2 ? 2 : 1); n++) {
      move(HINT)
      assert.ok(Number.isInteger(s.hint))
      hints++
      move(s.hint)
      tick(100)
    }
    if (!s.hintsLeft) {
      tick(8100)
      move(HINT)
      assert.equal(s.hint, null)
    }
    for (const i of solution(s)) {
      move(i)
      assert.equal(s.charged, s.taps === 3)
      tick(100)
    }
    tick(520)
  }
  assert.equal(s.hintsLeft, 0)
  assert.equal(hints, 4)
  assert.equal(s.bestStreak, 13)
  assert.deepEqual(results, [{ result: 'win', coins: 30 }])
})

test('Medal lights: idle round lasts exactly a minute and awards nothing', (t) => {
  const { tick, results } = round(t, true)
  tick(59999)
  assert.deepEqual(results, [])
  tick(1)
  assert.deepEqual(results, [{ result: 'timeout', coins: 0 }])
})

test('Medal lights: no hint refund after restore, partial payout proportional to progress', (t) => {
  const { s, move, tick, results } = round(t, true)
  move(HINT)
  const first = s.hint
  move(first)
  tick(100)
  move(first)
  move(RESTORE)
  move(HINT)
  assert.equal(s.hint, null)
  assert.equal(s.hintsLeft, 0)
  assert.equal(s.distance, 2)
  for (const i of solution(s)) {
    tick(100)
    move(i)
  }
  tick(520)
  assert.equal(s.hintsLeft, 1)
  tick(60000)
  assert.deepEqual(results, [{ result: 'timeout', coins: 6 }])
})

function inputRound(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const commands = []
  const pending = []
  const input = createLightInput((cells) => pending.push(cells), Date.now)
  function sync(turn, extra = {}) {
    input.sync({ id: 1, level: 1, hint: null, turn, end: 76000, ...extra }, (i) =>
      commands.push([i, turn]),
    )
  }
  sync(0)
  return { ...input, sync, commands, pending, tick: (ms) => t.mock.timers.tick(ms) }
}

test('Lights: overlapping local crosses survive each ack and stop on the solved board', (t) => {
  const { press, sync, commands, pending, tick } = inputRound(t)
  const board = { size: 3, lamps: [true, true, false, false, false, true, true, true, true] }
  sync(0, board)
  press(0)
  press(1)
  press(4)
  assert.deepEqual(pending.at(-1), [0, 1])
  const solved = projectLamps(board, pending.at(-1))
  assert.ok(solved.every(Boolean))
  const ack = { size: 3, lamps: projectLamps(board, [0]) }
  sync(1, ack)
  assert.deepEqual(projectLamps(ack, pending.at(-1)), solved)
  assert.deepEqual(projectLamps(ack, [RESTORE]), ack.lamps)
  tick(90)
  assert.deepEqual(commands, [
    [0, 0],
    [1, 1],
  ])
  assert.equal(board.lamps[3], false)
})

test('Lights: buffer only the final 150 ms of recharge and cancel on hide', (t) => {
  const { press, sync, commands, pending, tick, reset } = inputRound(t)
  sync(0, { received: 1000, remaining: 75000, hintAt: 67000 })
  tick(7849)
  press(HINT)
  assert.equal(pending.length, 0)
  tick(1)
  press(HINT)
  press(HINT)
  assert.deepEqual(pending.at(-1), [HINT])
  tick(149)
  assert.equal(commands.length, 0)
  tick(1)
  assert.deepEqual(commands, [[HINT, 0]])
  sync(1, { received: 9000, remaining: 67000, hintAt: 66900 })
  press(HINT)
  reset()
  tick(150)
  assert.equal(commands.length, 1)
})

test('Lights: three rapid distinct taps survive 200–300 ms RTT without duplicating a turn', (t) => {
  const { press, sync, commands, pending, tick } = inputRound(t)
  press(3)
  tick(70)
  press(3)
  tick(40)
  press(0)
  sync(0) // e.g. toggling the pad or changing language
  tick(40)
  press(1)
  assert.deepEqual(pending.at(-1), [3, 0, 1])
  assert.deepEqual(commands, [[3, 0]])
  tick(150)
  sync(1)
  tick(89)
  assert.deepEqual(commands, [[3, 0]])
  tick(1)
  assert.deepEqual(commands.at(-1), [0, 1])
  tick(200)
  sync(2)
  tick(90)
  tick(250)
  sync(3)
  assert.deepEqual(commands, [
    [3, 0],
    [0, 1],
    [1, 2],
  ])
  assert.deepEqual(pending.at(-1), [])
})

test('Lights: leave one frame and the return trip for a final queued tap at 200 ms RTT', (t) => {
  const { press, sync, commands, tick } = inputRound(t)
  const timing = { end: 1380, latency: 100 }
  sync(0, timing)
  press(3)
  press(1)
  tick(200)
  sync(1, timing)
  tick(63)
  assert.deepEqual(commands, [[3, 0]])
  tick(1)
  assert.deepEqual(commands.at(-1), [1, 1])
  assert.equal(Date.now() + 100, timing.end - 16)
})

test('Lights: urgency cannot bypass tap spacing or submit after expiry', (t) => {
  const { press, sync, commands, tick } = inputRound(t)
  const timing = { end: 1080, latency: 10 }
  sync(0, timing)
  press(3)
  press(1)
  tick(20)
  sync(1, timing)
  tick(80)
  press(5)
  assert.deepEqual(commands, [[3, 0]])
})

test('Lights: returning before an ack keeps its turn but discards the unsent tail', (t) => {
  const { press, sync, commands, pending, tick, suspend } = inputRound(t)
  press(3)
  press(0)
  tick(50)
  suspend()
  assert.deepEqual(pending.at(-1), [3])
  tick(50)
  press(1)
  assert.deepEqual(commands, [[3, 0]])
  tick(100)
  sync(1)
  assert.deepEqual(pending.at(-1), [1])
  tick(90)
  assert.deepEqual(commands, [
    [3, 0],
    [1, 1],
  ])
})

test('Lights: hiding after a fast ack preserves the tap cooldown and cancels a waiting tap', (t) => {
  const { press, sync, commands, pending, tick, suspend } = inputRound(t)
  press(3)
  tick(20)
  sync(1)
  press(1)
  suspend()
  assert.deepEqual(pending.at(-1), [])
  tick(20)
  press(2)
  tick(69)
  assert.deepEqual(commands, [[3, 0]])
  tick(1)
  assert.deepEqual(commands.at(-1), [2, 1])
})

test('Lights: suppress a double tap even after fast acknowledgement, allow deliberate undo', (t) => {
  const { press, sync, commands, tick } = inputRound(t)
  press(4)
  tick(10)
  sync(1)
  tick(210)
  press(4)
  assert.equal(commands.length, 1)
  tick(200)
  press(4)
  assert.deepEqual(commands, [
    [4, 0],
    [4, 1],
  ])
})

test('Lights: no stale inputs across solved boards, replacement rounds, stalls or hidden tabs', (t) => {
  const { press, sync, commands, pending, tick, reset } = inputRound(t)
  press(1)
  press(2)
  sync(1, { blocked: true })
  press(3)
  tick(520)
  sync(2, { level: 2 })
  tick(500)
  assert.deepEqual(commands, [[1, 0]])
  press(4)
  press(5)
  sync(4, { level: 3 })
  tick(150)
  press(6)
  press(7)
  sync(0, { id: 2 })
  tick(150)
  press(1)
  press(2)
  tick(2000)
  sync(1, { id: 2 })
  press(7)
  press(8)
  sync(2, { id: 2 })
  reset()
  tick(500)
  assert.deepEqual(commands, [
    [1, 0],
    [4, 2],
    [6, 4],
    [1, 0],
    [7, 1],
  ])
  assert.deepEqual(pending.at(-1), [])
})

test('Lights: no duplicate hint or restore; a queued restore requires the latest board to permit it', (t) => {
  const { press, sync, commands, tick } = inputRound(t)
  press(HINT)
  press(HINT)
  press(1)
  tick(200)
  sync(1, { hint: 2 })
  press(3)
  press(RESTORE)
  tick(250)
  sync(2, { canRestore: false })
  assert.deepEqual(commands, [
    [HINT, 0],
    [3, 1],
  ])
  press(5)
  tick(350)
  sync(3, { canRestore: true })
  press(RESTORE)
  press(RESTORE)
  assert.deepEqual(commands.at(-1), [RESTORE, 3])
  assert.equal(commands.length, 4)
})

test('Lights: N, legacy H and R work on pad keys and buttons, never on text fields or modifiers', () => {
  for (const [code, action] of [
    ['KeyN', HINT],
    ['KeyH', HINT],
    ['KeyR', RESTORE],
  ]) {
    assert.equal(lightShortcut({ code, target: { closest: () => null } }), action)
    for (const flag of [
      'ctrlKey',
      'shiftKey',
      'altKey',
      'metaKey',
      'repeat',
      'isComposing',
      'defaultPrevented',
    ]) {
      assert.equal(lightShortcut({ code, [flag]: true }), null)
    }
    for (const target of [{ isContentEditable: true }, { closest: () => ({}) }]) {
      assert.equal(lightShortcut({ code, target }), null)
    }
  }
  assert.equal(lightShortcut({ code: 'KeyG' }), null)
})

test('Lights: match physical shortcuts and localized keys on keyboards without codes', () => {
  for (const [code, key, action] of [
    ['KeyN', 'т', HINT],
    ['KeyH', 'Р', HINT],
    ['KeyR', 'к', RESTORE],
  ]) {
    assert.equal(lightShortcut({ code, key }), action)
    assert.equal(lightShortcut({ key }), action)
    assert.equal(lightShortcut({ code: 'Unidentified', key }), action)
    assert.equal(lightShortcut({ key: code.at(-1) }), action)
    assert.equal(lightShortcut({ key, repeat: true }), null)
    assert.equal(lightShortcut({ key, shiftKey: true }), null)
    assert.equal(lightShortcut({ key, ctrlKey: true }), null)
    assert.equal(lightShortcut({ code: 'KeyQ', key }), null)
  }
})
