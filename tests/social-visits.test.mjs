import test from 'node:test'
import assert from 'node:assert/strict'
import { prefs } from '../src/prefs.js'
import { crownFor } from '../src/tree/stages.js'
import { readVisits, recentVisits, rememberVisit, visitKey } from '../src/social/visits.js'

const card = (id, patch) => ({
  id,
  name: 'Пихта',
  height: 110,
  treeRevision: 1,
  color: 'blue',
  species: 'pine',
  seed: 39,
  ...patch,
})
const tree = (id, patch) => ({ ...card(id, patch), items: [{ id: 'toy' }] })
const ids = (owner) => readVisits(owner).map(({ id }) => id)

test('only successful visits to other trees persist, without names, profiles or inventory', () => {
  const owner = 'viewer'
  for (const invalid of [null, tree(owner), card('profile'), tree('bad', { treeRevision: -1 })])
    assert.equal(rememberVisit(owner, invalid), false)
  assert.equal(rememberVisit(null, tree('other')), false)
  assert.deepEqual(ids(owner), [])
  assert.equal(rememberVisit(owner, tree('a', { style: { frame: 'gold' } })), true)
  assert.equal(rememberVisit(owner, tree('a')), false)
  assert.deepEqual(ids(owner), ['a'])
  assert.deepEqual(ids('other viewer'), [])
  assert.deepEqual(Object.keys(readVisits(owner)[0]).sort(), [
    'decorRevision',
    'height',
    'id',
    'lights',
    'lit',
    'look',
    'treeRevision',
  ])
  assert.doesNotMatch(prefs.getItem(visitKey(owner)), /Пихта|items|frame|toy/)
})

test('six distinct visits survive reload, stale responses and concurrent refreshes from other tabs', () => {
  const owner = 'tabs'
  for (const id of 'abcdefg') rememberVisit(owner, tree(id))
  assert.deepEqual(ids(owner), [...'gfedcb'])
  assert.equal(rememberVisit(owner, tree('a', { treeRevision: 8 }), true), false)
  rememberVisit(owner, tree('e'))
  rememberVisit(owner, tree('f', { treeRevision: 4, height: 140 }), true)
  assert.deepEqual(ids(owner), [...'egfdcb'])
  assert.equal(rememberVisit(owner, tree('f', { treeRevision: 3 })), false)
  assert.equal(readVisits(owner)[2].height, 140)
  prefs.removeItem(visitKey(owner))
  assert.equal(rememberVisit(owner, tree('e', { treeRevision: 10 }), true), false)
  assert.deepEqual(ids(owner), [])
})

test('updated trees come first, with one badge each, even after both growth and decoration', () => {
  const owner = 'changes'
  for (const id of 'abcde') rememberVisit(owner, tree(id))
  const players = [
    card('a', { treeRevision: 3, height: 120, decorRevision: 1 }),
    card('b', { treeRevision: 2, topper: 'ice' }),
    card('c', { treeRevision: 2, height: 130 }),
    card('d', { treeRevision: 5, name: 'new name', contribution: 60, votes: 7, online: true }),
  ]
  const rows = readVisits(owner)
  const summary = recentVisits(rows, players)
  assert.equal(summary.changed, 3)
  assert.deepEqual(
    summary.entries.map(({ player, growth, outfit }) => [player.id, growth, outfit]),
    [
      ['c', 20, false],
      ['b', 0, true],
      ['a', 10, true],
      ['d', 0, false],
    ],
  )
  assert.equal(summary.entries.at(-1).player.name, 'new name')
  assert.equal(recentVisits(rows, players, 'b').changed, 2)
  assert.equal(recentVisits(rows, undefined).changed, 0)
  assert.equal(recentVisits(rows, [card('a', { treeRevision: 0, topper: 'ice' })]).changed, 0)
  rememberVisit(owner, tree('a', players[0]))
  assert.equal(recentVisits(readVisits(owner), players).changed, 2)
  assert.equal(recentVisits(readVisits(owner), [card('e')]).entries.length, 1)
})

