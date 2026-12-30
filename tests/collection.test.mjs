import test from 'node:test'
import assert from 'node:assert/strict'
import { collectionIndex, inventoryIndex, inventorySlots, stacks } from '../src/collection.js'
import { defaultLook, finishes, shapes } from '../shared/baubles.mjs'

test('stack only matching glass, including automatic Twitch designs with identical saved looks', () => {
  const item = { id: 'one', key: 'twitch_duck', shared: false, x: null }
  const look = defaultLook(item)
  assert.ok(shapes.slice(1).includes(look.shape))
  assert.ok(finishes.slice(1).includes(look.finish))
  assert.deepEqual(defaultLook({ key: item.key }), look)
  const adjacent = Array.from({ length: 15 }, (_, i) => defaultLook({ key: 'twitch_' + (12345 + i) }))
  assert.ok(new Set(adjacent.map((v) => v.shape)).size >= 4)
  assert.ok(new Set(adjacent.map((v) => v.finish)).size >= 6)
  const other = finishes.slice(1).find((key) => key !== look.finish)
  const rows = stacks([
    item,
    { ...item, id: 'two', ...look },
    { ...item, id: 'three', ...look, finish: other },
    { ...item, id: 'four', shape: 'classic' },
  ])
  assert.deepEqual(
    rows.map(({ item, count }) => [item.id, count]),
    [
      ['one', 2],
      ['three', 1],
      ['four', 1],
    ],
  )
  assert.deepEqual(defaultLook(rows[2].item), { shape: 'classic', finish: 'original' })
  assert.deepEqual(defaultLook({ key: 'toy1' }), { shape: 'classic', finish: 'original' })
  assert.deepEqual(defaultLook({ key: 'paint_design', shape: 'star' }), {
    shape: 'star',
    finish: 'original',
  })
})

const catalog = [
  { key: 'toy1', name: 'Колокольчик', price: 40 },
  { key: 'twitch_1', name: 'Kappa', price: 70 },
  { key: 'twitch_anim_3', name: 'wlgParty ✦', price: 180, animated: true },
  { key: 'twitch_3', name: 'wlgParty', price: 70 },
  { key: 'toy2', name: 'Котёнок', price: 70 },
]
test('collection prioritizes the channel, allows missing-only + price, and searches in both layouts', () => {
  const find = collectionIndex(catalog)
  const keys = (q = '', f = 'all', s = 'default') =>
    find(q, f, new Set(['twitch_1', 'twitch_3']), s).map((e) => e.key)
  assert.deepEqual(keys(), ['twitch_3', 'twitch_anim_3', 'twitch_1', 'toy1', 'toy2'])
  assert.deepEqual(keys('', 'fresh', 'desc'), ['twitch_anim_3', 'toy2', 'toy1'])
  assert.deepEqual(keys('Котенок'), ['toy2'])
  assert.deepEqual(keys('Rjntyjr'), ['toy2'])
  assert.deepEqual(keys('wlgPary', 'gif'), ['twitch_anim_3'])
  assert.deepEqual(keys('', 'channel'), ['twitch_3', 'twitch_anim_3'])
  assert.deepEqual(keys('кол', 'local'), ['toy1'])
})
test('stacks preserve all instance ids and never combine shared, placed or animated variants', () => {
  const items = Array.from({ length: 500 }, (_, i) => ({
    id: String(i),
    key: i === 12 ? 'twitch_anim_3' : 'twitch_3',
    shared: i === 9,
    x: i < 5 ? 0.35 : null,
  }))
  const slots = stacks(items)
  assert.equal(slots.length, 8)
  assert.equal(
    slots.reduce((n, s) => n + s.count, 0),
    500,
  )
  assert.equal(slots.find((s) => s.count > 1).item.id, '5')
  assert.equal(slots.find((s) => s.count > 1).count, 493)
  assert.equal(stacks(items.filter((i) => i.id !== '5')).find((s) => s.count > 1).item.id, '6')
  assert.equal(items.length, 500)
})
test('shapes split stacks, while legacy originals and explicit classic copies match', () => {
  const copy = (id, shape, shared = false, x = null) => ({ id, key: 'toy1', shape, shared, x })
  const items = [
    copy('legacy'),
    copy('red', 'heart'),
    copy('blue', 'drop'),
    copy('original', 'classic'),
    copy('spare', 'heart'),
    copy('shared', 'heart', true),
    copy('hung', 'heart', false, 0.4),
  ]
  const groups = (list) =>
    inventorySlots(list, catalog, 'copies').map(({ item, count }) => [item.id, count])
  assert.deepEqual(groups(items), [
    ['legacy', 2],
    ['red', 2],
    ['blue', 1],
    ['shared', 1],
    ['hung', 1],
  ])
  assert.deepEqual(groups(items.slice(2)), [
    ['blue', 1],
    ['original', 1],
    ['spare', 1],
    ['shared', 1],
    ['hung', 1],
  ])
  assert.deepEqual(groups(items.slice(1, 3)), [
    ['red', 1],
    ['blue', 1],
  ])
})
test('explicit price sort wins over name relevance without changing default search order', () => {
  const find = collectionIndex(catalog)
  const prices = (sort) => find('wlgParty', 'all', new Set(), sort).map((e) => e.price)
  assert.deepEqual(prices('desc'), [180, 70])
  assert.deepEqual(prices('asc'), [70, 180])
  assert.deepEqual(prices('default'), [70, 180])
})

