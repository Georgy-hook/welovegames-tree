import { test } from 'node:test'
import assert from 'node:assert/strict'
import { kinds, rulesFor } from '../shared/arcade.mjs'
import { roundProgress, finishTime } from '../src/games/arcadeProgress.js'
import { howTo, retryTip } from '../src/games/arcadeCopy.js'
import { arcadeCues } from '../src/games/arcadeCues.js'
import { lightWave } from '../src/games/lightsFeedback.js'

const ru = (s) => s
const en = (_, s) => s

test('Goals show confirmed progress toward the selected difficulty, including partial rewards', () => {
  for (const [kind, field] of Object.entries({
    memory: 'pairs',
    lights: 'cleared',
    catch: 'caught',
    snake: 'count',
    match: 'score',
    snow: 'mine',
  })) {
    for (const medal of [true, false]) {
      const { goal } = rulesFor(kind, medal)
      const round = { kind, medal }
      if (kind === 'snow' && !medal) {
        assert.equal(roundProgress(round), null)
        continue
      }
      assert.deepEqual(roundProgress(round), { goal, value: 0, left: goal })
      assert.deepEqual(roundProgress({ ...round, [field]: goal - 1 }), {
        goal,
        value: goal - 1,
        left: 1,
      })
      assert.deepEqual(roundProgress({ ...round, [field]: goal + 7 }), { goal, value: goal, left: 0 })
    }
  }
})

test('Only completed attempts get a tip. Missing points and gifts agree with difficulty and language', () => {
  for (const kind of kinds) {
    for (const result of ['win', 'offline', 'failed', 'busy', 'art', 'stalled', undefined]) {
      assert.equal(retryTip({ kind, result }, ru), '')
    }
    for (const medal of [true, false]) {
      const round = { kind, medal, result: kind === 'snow' ? 'draw' : 'timeout' }
      for (const t of [ru, en]) {
        const copy = retryTip(round, t)
        assert(copy && !/NaN|undefined|null/.test(copy))
        for (const [icon, line] of howTo(kind, medal, t))
          assert(icon && line && !/NaN|undefined|null/.test(line))
      }
    }
  }
  const match = { kind: 'match', score: 71, result: 'loss' }
  assert.match(retryTip(match, ru), /1 очка/)
  assert.match(retryTip({ ...match, medal: true }, ru), /13 очков/)
  const gifts = { kind: 'catch', result: 'timeout', caught: 11 }
  assert.match(retryTip(gifts, ru), /21 подарка/)
  assert.match(retryTip({ ...gifts, caught: 21 }, ru), /11 подарков/)
  assert.match(retryTip({ ...gifts, caught: 31 }, en), /1 gift short/)
  assert.match(retryTip({ kind: 'memory', pairs: 7, result: 'loss' }, ru), /Осталась 1 пара/)
  assert.match(retryTip({ kind: 'snake', count: 8, result: 'crash' }, ru), /укус/)
  assert.match(retryTip({ kind: 'snow', medal: true, mine: 6, result: 'draw' }, en), /2 more hits/)
  assert.doesNotMatch(retryTip({ kind: 'snow', mine: 6, result: 'draw' }, ru), /медал/)
})

test('Final actions have time to land before victory, without an extra gift hold or a phantom hit', () => {
  const cases = [
    [
      {
        kind: 'match',
        turn: 1,
        matchFx: {
          group: [0, 1, 2],
          size: 3,
          face: 0,
          tier: 1,
          double: true,
          final: true,
          duration: 370,
        },
      },
      'combo',
    ],
    [{ kind: 'snake', grew: true, count: 1, tick: 1, dir: 1 }, 'eat'],
    [{ kind: 'memory', pairs: 1, turn: 1, cards: [3, 3], streak: 1 }, 'pair'],
    [{ kind: 'lights', turn: 1, action: 'clear', lightFx: { wave: lightWave(4, true) } }, 'combo'],
    [{ kind: 'snow', turn: 12, mine: 8, hit: true }, 'hit'],
  ]
  for (const [g, cue] of cases) {
    const prev = { kind: g.kind, turn: 0, count: 0, tick: 0, mine: 7, pairs: 0 }
    if (g.kind === 'memory') Object.assign(prev, { first: 0, cards: [3, 0] })
    const calls = []
    const delay = 122
    const play = (name, _, ms = 0) => calls.push([name, ms])
    arcadeCues(prev, g, play, delay)
    assert.ok(
      calls.some(([name, ms]) => name === cue && ms < finishTime(g, delay)),
      g.kind,
    )
    arcadeCues(prev, { ...g, result: 'win' }, play)
    assert.equal(calls.at(-1)[0], 'win')
    assert.equal(calls.filter(([name]) => name === cue).length, 1)
  }
  assert.equal(finishTime({ kind: 'snow', hit: false }), 0)
  assert.equal(finishTime({ kind: 'catch' }), 0)
})
