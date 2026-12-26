import test from 'node:test'
import assert from 'node:assert/strict'
import { prefs } from '../src/prefs.js'
import { crownFor } from '../src/tree/stages.js'
import { readVisits, recentVisits, rememberVisit, trackVisit, visitKey } from '../src/social/visits.js'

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
const tree = (id, patch) => ({ items: [{ id: 'toy' }], ...card(id, patch) })
const ids = (owner) => readVisits(owner).map(({ id }) => id)
const placed = (id, patch) => ({ id, key: 'toy1', x: 0.53, y: 0.65, ...patch })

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
    'scene',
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

test('postcard scenery survives changing ranks, reading updates and returning to the same player', () => {
  const owner = 'postcards'
  for (const id of 'abcdefg') rememberVisit(owner, tree(id))
  const rows = readVisits(owner)
  assert.deepEqual(rows.map(({ scene }) => scene).sort(), [0, 0, 1, 1, 2, 2])
  const players = rows.map((row) => card(row.id))
  const target = players.at(-1)
  const updated = { ...target, treeRevision: 3, height: 140 }
  const entry = recentVisits(
    rows,
    players.map((p) => (p.id === target.id ? updated : p)),
  ).entries[0]
  assert.equal(entry.player.id, target.id)
  assert.equal(entry.scene, rows.at(-1).scene)
  rememberVisit(owner, tree(target.id, updated))
  assert.equal(readVisits(owner)[0].scene, entry.scene)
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

test('active visit compares the last opened tree before marking it seen, even on effect replay', () => {
  const owner = 'active'
  const old = tree('fir', { items: [placed('kept'), placed('gone')] })
  const guest = tree('fir', {
    height: 140,
    treeRevision: 4,
    items: [
      placed('kept', { x: 0.24, shape: 'bell', shared: true }),
      placed('new'),
      placed('gift', { x: null, y: null }),
      placed('world-copy', { authorId: 'other' }),
    ],
  })
  rememberVisit(owner, old)
  const visit = trackVisit(null, owner, guest)
  assert.deepEqual(visit.active, { id: 'fir', from: 110, to: 140, newIds: new Set(['new']) })
  assert.equal(recentVisits(readVisits(owner), [guest]).changed, 0)
  assert.equal(trackVisit(visit, owner, guest), visit)
  assert.equal(trackVisit(visit, owner, old), visit)
  assert.equal(trackVisit(visit, owner, null), null)
  assert.equal(trackVisit(null, owner, guest).active, null)
  const raw = prefs.getItem(visitKey(owner))
  assert.doesNotMatch(raw, /world-copy|gift|gone|toy1|0.24|shape|shared|kept.*kept/)
  assert.deepEqual(readVisits(owner)[0].hung, ['kept', 'new'])
})

test('live revisions keep the original baseline and stable highlights until a real change', () => {
  const owner = 'live'
  const base = tree('fir', { items: [placed('first')] })
  rememberVisit(owner, base)
  const guest = { ...base, treeRevision: 2, items: [placed('first'), placed('second')] }
  const start = trackVisit(null, owner, guest)
  assert.deepEqual(start.active, { id: 'fir', from: 110, to: 110, newIds: new Set(['second']) })
  const moved = trackVisit(start, owner, {
    ...guest,
    votes: 5,
    treeRevision: 3,
    items: [placed('second', { shared: true }), placed('first', { x: 0.49, shape: 'star' })],
  })
  assert.equal(moved.active, start.active)
  const grown = trackVisit(moved, owner, { ...guest, treeRevision: 4, height: 120 })
  assert.equal(grown.active.newIds, start.active.newIds)
  assert.equal(grown.active.to, 120)
  const newer = trackVisit(grown, owner, {
    ...guest,
    treeRevision: 5,
    height: 130,
    items: [placed('third'), placed('first')],
  })
  assert.deepEqual(newer.active, { id: 'fir', from: 110, to: 130, newIds: new Set(['third']) })
  assert.deepEqual(start.active.newIds, new Set(['second']))
  const removed = trackVisit(newer, owner, { ...base, treeRevision: 6, height: 130 })
  assert.deepEqual(removed.active, { id: 'fir', from: 110, to: 130, newIds: new Set() })
  assert.equal(readVisits(owner)[0].height, 130)
})

test('first visits never highlight, empty trees have a known baseline, moves and copies stay quiet', () => {
  const owner = 'empty'
  const first = trackVisit(null, owner, tree('pine', { items: [] }))
  assert.equal(first.active, null)
  const second = tree('pine', { treeRevision: 2, items: [placed('a')] })
  const firstLive = trackVisit(first, owner, second)
  assert.equal(firstLive.active, null)
  const guest = tree('pine', { treeRevision: 3, items: [placed('a', { x: 0.28, shared: true })] })
  assert.equal(trackVisit(null, owner, guest).active, null)
  assert.equal(trackVisit(null, owner, { ...guest, treeRevision: 4, items: [] }).active, null)
  const next = trackVisit(null, owner, { ...guest, treeRevision: 5 })
  assert.deepEqual([...next.active.newIds], ['a'])
})

test('legacy or corrupt ornament snapshots allow growth without claiming every decoration is new', () => {
  const owner = 'legacy'
  const guest = tree('fir', { items: [placed('a'), placed('b')] })
  rememberVisit(owner, guest)
  const [saved] = readVisits(owner)
  for (const hung of [undefined, 'not an array', ['a', null], Array(151).fill('other')]) {
    prefs.setItem(visitKey(owner), JSON.stringify([{ ...saved, hung }]))
    const visit = trackVisit(null, owner, { ...guest, treeRevision: 2, height: 130 })
    assert.deepEqual(visit.active, { id: 'fir', from: 110, to: 130, newIds: new Set() })
  }
  delete saved.hung
  prefs.setItem(visitKey(owner), JSON.stringify([saved]))
  assert.equal(trackVisit(null, owner, guest).active, null)
  assert.deepEqual(readVisits(owner)[0].hung, ['a', 'b'])
})

test('an active comparison does not follow another tab or cross account and guest switches', () => {
  const owner = 'local'
  const base = tree('fir', { items: [] })
  const guest = { ...base, treeRevision: 3, height: 130, items: [placed('fresh')] }
  rememberVisit(owner, base)
  const session = trackVisit(null, owner, guest)
  rememberVisit(owner, { ...guest, height: 170, treeRevision: 7 })
  rememberVisit(owner, tree('birch'))
  const late = trackVisit(session, owner, { ...guest, treeRevision: 4 })
  assert.equal(late.active, session.active)
  assert.equal(readVisits(owner)[1].height, 170)
  const stale = trackVisit(null, owner, guest)
  assert.equal(stale.active, null)
  const switchGuest = trackVisit(session, owner, tree('other'))
  assert.equal(switchGuest.active, null)
  const switchOwner = trackVisit(session, 'another', guest)
  assert.equal(switchOwner.active, null)
  assert.deepEqual(ids('another'), [])
  assert.equal(trackVisit(switchOwner, 'another', { ...guest, treeRevision: 9 }).active, null)
  assert.deepEqual(ids('another'), [])
  const noAccount = trackVisit(session, undefined, guest)
  const retry = trackVisit(noAccount, undefined, { ...guest, treeRevision: 10 })
  trackVisit(retry, 'another', guest)
  assert.deepEqual(ids('another'), [])
  const home = trackVisit(retry, 'another', null)
  assert.equal(trackVisit(home, 'another', guest).active, null)
  assert.deepEqual(ids('another'), ['fir'])
})

test('six full trees retain exact UUIDs, including IDs differing by only their final digit', () => {
  const owner = 'full'
  const items = Array.from({ length: 150 }, (_, i) =>
    placed('d782be12-bacc-4676-9be6-' + String(i).padStart(12, '0')),
  )
  for (const id of 'abcdef') rememberVisit(owner, tree(id, { height: 5000, items }))
  const saved = readVisits(owner)
  assert.equal(saved.length, 6)
  assert.ok(saved.every((row) => row.hung.length === 150))
  assert.ok(prefs.getItem(visitKey(owner)).length < 40000)
  const fresh = 'd782be12-bacc-4676-9be6-000000000150'
  const visit = trackVisit(
    null,
    owner,
    tree('a', {
      treeRevision: 2,
      height: 5000,
      items: [placed(fresh), ...items.slice(1)],
    }),
  )
  assert.deepEqual([...visit.active.newIds], [fresh])
})