test('duplicate filter counts the same design across placements and sharing states', () => {
  const items = [
    { id: 'placed', key: 'toy1', shared: false, x: 0.4 },
    { id: 'free', key: 'toy1', shared: false, x: null },
    { id: 'shared', key: 'toy2', shared: true, x: null },
    { id: 'spare', key: 'toy2', shared: false, x: null },
    { id: 'gif', key: 'twitch_anim_3', shared: false, x: null },
    { id: 'still', key: 'twitch_3', shared: false, x: null },
  ]
  const ids = (filter, list = items) => inventorySlots(list, catalog, filter).map((s) => s.item.id)
  assert.deepEqual(ids('copies'), ['free', 'placed', 'spare', 'shared'])
  assert.deepEqual(ids('placed'), ['placed'])
  assert.deepEqual(ids('free'), ['free', 'gif', 'still', 'spare', 'shared'])
  assert.deepEqual(ids('copies', items.slice(1)), ['spare', 'shared'])
  assert.deepEqual(
    inventorySlots(items, [catalog[0]], 'copies').map((s) => s.item.id),
    ['free', 'placed'],
  )
})

test('indexed bag follows search order and rebuilds after a stack is sold', () => {
  const items = Array.from({ length: 500 }, (_, i) => ({
    id: String(i),
    key: i < 498 ? 'toy1' : 'toy2',
    x: i === 499 ? 0.3 : null,
    shared: false,
  }))
  const rows = inventoryIndex(items)
  const reversed = catalog.toReversed()
  assert.deepEqual(
    rows(reversed, 'copies').map((s) => s.item.id),
    ['498', '499', '0'],
  )
  assert.deepEqual(
    rows(catalog, 'free').map((s) => s.item.id),
    ['0', '498'],
  )
  assert.deepEqual(rows([], 'all'), [])
  assert.equal(rows(catalog, 'all')[0].count, 498)
  const after = inventoryIndex(items.slice(1, 499))
  assert.deepEqual(
    after(catalog, 'copies').map((s) => s.item.id),
    ['1'],
  )
})

test('reusing a query does not freeze ownership, sorting or cleared results', () => {
  const search = collectionIndex(catalog)
  assert.equal(search('wlgParty', 'fresh', new Set(), 'asc').length, 2)
  assert.deepEqual(
    search('wlgParty', 'fresh', new Set(['twitch_3']), 'desc').map((e) => e.key),
    ['twitch_anim_3'],
  )
  assert.equal(search('   ', 'all', new Set()).length, catalog.length)
  assert.equal(search('wlgParty', 'gif', new Set()).length, 1)
})
