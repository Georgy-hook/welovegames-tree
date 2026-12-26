import { directory } from './social/directory.js'
import { shapes } from '../shared/baubles.mjs'
import { isPaint } from '../shared/paint.mjs'

const tiers = {
  common: ['Обычная', 'Common'],
  rare: ['Редкая', 'Rare'],
  epic: ['Эпическая', 'Epic'],
  legendary: ['Легендарная', 'Legendary'],
}
export const rarityName = (entry, t) => t(...tiers[entry.rarity])

// A late image response for an earlier selection cannot enable the next transfer.
export const previewReady = (entry, loadedKey) => !entry?.painted || entry.key === loadedKey

export const frameShape = (item) =>
  item.shape !== 'classic' && shapes.includes(item.shape) ? item.shape : null

export const slotKey = (item) =>
  item.x !== null ? item.id : [item.key, Number(item.shared), frameShape(item)].join(':')

export const isEmote = (e) => !!e.key?.startsWith('twitch_')
export const priority = (e) => (isEmote(e) ? (/^wlg/i.test(e.name) ? 0 : 2) : e.painted ? 1 : 3)

// Drawings are private additions to the owner's shelf, never shop stock.
// Include received originals too, keeping the newest designs first.
export function bagCatalog(catalog, items, lookup) {
  const extra = new Map()
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]
    if (!isPaint(item.key) || extra.has(item.key)) continue
    const entry = lookup(item)
    if (entry?.key === item.key && entry.painted) extra.set(item.key, entry)
  }
  if (!extra.size) return catalog
  for (const { key } of catalog) extra.delete(key)
  return extra.size ? catalog.concat([...extra.values()]) : catalog
}

// Only interchangeable items share a slot. Placed ornaments have unique locations.
export function stacks(items) {
  const slots = new Map()
  for (const item of items) {
    const id = slotKey(item)
    const group = slots.get(id)
    if (group) group.count++
    else slots.set(id, { item, count: 1 })
  }
  return [...slots.values()]
}

// Build once per inventory snapshot. Search results already specify design order.
export function inventoryIndex(items) {
  const designs = new Map()
  for (const slot of stacks(items)) {
    const key = slot.item.key
    if (!designs.has(key)) designs.set(key, [])
    designs.get(key).push(slot)
  }
  for (const slots of designs.values()) {
    slots.sort(
      ({ item: a }, { item: b }) =>
        Number(a.x !== null) - Number(b.x !== null) || Number(a.shared) - Number(b.shared),
    )
  }
  return (results, filter) => {
    const rows = []
    for (const { key } of results) {
      const slots = designs.get(key)
      if (!slots || (filter === 'copies' && slots.length === 1 && slots[0].count === 1)) continue
      for (const slot of slots) {
        if (filter === 'placed' && slot.item.x === null) continue
        if (filter === 'free' && slot.item.x !== null) continue
        rows.push(slot)
      }
    }
    return rows
  }
}

export function inventorySlots(items, results, filter) {
  return inventoryIndex(items)(results, filter)
}

export function collectionIndex(catalog) {
  const order = [...catalog].sort((a, b) => priority(a) - priority(b) || a.price - b.price)
  let find, lastQuery, scores
  return (query, filter, owned, sort) => {
    // Opening the shelf needs no fuzzy index. Filter and price changes reuse the last search.
    if (query !== lastQuery) {
      if (query.trim()) {
        // The filter says “Рисунки”, while the displayed name is “Авторский шарик”.
        find ??= directory(
          order.map((e) => ({
            id: e.key,
            name: e.painted ? e.name + ' рисунок рисунки painted' : e.name,
          })),
        )
        scores = find(query)
      } else scores = null
      lastQuery = query
    }
    const rows = order.filter(
      (e) =>
        (!scores || scores.has(e.key)) &&
        (filter !== 'gif' || e.animated) &&
        (filter !== 'channel' || priority(e) === 0) &&
        (filter !== 'fresh' || (!e.painted && !owned.has(e.key))) &&
        (filter !== 'painted' || e.painted) &&
        (filter !== 'local' || (!isEmote(e) && !e.painted)),
    )
    if (scores) rows.sort((a, b) => scores.get(a.key) - scores.get(b.key))
    if (sort === 'asc' || sort === 'desc')
      rows.sort((a, b) => (a.price - b.price) * (sort === 'asc' ? 1 : -1))
    return rows
  }
}
