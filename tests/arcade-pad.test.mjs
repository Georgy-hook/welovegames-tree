import test from 'node:test'
import assert from 'node:assert/strict'
import {
  boardEdge,
  createPadFlash,
  createPadInput,
  directionOf,
  ignoreGameKey,
} from '../src/games/padInput.js'

function pad({ repeat = true, canMove = () => true } = {}) {
  const pending = new Map()
  const marks = new Set()
  const moves = []
  let now = 0
  const input = createPadInput({
    repeat,
    press(slot, stamp, held) {
      moves.push({ slot, stamp, held })
      return canMove()
    },
    mark(slot, active) {
      if (active) marks.add(slot)
      else marks.delete(slot)
    },
    schedule(callback, ms) {
      assert.equal(pending.size, 0, 'only one direction may repeat')
      pending.set(callback, now + ms)
      return callback
    },
    clear: (callback) => pending.delete(callback),
  })
  function tick(ms) {
    const end = now + ms
    while (pending.size) {
      const [[callback, time]] = pending
      if (time > end) break
      pending.delete(callback)
      now = time
      callback()
    }
    now = end
  }
  return { ...input, pending, moves, marks, tick, steps: () => moves.map(({ slot }) => slot) }
}

test('one continuous swipe changes direction without selecting a cell at the centre', () => {
  const input = pad()
  input.down(8, 3, 1)
  input.slide(8, 3, 2)
  input.slide(8, 'action', 3)
  input.tick(800)
  assert.equal(input.marks.size, 0)
  input.slide(8, 1, 4)
  assert.deepEqual([...input.marks], [1])
  input.tick(80)
  input.slide(8, 0, 5)
  input.slide(8, null, 6)
  input.up(8)
  input.tick(1000)
  assert.deepEqual(input.steps(), [3, 1, 0])
  assert.equal(input.marks.size, 0)
})

test('fingertip jitter over a gap is ignored, but a fresh tap always moves', () => {
  const input = pad()
  input.down(1, 2, 1)
  input.slide(1, null, 2)
  input.slide(1, 2, 3)
  input.up(1)
  input.down(1, 2, 4)
  input.up(1)
  input.tick(600)
  assert.deepEqual(input.steps(), [2, 2])
})

test('a queued quick tap replaces a held finger without repeating either key', () => {
  const input = pad()
  input.down(6, 2, 88)
  input.tick(270)
  input.tap('action', 358)
  input.slide(6, 1, 359)
  input.up(6)
  input.tick(800)
  assert.deepEqual(input.moves, [
    { slot: 2, stamp: 88, held: false },
    { slot: 'action', stamp: 358, held: false },
  ])
  assert.equal(input.marks.size, 0)
  assert.equal(input.pending.size, 0)
})

test('fast taps keep one visual strike at a time and clear it on reset or idle', () => {
  const strikes = new Set()
  const pending = new Map()
  const flash = createPadFlash(
    (slot, active) => {
      if (active) strikes.add(slot)
      else strikes.delete(slot)
    },
    (callback, ms) => {
      assert.equal(pending.size, 0)
      assert(ms > 33 && ms < 100)
      const handle = {}
      pending.set(handle, callback)
      return handle
    },
    (handle) => pending.delete(handle),
  )
  for (const slot of [0, 0, 'action', 3]) {
    flash.show(slot)
    assert.deepEqual([...strikes], [slot])
  }
  const [expire] = pending.values()
  expire()
  assert.equal(strikes.size, 0)
  flash.show(0)
  flash.reset()
  assert.equal(strikes.size, 0)
  assert.equal(pending.size, 0)
})

test('boards step immediately, repeat after a hold and stop at the edge', () => {
  let count = 0
  const input = pad({ canMove: () => ++count < 3 })
  input.down(2, 1, 12.5)
  input.tick(290)
  assert.deepEqual(input.moves, [{ slot: 1, stamp: 12.5, held: false }])
  input.tick(55)
  assert.deepEqual(input.steps(), [1, 1])
  input.tick(130)
  assert.equal(input.moves[2].held, true)
  assert.equal(input.pending.size, 0)
  input.slide(2, 0, 33)
  assert.deepEqual(input.steps(), [1, 1, 1, 0])
})

