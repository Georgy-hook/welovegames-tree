import { test } from 'node:test'
import assert from 'node:assert/strict'
import { snake } from '../server/snake.mjs'
import { ahead, commitDelay, edgeCrossing, mealStreak, size, streakSteps } from '../shared/snake.mjs'
import { streakFuse } from '../src/games/snakePath.js'

const meal = (tick, count, id = 'a') => ({ id, count, tick, grew: true })

test('the fuse follows only the current glide, including ice, a late packet and a stalled head', () => {
  const first = meal(10, 1)
  const streak = mealStreak(null, first)
  const at = (tick, interval, now, step = 1) =>
    streakFuse(streak, first, { tick }, { tick: tick + step, interval }, 1000, now)
  assert.deepEqual(at(10, 260, 1000), { remaining: 12, target: 11, duration: 260 })
  assert.deepEqual(at(11, 350, 1050), { remaining: 11, target: 10, duration: 300 })
  assert.deepEqual(at(11, 350, 1290), { remaining: 11, target: 10, duration: 60 })
  assert.deepEqual(at(12, 350, 2000, 0), { remaining: 10, target: 10, duration: 0 })
  assert.deepEqual(at(21, 260, 1000), { remaining: 1, target: 0, duration: 260 })
  assert.equal(at(22, 260, 1000), null)
  assert.equal(at(9, 260, 1000), null)
})

test('the last possible meal relights the fuse only once confirmed', () => {
  const first = mealStreak(null, meal(10, 1))
  const next = meal(22, 2)
  const frame = { tick: 23, interval: 260 }
  const read = (streak) => streakFuse(streak, next, next, frame, 1000, 1000)
  assert.equal(read(null), null)
  assert.equal(read(first), null)
  const relit = mealStreak(first, next)
  assert.equal(relit.chain, 2)
  assert.equal(read(relit).remaining, streakSteps)
  assert.deepEqual(read(mealStreak(relit, next)), read(relit))
})

test('a meal on the 12th step still extends a streak, with no score or speed dependence', () => {
  const first = mealStreak(null, meal(7, 1))
  assert.equal(streakSteps, 12)
  const second = mealStreak(first, { ...meal(19, 2), shield: 7, slow: 14, earned: 0 })
  assert.equal(second.chain, 2)
  const third = mealStreak(second, meal(24, 3))
  assert.equal(third.chain, 3)
  assert.equal(mealStreak(third, meal(37, 4)).chain, 1)
})

test('duplicates, delayed echoes, missed meals and a new round cannot inflate a streak', () => {
  const first = mealStreak(null, meal(4, 1))
  const second = mealStreak(first, meal(10, 2))
  for (const packet of [meal(10, 2), meal(4, 1), meal(11, 2), { ...meal(12, 3), grew: false }])
    assert.equal(mealStreak(second, packet), second)
  assert.equal(mealStreak(second, meal(12, 4)).chain, 1)
  assert.equal(mealStreak(second, meal(12, 3, 'b')).chain, 1)
  assert.equal(mealStreak(second, { id: 'b', tick: 0, count: 0 }), null)
})

test('a series counts real server steps through speed changes, the wrap and the final bite', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  const game = { medal: true }
  const results = []
  snake(game, { send() {}, finish: (_, result, coins) => results.push({ result, coins }) })
  const s = game.state
  let record = null
  for (let count = 1; count <= 10; count++) {
    // Take exactly twelve steps between the first two meals and six
    // thereafter. Only the food location is forced, never the timing.
    const route = count === 2 ? [1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2] : [1, 1, 1, 2, 2, 2]
    s.food = route.reduce(ahead, s.body[0])
    for (const dir of route) {
      if (dir !== s.dir) game.move(dir)
      t.mock.timers.tick(s.tick ? s.interval : 2000 + commitDelay)
      record = mealStreak(record, s)
    }
    assert.equal(s.count, count)
    assert.equal(record.chain, count)
  }
  assert.deepEqual(results, [{ result: 'win', coins: 36 }])
})

test('the same pair of edge guides remains visible before and during all 48 crossings', () => {
  for (const dir of [0, 1, 2, 3]) {
    for (let i = 0; i < size; i++) {
      const exit = [i, (i + 1) * size - 1, size * (size - 1) + i, i * size][dir]
      const entry = ahead(exit, dir)
      const previous = ahead(exit, (dir + 2) % 4)
      const expected = { exit, entry, dir }
      const approach = { dir, tick: 8, body: [previous] }
      const leaving = { dir, tick: 9, body: [exit, previous] }
      const arriving = { dir, tick: 10, body: [entry, exit] }
      assert.deepEqual(edgeCrossing(approach, [], approach), expected)
      assert.deepEqual(edgeCrossing(leaving, [], approach), expected)
      assert.deepEqual(edgeCrossing(arriving, [], leaving), expected)
      assert.equal(edgeCrossing(arriving, [], arriving), undefined)
    }
  }
})

test('a queued turn updates the rim immediately, a bite blocks a later exit', () => {
  const frame = { dir: 1, tick: 6, body: [34, 33] }
  assert.deepEqual(edgeCrossing(frame, [], frame), { exit: 35, entry: 24, dir: 1 })
  assert.equal(edgeCrossing(frame, [0], frame), undefined)
  assert.equal(edgeCrossing(frame, [], frame, 35), undefined)
  assert.deepEqual(edgeCrossing(frame, [], frame, 24), { exit: 35, entry: 24, dir: 1 })
  const corner = { dir: 0, tick: 7, body: [11, 23] }
  assert.deepEqual(edgeCrossing(corner, [1], corner), { exit: 11, entry: 0, dir: 1 })
})
