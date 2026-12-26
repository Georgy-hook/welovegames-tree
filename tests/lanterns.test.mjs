import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clearingStatus,
  defaultLights,
  lanterns,
  lightClearing,
  readyLantern,
  sparkLimit,
} from '../shared/clearing.mjs'
import { discoveryKeys } from '../shared/discoveries.mjs'
import { nextReading } from '../src/tree/growthGuide.js'

test('any five distinct finds finish the clearing without a specific game, a vote or a purchase', () => {
  const keys = ['ice', 'aurora', 'berry', 'ice', 'aurora']
  for (let discoveries = 0; discoveries < 2 ** discoveryKeys.length; discoveries++) {
    const count = [...discoveries.toString(2)].filter((x) => x === '1').length
    const total = Math.min(5, count)
    let player = { food: 0, coins: 0, discoveries }
    for (const [i, key] of keys.entries()) {
      const { available, levels, spent } = clearingStatus(player)
      assert.equal(available, Math.max(0, total - i))
      assert.equal(spent, Math.min(i, total))
      const before = levels[lanterns.findIndex((l) => l.key === key)]
      const request = { type: 'kindle', key, before }
      const change = lightClearing(Object.freeze(player), request)
      if (i >= total) {
        assert.equal(change, null)
        continue
      }
      player = { ...player, ...change }
      Object.freeze(player.clearing)
      assert.equal(lightClearing(player, request), null)
    }
    assert.equal(player.food, Math.max(0, total - 2))
    assert.equal(player.coins, 0)
    assert.equal(clearingStatus(player).available, 0)
    assert.equal(readyLantern(player), null)
  }
  assert.equal(sparkLimit, 5)
})

test('old saves and empty bags, offering only a free feed that can be claimed now', () => {
  const old = { food: 0 }
  assert.deepEqual(clearingStatus(old), { levels: [0, 0, 0], earned: 0, spent: 0, available: 0 })
  assert.equal(readyLantern(old), null)
  assert.equal(readyLantern({ ...old, discoveries: 1 }), 'berry')
  assert.equal(readyLantern({ ...old, discoveries: 3, clearing: [0, 0, 1] }), 'aurora')
  assert.equal(readyLantern({ ...old, discoveries: 3, clearing: [1, 0, 0] }), null)
  assert.equal(readyLantern({ ...old, discoveries: 127, clearing: [1, 2, 2] }), null)
  assert.deepEqual(lightClearing(old, { type: 'lights', key: defaultLights }), { lights: defaultLights })
  for (const key of ['berry', 'ice', 'aurora', '', null, 'toString'])
    assert.equal(lightClearing(old, { type: 'lights', key }), null)
})

test('rapid growth readings stay with their tree and incoming bursts yield to a personal feed', () => {
  const first = nextReading(null, 'my', 110, 0, 110)
  assert.equal(first.reading, undefined)
  const one = nextReading(first, 'my', 120, 12, 120)
  const two = nextReading(one, 'my', 130, 24, 130)
  assert.equal(two.reading.from, 110)
  assert.equal(two.reading.to, 130)
  assert.equal(nextReading(two, 'friend', 900, 25, 130).reading, undefined)
  const world = nextReading(two, 'world', 220, 60, 130)
  assert.equal(world.reading, undefined)
  const start = nextReading(world, 'world', 230, 110, 130)
  const rush = nextReading(start, 'world', 850, 310, 130)
  assert.equal(rush.reading.at, start.reading.at)
  assert.equal(rush.reading.to, 850)
  const rest = nextReading(rush, 'world', 900, 2760, 130)
  assert.equal(rest.reading.at, start.reading.at)
  const feed = nextReading(rest, 'world', 900, 2860, 140)
  const ack = nextReading(feed, 'world', 910, 2880, 140)
  // The world total was already ahead at 2860. Fold the delayed public
  // packet into the same animation instead of sending a second flash.
  assert.equal(feed.reading.at, 2860)
  assert.equal(ack.reading.at, feed.reading.at)
  assert.equal(ack.reading.to, 910)
})
