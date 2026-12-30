import { CROWN_IDS } from './genes.mjs'
import { expandBurst } from './bursts.mjs'
import { finishes } from './baubles.mjs'
import {
  figureIds,
  figureMask,
  packFigurePoses,
  unpackFigurePoses,
  packGnomeColors,
  unpackGnomeColors,
} from './figurines.mjs'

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
  let rowFinishes
  for (const item of packet.items) {
    const { id, key, x, y, shared, placedHeight, authorId, authorName, shape, finish } = item
    const row = [id, key, x, y, shared, placedHeight, authorId, authorName]
    if (shape !== undefined) row.push(shape)
    // Older v1 tabs reject a tenth column. Only add the optional list of
    // overrides for coloured copies, addressed relative to this packet.
    if (finish !== undefined) {
      if (!finishes.includes(finish)) return packet
      rowFinishes ??= []
      rowFinishes.push([rows.length, finish])
    }
    if (
      row.length + (finish === undefined ? 0 : 1) !== Object.keys(item).length ||
      row.includes(undefined)
    )
      return packet
    rows.push(row)
  }
  return { ...packet, items: rows, ...(rowFinishes && { rowFinishes }) }
}
function unpackItem(row) {
  const [id, key, x, y, shared, placedHeight, authorId, authorName, shape] = row
  const item = { id, key, x, y, shared, placedHeight, authorId, authorName }
  if (row.length === 9) item.shape = shape
  return item
}

// A vote changes only the public round. A mutation can also be the
// first packet with a genome, including on an otherwise empty tree.
function sameGenome(a, b) {
  return (
    a === b ||
    (a != null &&
      b != null &&
      a.species === b.species &&
      a.color === b.color &&
      a.secondary === b.secondary &&
      a.crown === b.crown &&
      a.tips === b.tips)
  )
}

// Round summaries are complete, so a batched update may skip revisions.
// Only a fresh snapshot can move a client back to an earlier round.
export function applyWorldStats(world, stats, items = world.items) {
  const revision = stats.lab?.revision
  if (
    (stats.lab != null && (!Number.isSafeInteger(revision) || revision < 1)) ||
    (revision ?? 0) < (world.lab?.revision ?? 0) ||
    stats.contribution < world.contribution ||
    stats.height < world.height
  )
    return null
  const unchanged = sameGenome(world.genome, stats.genome)
  if (
    items === world.items &&
    unchanged &&
    revision === world.lab?.revision &&
    stats.contribution === world.contribution &&
    stats.online === world.online &&
    stats.height === world.height
  )
    return world
  const next = { ...stats, items }
  if (unchanged && world.genome) next.genome = world.genome
  return next
}

