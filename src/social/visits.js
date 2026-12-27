import { lanterns, lanternLevel, defaultLights } from '../../shared/clearing.mjs'
import { treeLimit } from '../../shared/ornaments.mjs'
import { DEFAULT_TINSEL } from '../../shared/tinsels.mjs'
import { packFigurePoses, packGnomeColors } from '../../shared/figurines.mjs'
import { prefs } from '../prefs.js'
import { crownFor } from '../tree/stages.js'

const limit = 6
const landscapes = 3

// Keep the same scenery on a postcard and its profile when the visit list
// reorders. Prefer a different landscape from the most recent visits.
function chooseScene(rows) {
  const count = Array(landscapes).fill(0)
  for (const row of rows) count[row.scene]++
  const smallest = Math.min(...count)
  const order = Array.from(count.keys()).filter((i) => count[i] === smallest)
  for (const row of rows) {
    if (order.length === 1) break
    const index = order.indexOf(row.scene)
    if (index !== -1) order.splice(index, 1)
  }
  return order[0]
}
const maxHanging = treeLimit(Number.MAX_SAFE_INTEGER)
const maxIdLength = 80
// At most six trees with 150 UUIDs each, plus the existing public snapshots.
// Include the full precision of 15 poses, pinned garlands and hat colors.
const lookLimit = 2048
const storageLimit = 16384 + limit * (lookLimit + maxHanging * (maxIdLength + 3))
const empty = { entries: [], changed: 0 }
const validId = (id) => typeof id === 'string' && id.length > 0 && id.length <= maxIdLength
const revision = (value) => Number.isSafeInteger(value) && value >= 0
const validTree = (p) =>
  validId(p?.id) && revision(p.treeRevision) && Number.isSafeInteger(p.height) && p.height > 0
const palettes = new Set([defaultLights, ...lanterns.map(({ key }) => key)])
const canVisit = (owner, guest) =>
  validId(owner) && validTree(guest) && guest.id !== owner && Array.isArray(guest.items)

export const visitKey = (owner) => 'visits-' + owner

// Only completed lanterns are visible to visitors. A partially filled slot
// does not promise a new light on the clearing.
const litCount = (tree) => lanterns.filter(({ goal }, i) => lanternLevel(tree, i) >= goal).length

// Missing or incomplete snapshots are unknown, not a previously empty tree.
// The shared flag belongs to the original; only world copies have an author.
function hangingIds(items) {
  const ids = new Set()
  for (const item of items) {
    if (item?.x === null || item?.authorId != null) continue
    if (!Number.isFinite(item?.x) || !validId(item.id)) return
    ids.add(item.id)
    if (ids.size > maxHanging) return
  }
  return [...ids]
}

// Keep only what a visitor can see. Roster packets and HTTP trees can have
// different property orders and legacy trees have no explicit crown or garland.
function appearance(tree) {
  const trim = tree.tinsel
  const garland =
    trim?.turns && !tree.tinselHidden
      ? [
          tree.tinselKey || DEFAULT_TINSEL,
          trim.turns,
          trim.phase,
          trim.sag,
          trim.pins?.map(({ slot, x, y }) => [slot, x, y]).sort((a, b) => a[0] - b[0]) || [],
        ]
      : null
  const decor = tree.figurines?.length ? [garland, tree.figurines] : garland
  if (tree.figurines?.length) {
    if (tree.figurePoses) decor.push(packFigurePoses(tree.figurePoses))
    const colors = tree.gnomeColors && packGnomeColors(tree.gnomeColors)
    if (colors) decor.push(colors)
  }
  return JSON.stringify([
    tree.species,
    tree.color,
    tree.secondary,
    crownFor(tree).id,
    tree.tips,
    tree.topper || 'gold',
    decor,
  ])
}

export function readVisits(owner) {
  if (!validId(owner)) return []
  const value = prefs.getItem(visitKey(owner))
  if (!value || value.length > storageLimit) return []
  try {
    const saved = JSON.parse(value)
    if (!Array.isArray(saved)) return []
    const result = []
    for (const row of saved) {
      if (!validTree(row) || row.id === owner || result.some((item) => item.id === row.id)) continue
      const { id, treeRevision, height, look, decorRevision, lights, lit } = row
      if (typeof look !== 'string' || look.length > lookLimit) continue
      try {
        const fields = JSON.parse(look)
        if (!Array.isArray(fields) || fields.length !== 7) continue
      } catch {
        continue
      }
      const scene =
        Number.isInteger(row.scene) && row.scene >= 0 && row.scene < landscapes
          ? row.scene
          : result.length % landscapes
      const snapshot = { id, treeRevision, height, look, decorRevision, lights, lit, scene }
      if (Array.isArray(row.hung) && row.hung.length <= maxHanging && row.hung.every(validId))
        snapshot.hung = row.hung
      result.push(snapshot)
      if (result.length === limit) break
    }
    return result
  } catch {
    return []
  }
}

