import { directory } from './social/directory.js'
import { shapes } from '../shared/baubles.mjs'

export const frameShape = (item) =>
  item.shape !== 'classic' && shapes.includes(item.shape) ? item.shape : null

export const slotKey = (item) =>
  item.x !== null ? item.id : [item.key, Number(item.shared), frameShape(item)].join(':')

export const isEmote = (e) => !!e.key?.startsWith('twitch_')
export const priority = (e) => (!isEmote(e) ? 2 : /^wlg/i.test(e.name) ? 0 : 1)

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

// Count designs across stacks, including placed and previously shared instances.
export function inventorySlots(items, results, filter) {
  const positions = new Map(results.map((e, i) => [e.key, i]))
  const counts = new Map()
  for (const { key } of items) counts.set(key, (counts.get(key) || 0) + 1)
  return stacks(items)
    .filter(
      ({ item }) =>
        positions.has(item.key) &&
        (filter !== 'placed' || item.x !== null) &&
        (filter !== 'free' || item.x === null) &&
        (filter !== 'copies' || counts.get(item.key) > 1),
    )
    .sort(
      ({ item: a }, { item: b }) =>
        positions.get(a.key) - positions.get(b.key) ||
        Number(a.x !== null) - Number(b.x !== null) ||
        Number(a.shared) - Number(b.shared),
    )
}

export function collectionIndex(catalog) {
  const order = [...catalog].sort((a, b) => priority(a) - priority(b) || a.price - b.price)
  const find = directory(order.map((e) => ({ id: e.key, name: e.name })))
  return (query, filter, owned, sort) => {
    const scores = find(query)
    const rows = order.filter(
      (e) =>
        (!scores || scores.has(e.key)) &&
        (filter !== 'gif' || e.animated) &&
        (filter !== 'channel' || priority(e) === 0) &&
        (filter !== 'fresh' || !owned.has(e.key)) &&
        (filter !== 'local' || !isEmote(e)),
    )
    if (scores) rows.sort((a, b) => scores.get(a.key) - scores.get(b.key))
    if (sort === 'asc' || sort === 'desc')
      rows.sort((a, b) => (a.price - b.price) * (sort === 'asc' ? 1 : -1))
    return rows
  }
}
