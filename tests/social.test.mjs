import test from 'node:test'
import assert from 'node:assert/strict'
import { directory, rank, matches, hybrid } from '../src/social/directory.js'

const players = [
  { id: 'a', name: 'Ёлочка', twitchName: 'FrostFlake', height: 111, votes: 2, online: true },
  { id: 'b', name: 'Метель', height: 130, votes: 1, online: true },
  { id: 'c', name: 'Snowflake', height: 130, votes: 3, online: false },
  { id: 'd', name: 'Snow', height: 110, votes: 3, online: false },
]
const find = directory(players)
const rows = rank(players, 'height')

test('equal scores tie, online and search preserve global ranks', () => {
  assert.deepEqual(
    rows.map((row) => row.place),
    [1, 1, 3, 4],
  )
  assert.deepEqual(
    matches(rows, null, true).map((row) => row.place),
    [1, 3],
  )
  assert.deepEqual(
    matches(rows, find('snow')).map((row) => row.place),
    [4, 1],
  )
  assert.equal(matches(rows, find('snow'), true).length, 0)
  assert.deepEqual(
    rank(players, 'votes').map((row) => row.player.id),
    ['c', 'd', 'a', 'b'],
  )
  assert.deepEqual(
    players.map((p) => p.id),
    ['a', 'b', 'c', 'd'],
  )
})

test('handle, ё vs е, typo, case and wrong keyboard layout', () => {
  for (const [q, id] of [
    ['  @frostFLAKE', 'a'],
    ['елочка', 'a'],
    ['метиль', 'b'],
    ['SNOwFlke', 'c'],
    ['vtntkm', 'b'],
    ['ытщц', 'd'],
  ])
    assert.equal(matches(rows, find(q))[0]?.player.id, id, q)
  assert.equal(matches(rows, find('  ')), rows)
  assert.equal(matches(rows, find('незнакомец')).length, 0)
})

test('graft keeps original color, height and seed, replaces species and old secondary', () => {
  const tree = { seed: 234, color: 'blue', species: 'fir', height: 170, secondary: 'orange' }
  assert.deepEqual(hybrid(tree, { species: 'pine', color: 'green', seed: 42 }), {
    ...tree,
    secondary: 'green',
    species: 'pine',
  })
  assert.equal(hybrid(tree, { species: 'spruce', color: 'blue' }).secondary, null)
  assert.equal(tree.secondary, 'orange')
})