test('an action keeps the original press time and never repeats or turns into a move', () => {
  const input = pad()
  input.down(1, 2, 95)
  input.down(2, 'action', 96.125)
  input.up(1)
  input.tick(900)
  input.slide(2, 1, 98)
  input.slide(2, 'action', 99)
  input.tick(900)
  assert.deepEqual(input.moves, [
    { slot: 2, stamp: 95, held: false },
    { slot: 'action', stamp: 96.125, held: false },
  ])
  assert.equal(input.marks.size, 0)
})

test('releasing an older thumb cannot interrupt or resume another direction', () => {
  const input = pad()
  input.down(11, 0, 1)
  input.tick(270)
  input.down(12, 1, 2)
  input.slide(11, 2, 3)
  input.up(11)
  input.tick(150)
  assert.deepEqual(input.steps(), [0, 1])
  assert.deepEqual([...input.marks], [1])
  input.tick(190)
  input.up(12)
  input.tick(1000)
  assert.deepEqual(input.steps(), [0, 1, 1])
  assert.equal(input.marks.size, 0)
})

test('losing focus, resizing, cancellation or releasing off the pad clears a hold', () => {
  for (const stage of [100, 350, 700]) {
    for (const end of [
      (input) => input.reset(),
      (input) => input.up(8),
      (input) => input.slide(8, null),
    ]) {
      const input = pad()
      input.down(8, 0, 1)
      input.tick(stage)
      const count = input.moves.length
      end(input)
      input.tick(1200)
      input.up(8)
      input.slide(8, 2, 2)
      assert.equal(input.marks.size, 0)
      assert.equal(input.moves.length, count)
    }
  }
})

test('snake receives only real turns even on a long hold', () => {
  const input = pad({ repeat: false })
  input.down(5, 0, 1)
  input.tick(900)
  input.slide(5, 1, 2)
  input.tick(900)
  input.up(5)
  assert.deepEqual(input.steps(), [0, 1])
})

test('arrows and physical WASD work with English or Russian keyboard layouts', () => {
  for (const [direction, key] of ['Up', 'Right', 'Down', 'Left'].entries()) {
    assert.equal(directionOf({ key: 'Arrow' + key }), direction)
    assert.equal(directionOf({ code: 'Key' + 'WDSA'[direction] }), direction)
    assert.equal(directionOf({ key: 'ЦвыФ'[direction] }), direction)
  }
  assert.equal(directionOf({ code: 'KeyA', key: 'w' }), 3)
  assert.equal(directionOf({ key: 'Enter' }), -1)
})

test('controls leave browser shortcuts, hidden tabs and text editing alone', () => {
  for (const flag of ['ctrlKey', 'metaKey', 'altKey', 'isComposing', 'defaultPrevented']) {
    assert.equal(directionOf({ key: 'ArrowRight', [flag]: true }), -1)
  }
  assert.equal(ignoreGameKey({ key: 'Home', ctrlKey: true }, true), false)
  for (const target of [
    { ownerDocument: { hidden: true } },
    { isContentEditable: true },
    { closest: (query) => query.includes('input') },
    { closest: (query) => query.includes('[role="slider"]') },
    { closest: (query) => query.includes('[inert]') },
  ]) {
    assert.equal(directionOf({ key: 'ArrowDown', target }), -1)
    assert.equal(ignoreGameKey({ key: '1', target }), true)
  }
})

test('Home and End stay in the current row unless moving across the whole board', () => {
  assert.equal(boardEdge(7, 4, 12, false, false), 4)
  assert.equal(boardEdge(6, 4, 12, true, false), 7)
  assert.equal(boardEdge(8, 4, 10, true, false), 9)
  assert.equal(boardEdge(6, 4, 12, true, true), 11)
  assert.equal(boardEdge(7, 4, 12, false, true), 0)
})
