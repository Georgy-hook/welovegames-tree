import { directory } from './social/directory.js'

export const isEmote = (e) => !!e.key?.startsWith('twitch_')
export const priority = (e) => (!isEmote(e) ? 2 : /^wlg/i.test(e.name) ? 0 : 1)

// Only interchangeable items share a slot. Placed ornaments have unique locations.
export function stacks(items) {
  const slots = new Map()
  for (const item of items) {
    const id = item.x !== null ? item.id : item.key + ':' + Number(item.shared)
    const group = slots.get(id)
    if (group) group.count++
    else slots.set(id, { item, count: 1 })
  }
  return [...slots.values()]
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
    if (sort === 'asc' || sort === 'desc')
      rows.sort((a, b) => (a.price - b.price) * (sort === 'asc' ? 1 : -1))
    if (scores) rows.sort((a, b) => scores.get(a.key) - scores.get(b.key))
    return rows
  }
}