// null means a missing or conflicting prefix. Wait for a fresh snapshot
// instead of showing the new counters alongside an incomplete tree.
export function applyWorldDelta(world, delta) {
  const { from, after, items, rowFinishes, ...stats } = delta
  const previous = world.items
  if (
    !Number.isSafeInteger(from) ||
    from < 0 ||
    from > previous.length ||
    (previous[from - 1]?.id ?? null) !== after ||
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
  if (overlap === items.length && rowFinishes === undefined) return applyWorldStats(world, stats)
  const suffix = items.slice(overlap)
  const appended = rows ? suffix.map(unpackItem) : suffix
  if (rowFinishes !== undefined) {
    if (!rows || !Array.isArray(rowFinishes)) return null
    let last = -1
    for (const entry of rowFinishes) {
      if (!Array.isArray(entry) || entry.length !== 2) return null
      const [index, finish] = entry
      if (
        !Number.isInteger(index) ||
        index <= last ||
        index >= items.length ||
        !finishes.includes(finish)
      )
        return null
      last = index
      if (index >= overlap) appended[index - overlap].finish = finish
      else if (previous[from + index].finish !== finish) return null
    }
  }
  if (!appended.length) return applyWorldStats(world, stats)
  return applyWorldStats(world, stats, previous.concat(appended))
}

// In a rush every player changes on every board. Omit repeated field names
// and profile data only for updates that can be described by this tuple.
export function growthCard({ id, treeRevision, height, contribution, color, secondary, species }) {
  return [id, treeRevision, height, contribution, color, secondary, species]
}

// Only v2 peers use the compact initial roster. Older tabs receive complete
// cards. Growth tuples keep their first seven fields. A changed decoration
// adds its revision alone as an optional final number, ignored by older tabs.
export const rosterVersion = 2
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
    const count =
      rosterFields.length +
      1 +
      [
        'twitchName',
        'crown',
        'tips',
        'grafts',
        'tinsel',
        'tinselKey',
        'decorRevision',
        'clearing',
        'lights',
        'figurines',
        'figurePoses',
        'gnomeColors',
      ].filter((key) => Object.hasOwn(player, key)).length
    if (
      Object.keys(player).length !== count ||
      !player.style ||
      Object.keys(player.style).length !== styleFields.length
    )
      return players
    const row = rosterFields.map((key) => player[key])
    for (const key of styleFields) row.push(player.style[key])
    if (row.includes(undefined)) return players
    // A new tree costs only two more bytes in the common case (",4").
    // Keep v2 backward-readable for sessions served by an older server.
    const crown = player.crown == null ? 0 : CROWN_IDS.indexOf(player.crown) + 1
    if ((!crown && player.crown != null) || (crown && player.grafts === undefined)) return players
    if (player.grafts !== undefined) row.push(crown)
    if (
      player.grafts ||
      player.tips ||
      player.tinsel ||
      player.tinselKey ||
      player.decorRevision != null ||
      player.clearing ||
      player.lights ||
      player.figurines
    ) {
      // Up to 4,500 pins at a 300-player join. Only the negotiated initial
      // roster packs coordinates. The normal profile and tree APIs stay identical.
      const trim = player.tinsel
      const tinsel = trim?.pins
        ? [trim.turns, trim.phase, trim.sag, ...trim.pins.flatMap(({ slot, x, y }) => [slot, x, y])]
        : trim
      // Extend the v2 extras object, preserving the final Twitch name and
      // avoiding any bytes on a starter tree. The crown already encodes 0 grafts.
      row.push({
        grafts: player.grafts || undefined,
        tips: player.tips,
        tinsel,
        tinselKey: player.tinselKey,
        d: player.decorRevision,
        c: player.clearing?.slice(),
        l: player.lights,
        f: player.figurines && figureMask(player.figurines),
        p: player.figurePoses && packFigurePoses(player.figurePoses),
        g: player.gnomeColors && packGnomeColors(player.gnomeColors),
      })
    }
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
    if (typeof row[i] === 'number') {
      const crown = row[i++]
      if (crown) player.crown = CROWN_IDS[crown - 1]
      player.grafts = 0
    }
    if (row[i] && typeof row[i] === 'object') {
      const {
        grafts,
        tips,
        tinsel,
        tinselKey,
        d: decorRevision,
        c: clearing,
        l: lights,
        f,
        p,
        g,
      } = row[i++]
      if (f) player.figurines = figureIds.filter((_, i) => f & (1 << i))
      if (p) player.figurePoses = unpackFigurePoses(p)
      if (g) player.gnomeColors = unpackGnomeColors(g)
      if (decorRevision != null) player.decorRevision = decorRevision
      if (clearing) player.clearing = [...clearing]
      if (lights) player.lights = lights
      if (tinselKey) player.tinselKey = tinselKey
      if (grafts !== undefined) player.grafts = grafts
      if (tips) player.tips = tips
      if (Array.isArray(tinsel)) {
        const [turns, phase, sag] = tinsel
        const pins = []
        for (let j = 3; j < tinsel.length; j += 3)
          pins.push({ slot: tinsel[j], x: tinsel[j + 1], y: tinsel[j + 2] })
        player.tinsel = { turns, phase, sag, pins }
      } else if (tinsel) player.tinsel = tinsel
    }
    if (i < row.length) player.twitchName = row[i]
    return player
  })
}

