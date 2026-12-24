import test from 'node:test'
import assert from 'node:assert/strict'
import { directory, rank, matches, hybrid } from '../src/social/directory.js'
import { tradeSelection, resolveTrade } from '../src/social/trade.js'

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

test('offer selection follows stable identities, not list positions or a new price from the same donor', () => {
  const first = { player: { id: 'a' }, offer: { id: '1', price: 0 } }
  const next = { player: { id: 'b' }, offer: { id: '2', price: 15 } }
  const selection = tradeSelection({ incoming: [first, next] }, 'incoming', 'a')
  const resolve = (incoming) => resolveTrade({ incoming }, selection).row
  assert.equal(resolve([next, first]), first)
  assert.equal(resolve([next]), undefined)
  assert.equal(resolve([{ player: first.player, offer: { id: '3', price: 120 } }]), undefined)
  assert.equal(resolve([]), undefined)
})

test('a recipient disappearing from the draft list does not redirect the offer', () => {
  const compose = players.map((player) => ({ player }))
  const selection = tradeSelection({ compose }, 'compose', 'c')
  assert.equal(resolveTrade({ compose: [...compose].reverse() }, selection).row.player.id, 'c')
  assert.equal(resolveTrade({ compose: compose.slice(0, 2) }, selection).row, undefined)
})
