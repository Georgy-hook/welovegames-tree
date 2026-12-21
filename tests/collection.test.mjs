import test from 'node:test'
import assert from 'node:assert/strict'
import { collectionIndex, stacks } from '../src/collection.js'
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
