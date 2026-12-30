import test from 'node:test'
import assert from 'node:assert/strict'
import { isPaint, paintEntry, paintUrl } from '../shared/paint.mjs'
import { defaultLook } from '../shared/baubles.mjs'
import {
  bagCatalog,
  collectionIndex,
  inventoryIndex,
  previewReady,
  rarityName,
} from '../src/collection.js'
import { giftSlots, selectedGift } from '../src/social/gifts.js'

const stock = Object.freeze([
  { key: 'toy1', name: 'Колокольчик', price: 40 },
  { key: 'twitch_1', name: 'Kappa', price: 70 },
  { key: 'twitch_anim_2', name: 'wlgParty', price: 180, animated: true },
])
const ru = (ru) => ru
const en = (_, en) => en
const lookup = ({ key }, t = ru) =>
  isPaint(key) ? paintEntry(key, t) : stock.find((entry) => entry.key === key) || stock[0]
const first = 'paint_d782be12-bacc-4676-9be6-000000000001'
const second = 'paint_d782be12-bacc-4676-9be6-000000000002'
const original = { key: first, id: 'one', x: null, shared: false, shape: 'heart' }
const received = { ...original, key: second, id: 'two' }
const bell = { id: 'bell', key: 'toy1', x: null, shared: false }
const keys = (entries) => entries.map(({ key }) => key)

test('only valid painted designs extend the bag, never the stock catalog or another bag', () => {
  const inventory = Object.freeze([bell, original, received])
  const bag = bagCatalog(stock, inventory, lookup)
  assert.deepEqual(keys(bag), [...keys(stock), second, first])
  assert.equal(bagCatalog(bag, inventory, lookup), bag)
  assert.equal(bagCatalog(stock, [bell], lookup), stock)
  assert.equal(
    bagCatalog(stock, [original], () => stock[0]),
    stock,
  )
  assert.equal(bagCatalog(stock, [{ key: 'paint_bad' }], assert.fail), stock)
  assert.equal(stock.length, 3)
  assert.deepEqual(keys(bagCatalog(stock, [received], lookup)), [...keys(stock), second])
  for (const t of [ru, en]) {
    const [entry] = bagCatalog([], [original], (item) => lookup(item, t))
    assert.equal(entry.image, paintUrl(first))
    assert.equal(entry.painted, true)
    assert.equal(entry.price, 450)
    assert.equal(rarityName(entry, t), t('Легендарная', 'Legendary'))
  }
})

test('painted filter, localized search and price order keep drawings distinct from stock', () => {
  for (const t of [ru, en]) {
    const bag = bagCatalog(stock, [original, received], (item) => lookup(item, t))
    const find = collectionIndex(bag)
    const results = (filter, query = '', sort = 'default') => keys(find(query, filter, new Set(), sort))
    assert.deepEqual(results('all'), ['twitch_anim_2', second, first, 'twitch_1', 'toy1'])
    assert.deepEqual(results('painted'), [second, first])
    assert.deepEqual(results('all', paintEntry(first, t).name), [second, first])
    assert.deepEqual(results('all', t('рисунки', 'painted')), [second, first])
    assert.deepEqual(results('painted', 'wlgParty'), [])
    assert.deepEqual(results('gif'), ['twitch_anim_2'])
    assert.deepEqual(results('channel'), ['twitch_anim_2'])
    assert.deepEqual(results('local'), ['toy1'])
    assert.deepEqual(results('fresh', '', 'asc'), keys(stock))
    assert.deepEqual(results('all', '', 'asc'), [...keys(stock), second, first])
    assert.deepEqual(results('all', '', 'desc').slice(0, 2), [second, first])
  }
})

test('two paintings in the same frame are separate originals and sharing does not count as a duplicate', () => {
  const items = [original, received, bell, { ...bell, id: 'spare' }]
  const results = bagCatalog(stock, items, lookup)
  const inBag = inventoryIndex(items)
  assert.deepEqual(inBag(results, 'copies'), [{ item: bell, count: 2 }])
  assert.deepEqual(
    inBag(results, 'free').map(({ item }) => item.id),
    ['bell', 'two', 'one'],
  )
  const placed = { ...received, x: 0.4, shared: true }
  const hanging = inventoryIndex([original, placed])
  assert.deepEqual(hanging(results, 'copies'), [])
  assert.deepEqual(hanging(results, 'placed'), [{ item: placed, count: 1 }])
  assert.deepEqual(hanging(results, 'free'), [{ item: original, count: 1 }])
})

test('gift picker resolves each stack once, keeps the painted image and never gifts a replacement', () => {
  let calls = 0
  const items = [bell, { ...bell, id: 'spare' }, original, received]
  const slots = giftSlots(items, (item) => {
    calls++
    return lookup(item)
  })
  assert.equal(calls, 3)
  assert.deepEqual(
    slots.map(({ entry }) => entry.key),
    [first, second, bell.key],
  )
  assert.equal(slots[2].count, 2)
  assert.equal(selectedGift(slots, null), undefined)
  const refreshed = { ...original }
  const selection = selectedGift(giftSlots([received, refreshed], lookup), original)
  assert.equal(selection.item, refreshed)
  assert.equal(selection.entry.image, paintUrl(first))
  assert.equal(selectedGift(giftSlots(items.slice(1), lookup), bell), undefined)
  for (const change of [
    { id: 'other' },
    { key: second },
    { x: 0.6 },
    { shared: true },
    { shape: 'drop' },
    { finish: 'sapphire' },
  ]) {
    assert.equal(selectedGift(giftSlots([{ ...original, ...change }], lookup), original), undefined)
  }
})

test('gift stacks and confirmation follow the visible glass, including unstyled emotes', () => {
  const emote = { ...bell, key: 'twitch_1' }
  const explicit = { ...emote, ...defaultLook(emote) }
  const other = { ...explicit, finish: explicit.finish === 'ruby' ? 'ice' : 'ruby' }
  const slots = giftSlots([emote, { ...explicit, id: 'twin' }, { ...other, id: 'new' }], lookup)
  assert.deepEqual(
    slots.map(({ count }) => count),
    [2, 1],
  )
  assert.equal(selectedGift(slots, explicit)?.item, emote)
  assert.equal(selectedGift(slots, other), undefined)
  assert.equal(
    selectedGift(giftSlots([{ ...other, x: 0.3 }], lookup), { ...explicit, x: 0.3 }),
    undefined,
  )
})

test('a late or failed preview never confirms another painted original', () => {
  assert.equal(previewReady(lookup(bell), null), true)
  assert.equal(previewReady(lookup(original), null), false)
  assert.equal(previewReady(lookup(received), first), false)
  assert.equal(previewReady(lookup(received), second), true)
})

test('a full bag keeps every unique painting without adding community copies or carrying image data', () => {
  const items = Array.from({ length: 500 }, (_, i) => ({
    ...original,
    id: String(i),
    key: first.slice(0, -12) + String(i).padStart(12, '0'),
    shared: true,
  }))
  const bag = bagCatalog(stock, items, lookup)
  const results = collectionIndex(bag)('', 'painted', new Set())
  assert.equal(results.length, items.length)
  assert.equal(new Set(results.map((entry) => entry.image)).size, items.length)
  assert.deepEqual(inventoryIndex(items)(results, 'copies'), [])
  assert.equal(giftSlots(items, lookup).length, items.length)
  assert.equal(
    items.some((item) => 'image' in item),
    false,
  )
})
