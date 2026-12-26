import { lanterns, lanternLevel, defaultLights } from '../../shared/clearing.mjs'
import { DEFAULT_TINSEL } from '../../shared/tinsels.mjs'
import { prefs } from '../prefs.js'
import { crownFor } from '../tree/stages.js'

const limit = 6
const empty = { entries: [], changed: 0 }
const validId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 80
const revision = (value) => Number.isSafeInteger(value) && value >= 0
const validTree = (p) =>
  validId(p?.id) && revision(p.treeRevision) && Number.isSafeInteger(p.height) && p.height > 0
const palettes = new Set([defaultLights, ...lanterns.map(({ key }) => key)])

export const visitKey = (owner) => 'visits-' + owner

// Only completed lanterns are visible to visitors. A partially filled slot
// does not promise a new light on the clearing.
const litCount = (tree) => lanterns.filter(({ goal }, i) => lanternLevel(tree, i) >= goal).length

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
  return JSON.stringify([
    tree.species,
    tree.color,
    tree.secondary,
    crownFor(tree).id,
    tree.tips,
    tree.topper || 'gold',
    garland,
  ])
}

export function readVisits(owner) {
  if (!validId(owner)) return []
  const value = prefs.getItem(visitKey(owner))
  if (!value || value.length > 16384) return []
  try {
    const saved = JSON.parse(value)
    if (!Array.isArray(saved)) return []
    const result = []
    for (const row of saved) {
      if (!validTree(row) || row.id === owner || result.some((item) => item.id === row.id)) continue
      const { id, treeRevision, height, look, decorRevision, lights, lit } = row
      if (typeof look !== 'string' || look.length > 1024) continue
      try {
        const fields = JSON.parse(look)
        if (!Array.isArray(fields) || fields.length !== 7) continue
      } catch {
        continue
      }
      result.push({ id, treeRevision, height, look, decorRevision, lights, lit })
      if (result.length === limit) break
    }
    return result
  } catch {
    return []
  }
}

export function rememberVisit(owner, guest, refresh = false) {
  if (!validId(owner) || !validTree(guest) || guest.id === owner || !Array.isArray(guest.items))
    return false
  // Read at commit time, so a delayed storage event cannot discard another
  // tab's visit. Live updates should never reorder or resurrect old visits.
  const rows = readVisits(owner)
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
    palettes.has(old.lights)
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
  }
  if (refresh) rows[index] = next
  else {
    if (old) rows.splice(index, 1)
    rows.unshift(next)
  }
  prefs.setItem(visitKey(owner), JSON.stringify(rows.slice(0, limit)))
  return true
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
    group.push({ player, growth, outfit, lights })
  }
  return { entries: updates.concat(seen), changed: updates.length }
}
