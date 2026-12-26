import test from 'node:test'
import assert from 'node:assert/strict'
import { mutationBeat, planMutation } from '../src/tree/useMutationReveal.js'
import {
  mutations,
  MUTATION_DURATION_MS as end,
  MUTATION_IMPACT_MS as impact,
  REVEAL_LEAD_MS as lead,
} from '../shared/world-lab.mjs'

const revealAt = 1735100000000
const vote = { round: 6 }
const won = { ...vote, phase: 'done', outcome: 'won', winner: 'aurora', revealAt }

test('all eight forms use the same timeline regardless of the travel time of the verdict', () => {
  for (const { key } of mutations) {
    for (const elapsed of [-lead, -50, 0, impact - 1, impact, end - 1]) {
      const event = planMutation(vote, { ...won, winner: key }, revealAt + elapsed, 5000 + elapsed)
      assert.deepEqual(event, { key, round: 6, startedAt: 5000 })
    }
  }
})

test('a stream joining before the impact shows the previous crown on the same timeline', () => {
  const verdict = { ...won, previous: 'plum' }
  for (const ms of [-lead, 23, impact - 1])
    assert.equal(planMutation(null, verdict, revealAt + ms, 9200 + ms).startedAt, 9200)
  assert.equal(planMutation(null, verdict, revealAt + impact, 9200), null)
  assert.equal(planMutation(null, { ...verdict, previous: 'invalid' }, revealAt, 9200), null)
})

test('no replay of previous, invalid or unchanged results, including fresh page loads', () => {
  const plan = (patch, elapsed = 0) => planMutation(vote, { ...won, ...patch }, revealAt + elapsed, 200)
  assert.equal(planMutation(null, won, revealAt, 200), null)
  for (const patch of [
    { round: 7 },
    { phase: 'vote' },
    { winner: 'keep' },
    { winner: 'unknown' },
    { revealAt: undefined },
    { outcome: 'kept' },
    { outcome: 'tie' },
    { outcome: 'expired' },
  ])
    assert.equal(plan(patch), null)
  assert.equal(plan({}, end), null)
  assert.equal(plan({}, -lead - 5000), null)
})

test('a late packet jumps directly to the running beat and never delays the impact or end', () => {
  assert.deepEqual(mutationBeat(-1), { phase: 'waiting', next: 0 })
  assert.deepEqual(mutationBeat(0), { phase: 'rising', next: impact })
  assert.deepEqual(mutationBeat(impact - 0.01), { phase: 'rising', next: impact })
  assert.deepEqual(mutationBeat(impact), { phase: 'changed', next: end })
  assert.deepEqual(mutationBeat(end - 1), { phase: 'changed', next: end })
  assert.equal(mutationBeat(end), null)
})