export function rememberVisit(owner, guest, refresh = false) {
  if (!canVisit(owner, guest)) return false
  return saveVisit(owner, guest, refresh, readVisits(owner), hangingIds(guest.items))
}

function saveVisit(owner, guest, refresh, rows, hung) {
  // Read at commit time, so a delayed storage event cannot discard another
  // tab's visit. Live updates should never reorder or resurrect old visits.
  const index = rows.findIndex((entry) => entry.id === guest.id)
  const old = rows[index]
  const { id, treeRevision, height, decorRevision = 0 } = guest
  if (refresh && !old) return false
  if (old?.treeRevision > treeRevision) return false
  if (
    (refresh || index === 0) &&
    old?.treeRevision === treeRevision &&
    revision(old.decorRevision) &&
    revision(old.lit) &&
    palettes.has(old.lights) &&
    (old.hung || !hung)
  )
    return false
  const next = {
    id,
    treeRevision,
    height,
    decorRevision,
    look: appearance(guest),
    lights: guest.lights || defaultLights,
    lit: litCount(guest),
    scene: old?.scene ?? chooseScene(rows.slice(0, limit - 1)),
    hung,
  }
  if (refresh) rows[index] = next
  else {
    if (old) rows.splice(index, 1)
    rows.unshift(next)
  }
  prefs.setItem(visitKey(owner), JSON.stringify(rows.slice(0, limit)))
  return true
}

function changesSince(before, guest, hung, last) {
  if (!before || guest.treeRevision <= before.treeRevision || guest.height < before.height) return null
  const added = hung && before.hung ? hung.filter((id) => !before.hung.has(id)) : []
  if (!added.length && guest.height === before.height) return null
  const same = last?.newIds.size === added.length && added.every((id) => last.newIds.has(id))
  if (same && last.to === guest.height) return last
  return {
    id: guest.id,
    from: before.height,
    to: guest.height,
    newIds: same ? last.newIds : new Set(added),
  }
}

// Capture the last visit before acknowledging this one. Repeated effects,
// another tab and live refreshes must not move the comparison baseline.
export function trackVisit(current, owner, guest) {
  if (!guest?.id) return null
  const refresh = current?.id === guest.id
  // An old guest can survive a session change, even through a loading state.
  // Wait for a new navigation before attributing any visit to the next owner.
  if (refresh && !current.owner) return current
  if (refresh && current.owner !== owner) return { id: guest.id, active: null }
  if (!canVisit(owner, guest)) return refresh ? current : null
  if (refresh && current.treeRevision >= guest.treeRevision) return current
  const rows = readVisits(owner)
  let before = current?.before
  if (!refresh) {
    const row = rows.find((entry) => entry.id === guest.id)
    before = row && {
      treeRevision: row.treeRevision,
      height: row.height,
      hung: row.hung && new Set(row.hung),
    }
  }
  const hung = hangingIds(guest.items)
  const active = changesSince(before, guest, hung, refresh ? current.active : null)
  const saved = saveVisit(owner, guest, refresh, rows, hung)
  return { owner, id: guest.id, treeRevision: guest.treeRevision, before, active, saved }
}

export function recentVisits(rows, players, current) {
  if (!rows.length || !players?.length) return empty
  const updates = []
  const seen = []
  for (const row of rows) {
    const player = players.find((p) => p.id === row.id)
    if (!validTree(player)) continue
    // Votes, names and profile edits also bump treeRevision. Use it solely as
    // a freshness guard; only report observable changes relative to the visit.
    const newer = player.id !== current && player.treeRevision > row.treeRevision
    const growth = newer ? Math.max(0, player.height - row.height) : 0
    const changedDecor =
      revision(row.decorRevision) &&
      revision(player.decorRevision) &&
      player.decorRevision > row.decorRevision
    const outfit = newer && (changedDecor || row.look !== appearance(player))
    const lights =
      newer &&
      ((palettes.has(row.lights) && palettes.has(player.lights) && row.lights !== player.lights) ||
        (revision(row.lit) && litCount(player) > row.lit))
    const group = growth || outfit || lights ? updates : seen
    group.push({ player, growth, outfit, lights, scene: row.scene })
  }
  return { entries: updates.concat(seen), changed: updates.length }
}
