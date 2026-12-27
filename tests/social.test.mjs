import test from 'node:test'
import assert from 'node:assert/strict'
import { directory, rank, matches, hybrid } from '../src/social/directory.js'
import { geneDirectory } from '../src/social/trade.js'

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
    crown: 'oval',
    tips: 'frost',
    grafts: 2,
  })
  assert.equal(hybrid(tree, { species: 'spruce', color: 'blue' }).secondary, null)
  assert.equal(tree.secondary, 'orange')
})

test('typed handle and exact spelling outrank a similar name with a higher score', () => {
  const players = [
    { id: 'a', name: 'Frost', height: 250 },
    { id: 'b', name: 'Ёлка', twitchName: 'Frost', height: 100 },
    { id: 'c', name: 'Елка', height: 240 },
  ]
  const find = directory(players)
  const rows = rank(players, 'height')
  for (const [text, expected] of [
    ['@frost', 'b'],
    ['Frost', 'a'],
    ['Ёлка', 'b'],
    ['ЕЛКА', 'c'],
  ]) {
    assert.equal(matches(rows, find(text))[0].player.id, expected, text)
  }
})

test('an exact match outside the active list cannot suppress a short fuzzy search', () => {
  const find = directory([
    { id: 'a', name: 'Кот' },
    { id: 'b', name: 'Кит' },
  ])
  assert.deepEqual([...find('кот').keys()], ['a'])
  assert.deepEqual([...find('кот', new Set(['b'])).keys()], ['b'])
})

test('private friends keep bookmark order and skip missing accounts and self', () => {
  const people = geneDirectory(players, 'b')
  assert.deepEqual(people.friends(), [])
  assert.deepEqual(people.friends(['d', 'absent', 'b', 'a']), [players[3], players[0]])
  assert.equal(people.recipient('b'), undefined)
  assert.equal(people.recipient('d'), players[3])
})

test('gene search includes offline non-friends and matches handles without selecting another recipient', () => {
  const people = geneDirectory(players, 'b')
  assert.deepEqual(people.search(find, ''), [players[0], players[2], players[3]])
  assert.deepEqual(people.search(find, '@FrostFlake'), [players[0]])
  assert.equal(people.search(find, 'snow')[0], players[3])
  assert.equal(geneDirectory([...players].reverse(), 'b').recipient('c'), players[2])
  assert.equal(geneDirectory(players.slice(0, 2), 'b').recipient('c'), undefined)
})