// v1 uses the immutable public tree seed as a short key only while unique.
// Colliding seeds always use the full UUID, regardless of tab or sort order.
export const growthRowsVersion = 1
const colors = ['green', 'blue', 'orange', 'violet', null]
const species = ['fir', 'spruce', 'pine']

export function indexSeed(index, { seed, id }) {
  if (Number.isSafeInteger(seed)) index.set(seed, index.has(seed) && index.get(seed) !== id ? null : id)
}

export function packGrowth(card) {
  const { seed, treeRevision, height, contribution, color, secondary, species: kind } = card
  const a = colors.indexOf(color)
  const b = colors.indexOf(secondary)
  const c = species.indexOf(kind)
  if (a < 0 || b < 0 || c < 0) return growthCard(card)
  return [seed, treeRevision, height, contribution, a, b, c]
}

export function updatePlayers(players, changes, seeds, batch) {
  for (const card of changes) {
    if (!Array.isArray(card)) {
      if (batch) {
        batch.growthOnly = false
        batch.changed = true
      }
      players.set(card.id, card)
      if (seeds) indexSeed(seeds, card)
      continue
    }
    let [id, treeRevision, height, contribution, color, secondary, kind] = card
    if (typeof id === 'number') {
      if (!seeds) {
        seeds = new Map()
        for (const p of players.values()) indexSeed(seeds, p)
      }
      id = seeds.get(id)
      color = colors[color]
      secondary = colors[secondary]
      kind = species[kind]
      if (!id || !color || secondary === undefined || !kind) return false
    }
    const previous = players.get(id)
    const decor = card[7]
    if (decor !== undefined && (!Number.isSafeInteger(decor) || decor < (previous?.decorRevision ?? 0)))
      return false
    const changedDecor = decor !== undefined && previous?.decorRevision !== decor
    if (typeof card[0] === 'number' && previous?.seed !== card[0]) return false
    // Negotiated rows can fall back to a UUID on collisions or new colours.
    // A growth tuple alone cannot restore the missing profile.
    if (!previous && batch?.negotiated) return false
    // A join or resync can already include the next scheduled growth batch.
    // Check every transmitted value. Full profiles always pass through.
    if (
      previous &&
      !changedDecor &&
      previous.treeRevision === treeRevision &&
      previous.height === height &&
      previous.contribution === contribution &&
      previous.color === color &&
      previous.secondary === secondary &&
      previous.species === kind
    )
      continue
    if (batch) {
      batch.changed = true
      // A revision without a growth contribution also carries hanging-item
      // changes (sale, move, theft). Let active visitors request them promptly.
      if (
        changedDecor ||
        (previous &&
          previous.treeRevision !== treeRevision &&
          previous.contribution === contribution &&
          previous.height === height)
      )
        batch.growthOnly = false
    }
    players.set(id, {
      ...previous,
      id,
      treeRevision,
      ...(changedDecor && { decorRevision: decor }),
      height,
      contribution,
      color,
      secondary,
      species: kind,
    })
  }
  return true
}

// Keep one private lookup per connection. Never mutate cards already rendered.
// A fresh roster replaces both indexes, even on a reconnect to another server.
export function listenPlayers(socket, render) {
  let players, seeds, revision, syncing
  socket.on('players', (rows, sequence) => {
    players = new Map()
    seeds = new Map()
    updatePlayers(players, unpackRoster(rows), seeds)
    revision = sequence
    syncing = false
    render(players, false)
  })
  socket.on('updates', (packet, sequence) => {
    if (syncing) return
    const changes = expandBurst(packet)
    const batch = { negotiated: revision !== undefined, growthOnly: true, changed: false }
    if (
      !players ||
      !Array.isArray(changes) ||
      (batch.negotiated && sequence !== revision + 1) ||
      !updatePlayers(players, changes, seeds, batch)
    ) {
      syncing = true
      socket.emit('syncPlayers')
      return
    }
    revision = sequence
    if (batch.changed) render(players, batch.growthOnly)
  })
}
