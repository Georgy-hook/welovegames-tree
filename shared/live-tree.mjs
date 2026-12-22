// Shared copies are immutable and append-only. A contributor (or a new tab)
// can already have part of a broadcast. Never re-add that overlapping prefix.
export function worldDelta({ items, ...stats }, from) {
  return { ...stats, from, after: items[from - 1]?.id ?? null, items: items.slice(from) }
}

// null means a missing or conflicting prefix. Wait for a fresh snapshot
// instead of showing the new counters alongside an incomplete tree.
export function applyWorldDelta(world, delta) {
  const { from, after, items, ...stats } = delta
  const previous = world.items
  if (
    !Number.isSafeInteger(from) ||
    from < 0 ||
    from > previous.length ||
    (previous[from - 1]?.id ?? null) !== after ||
    stats.contribution < world.contribution ||
    stats.height < world.height ||
    from + items.length < previous.length
  )
    return null
  const overlap = previous.length - from
  for (let i = 0; i < overlap; i++) {
    if (previous[from + i].id !== items[i].id) return null
  }
  if (
    overlap === items.length &&
    stats.contribution === world.contribution &&
    stats.online === world.online &&
    stats.height === world.height
  )
    return world
  return {
    ...stats,
    items: overlap === items.length ? previous : previous.concat(items.slice(overlap)),
  }
}

// In a rush every player changes on every board. Omit repeated field names
// and profile data only for updates that can be described by this tuple.
export function growthCard({ id, treeRevision, height, contribution, color, secondary, species }) {
  return [id, treeRevision, height, contribution, color, secondary, species]
}

export function updatePlayers(players, changes) {
  for (const card of changes) {
    if (!Array.isArray(card)) players.set(card.id, card)
    else {
      const [id, treeRevision, height, contribution, color, secondary, species] = card
      players.set(id, {
        ...players.get(id),
        id,
        treeRevision,
        height,
        contribution,
        color,
        secondary,
        species,
      })
    }
  }
}
