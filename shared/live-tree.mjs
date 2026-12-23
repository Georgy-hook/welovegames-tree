// Shared copies are immutable and append-only. A contributor (or a new tab)
// can already have part of a broadcast. Never re-add that overlapping prefix.
export function worldDelta({ items, ...stats }, from) {
  return { ...stats, from, after: items[from - 1]?.id ?? null, items: items.slice(from) }
}

// Only negotiated live append packets use tuples. Snapshots and old tabs
// keep all fields. A new item format falls back to the original packet.
export const worldRowsVersion = 1
export function packWorldDelta(packet) {
  if (packet.items.length < 2) return packet
  const rows = []
  for (const item of packet.items) {
    const { id, key, x, y, shared, placedHeight, authorId, authorName, shape } = item
    const row = [id, key, x, y, shared, placedHeight, authorId, authorName]
    if (shape !== undefined) row.push(shape)
    if (row.length !== Object.keys(item).length || row.includes(undefined)) return packet
    rows.push(row)
  }
  return { ...packet, items: rows }
}
function unpackItem(row) {
  const [id, key, x, y, shared, placedHeight, authorId, authorName, shape] = row
  const item = { id, key, x, y, shared, placedHeight, authorId, authorName }
  if (row.length === 9) item.shape = shape
  return item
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
  const rows = Array.isArray(items[0])
  if (rows && items.some((row) => !Array.isArray(row) || (row.length !== 8 && row.length !== 9)))
    return null
  for (let i = 0; i < overlap; i++) {
    if (previous[from + i].id !== (rows ? items[i][0] : items[i].id)) return null
  }
  if (
    overlap === items.length &&
    stats.contribution === world.contribution &&
    stats.online === world.online &&
    stats.height === world.height
  )
    return world
  if (overlap === items.length) return { ...stats, items: previous }
  const suffix = items.slice(overlap)
  return { ...stats, items: previous.concat(rows ? suffix.map(unpackItem) : suffix) }
}

// In a rush every player changes on every board. Omit repeated field names
// and profile data only for updates that can be described by this tuple.
export function growthCard({ id, treeRevision, height, contribution, color, secondary, species }) {
  return [id, treeRevision, height, contribution, color, secondary, species]
}

// Keep this layout fixed for v1 tabs, even if a future profile adds a slot.
// Only the initial players event uses it. Growth updates keep their 7 fields.
export const rosterVersion = 1
const rosterFields = [
  'id',
  'name',
  'avatar',
  'twitch',
  'topper',
  'treeRevision',
  'height',
  'votes',
  'contribution',
  'color',
  'secondary',
  'species',
  'seed',
  'online',
]
const styleFields = ['portrait', 'frame', 'banner', 'badge', 'title', 'ink']

export function packRoster(players) {
  const rows = []
  for (const player of players) {
    const count = rosterFields.length + 1 + Number(Object.hasOwn(player, 'twitchName'))
    if (
      Object.keys(player).length !== count ||
      !player.style ||
      Object.keys(player.style).length !== styleFields.length
    )
      return players
    const row = rosterFields.map((key) => player[key])
    for (const key of styleFields) row.push(player.style[key])
    if (row.includes(undefined)) return players
    if (player.twitchName !== undefined) row.push(player.twitchName)
    rows.push(row)
  }
  return rows
}

export function unpackRoster(players) {
  if (!Array.isArray(players[0])) return players
  return players.map((row) => {
    const player = { style: {} }
    let i = 0
    for (const key of rosterFields) player[key] = row[i++]
    for (const key of styleFields) player.style[key] = row[i++]
    if (i < row.length) player.twitchName = row[i]
    return player
  })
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
