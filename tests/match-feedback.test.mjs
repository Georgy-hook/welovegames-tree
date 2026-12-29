import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchFeedback, playMatch } from '../src/games/matchFeedback.js'
import { finishTime } from '../src/games/arcadeProgress.js'

function clear(size, multiplier = 1, result) {
  const group = Array.from({ length: size }, (_, i) => i)
  const prev = {
    id: 'm',
    kind: 'match',
    board: Array(36).fill(3),
    choices: [group],
    turn: 1,
    score: 18,
    bonusSize: 6,
  }
  const gain = size * multiplier
  const g = {
    ...prev,
    board: Array(36).fill(0),
    turn: 2,
    picked: 0,
    gain,
    score: 18 + gain,
    result,
    multiplier,
    reset: true,
    end: 5000,
    received: 1000,
  }
  return { prev, g, fx: matchFeedback(prev, g) }
}

test('scatter follows the physical group, including a full board, independently of double points', () => {
  for (const [size, tier, clip] of [
    [3, 1, 'pop'],
    [5, 1, 'pop'],
    [6, 2, 'burst'],
    [9, 2, 'burst'],
    [10, 3, 'shower'],
    [36, 3, 'shower'],
  ]) {
    const { prev, g, fx } = clear(size, 2)
    assert.equal(fx.face, 3)
    assert.equal(fx.group, prev.choices[0])
    assert.equal(fx.size, size)
    assert.equal(fx.tier, tier)
    assert.equal(fx.double, true)
    assert.equal(fx.reset, true)
    assert.equal(fx.duration, clear(size).fx.duration)
    const played = []
    playMatch((_, options) => played.push(options), fx, g)
    assert.deepEqual(
      played.map(({ scatter }) => scatter),
      [clip, 'fall'],
    )
    assert.equal(played[1].cue.at - played[0].cue.at, 192)
    assert.equal(played[1].pan, 0)
    assert.ok(played[0].rate >= 0.9 && played[0].rate <= 1.2)
  }
})

test('a late acknowledgement owns the first accepted group even after another selection', () => {
  const { prev, g } = clear(3)
  prev.choices.push([9, 10, 11])
  assert.equal(matchFeedback(prev, g, 9).cell, 0)
  assert.equal(matchFeedback(prev, { ...g, picked: undefined }, 9).cell, 9)
  for (const delta of [
    { turn: 1 },
    { turn: 3 },
    { id: 'other' },
    { silent: true },
    { picked: 6 },
    { score: g.score + 1 },
    { gain: 4 },
    { result: 'timeout' },
    { result: 'failed' },
  ]) {
    assert.equal(matchFeedback(prev, { ...g, ...delta }), undefined)
  }
  assert.equal(matchFeedback(null, g), undefined)
  assert.equal(matchFeedback({ ...prev, result: 'loss' }, g), undefined)
})

test('only an actual refill lands, and the final sound fits before both results', () => {
  for (const result of ['win', 'loss']) {
    for (const size of [3, 6, 10]) {
      const { g, fx } = clear(size, 1, result)
      assert.equal(fx.final, true)
      assert.equal(fx.win, result === 'win')
      assert.equal(fx.reset, false)
      const accents = []
      playMatch((_, options) => accents.push(options), fx, { ...g, end: 999 })
      assert.equal(accents.length, 1)
      assert.equal(accents[0].cue.deadline, Infinity)
      const duration = finishTime({ ...g, matchFx: fx })
      assert(duration > fx.duration)
      assert(duration > [165, 397, 632][fx.tier - 1] / accents[0].rate)
    }
  }
  const { g, fx } = clear(3)
  const accents = []
  playMatch((_, options) => accents.push(options.scatter), fx, { ...g, end: g.received + 160 })
  assert.deepEqual(accents, ['pop'])
})