test('only visible tree traits, topper, garland and ornament changes are news', () => {
  const owner = 'looks'
  const base = tree('fir')
  rememberVisit(owner, base)
  const compare = (patch) =>
    recentVisits(readVisits(owner), [card('fir', { treeRevision: 2, ...patch })]).changed
  for (const patch of [
    { online: true },
    { avatar: 'new', style: { frame: 'other' }, twitchName: 'Star' },
    { votes: 5, grafts: 3, contribution: 4 },
    { secondary: null, topper: 'gold', crown: crownFor(base).id },
    { tinselKey: 'ruby', tinsel: { turns: 0, sag: 30, phase: 10 } },
    { tinselHidden: true, tinsel: { turns: 1 } },
  ])
    assert.equal(compare(patch), 0)
  for (const patch of [
    { species: 'spruce' },
    { color: 'green' },
    { tips: 'amber' },
    { secondary: 'orange' },
    { topper: 'moon' },
    { tinsel: { turns: 2, phase: 12, sag: 25 } },
    { decorRevision: 1 },
  ])
    assert.equal(compare(patch), 1)
  const [legacy] = readVisits(owner)
  delete legacy.decorRevision
  prefs.setItem(visitKey(owner), JSON.stringify([legacy]))
  assert.equal(compare({ decorRevision: 15 }), 0)
})

test('garland pins compare by position and stable slot, independent of property order', () => {
  const owner = 'pins'
  const pins = [
    { slot: 2, x: 25, y: 62 },
    { slot: 4, x: 30, y: 50 },
  ]
  const tinsel = { turns: 1, sag: 35, phase: 18, pins }
  rememberVisit(owner, tree('fir', { tinsel }))
  const rows = readVisits(owner)
  const compare = (patch) => recentVisits(rows, [card('fir', { treeRevision: 2, ...patch })]).changed
  assert.equal(compare({ tinsel: { ...tinsel, pins: [pins[1], { x: 25, y: 62, slot: 2 }] } }), 0)
  assert.equal(compare({ tinsel: { ...tinsel, pins: [pins[0], { slot: 4, x: 30, y: 51 }] } }), 1)
  assert.equal(compare({ tinsel, tinselKey: 'another' }), 1)
  assert.equal(compare({ tinsel: { ...tinsel, turns: 0 } }), 1)
})

test('a different light set or a completed lantern counts once, partial progress stays quiet', () => {
  const owner = 'lights'
  rememberVisit(owner, tree('pine'))
  const compare = (patch) =>
    recentVisits(readVisits(owner), [card('pine', { treeRevision: 3, ...patch })])
  assert.equal(compare({ lights: 'honey', clearing: [0, 1, 1] }).changed, 0)
  for (const clearing of [
    [1, 0, 0],
    [0, 2, 0],
    [0, 0, 2],
  ]) {
    const result = compare({ clearing })
    assert.equal(result.changed, 1)
    assert.equal(result.entries[0].lights, true)
    assert.equal(result.entries[0].outfit, false)
  }
  assert.equal(compare({ lights: 'berry' }).changed, 1)
  rememberVisit(owner, tree('pine', { treeRevision: 2, lights: 'berry', clearing: [1, 0, 0] }))
  assert.equal(compare({ lights: 'berry', clearing: [1, 1, 0] }).changed, 0)
  assert.equal(compare({ votes: 14 }).changed, 0)
  assert.equal(compare({ lights: 'honey', clearing: [1, 0, 0] }).changed, 1)
  assert.equal(compare({ lights: 'ice', clearing: [1, 2, 2], height: 170, decorRevision: 4 }).changed, 1)
  const [legacy] = readVisits(owner)
  delete legacy.lit
  delete legacy.lights
  prefs.setItem(visitKey(owner), JSON.stringify([legacy]))
  assert.equal(compare({ lights: 'aurora', clearing: [1, 2, 2] }).changed, 0)
  rememberVisit(owner, tree('pine', { treeRevision: 2, lights: 'berry', clearing: [1, 0, 0] }))
  assert.equal(compare({ lights: 'aurora', clearing: [1, 2, 2] }).changed, 1)
})

test('blocked storage keeps visits in this tab, and corrupt data cannot break rankings', () => {
  // No window in Node, so the real prefs abstraction uses its blocked-storage fallback.
  const owner = 'blocked'
  const key = visitKey(owner)
  for (const bad of ['{', '{}', 'false', '[null]', 'x'.repeat(20000)]) {
    prefs.setItem(key, bad)
    assert.deepEqual(readVisits(owner), [])
  }
  rememberVisit(owner, tree('a'))
  const [good] = readVisits(owner)
  const invalid = { ...good, id: 'bad', look: '[missing' }
  prefs.setItem(
    key,
    JSON.stringify([null, invalid, { ...good, id: owner }, good, good, { ...good, id: '' }]),
  )
  assert.deepEqual(ids(owner), ['a'])
})
