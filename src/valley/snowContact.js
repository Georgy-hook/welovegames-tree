import { maxTracks } from '../parade/snowPressure.js'
import { snowFill } from './snowFill.js'
import { motionAllowed } from '../motion.js'

// Layout runs before the valley finishes loading, sometimes even before it
// mounts. Keep the unzoomed soles with the game, independent of the renderer.
const fields = new WeakMap()
export const trailLimit = 48
const runner = { across: 0.73, grains: 2 }

export function snowSources(game) {
  let sources = fields.get(game)
  if (!sources) fields.set(game, (sources = new Set()))
  return sources
}

// Space the samples by travel, not pointer events. Perspective foreshortens
// the vertical axis of the map; the renderer recovers the exact 3D tangent.
function groove(source, from, to, time, cover) {
  const start = source.cursor?.id === from.id ? source.cursor : from
  const head = !start.traced
  const dx = to.x - start.x
  const dy = to.y - start.y
  const distance = Math.hypot(dx, dy * 2.4)
  const step = Math.max(2, to.width * 0.47)
  const count = Math.floor(distance / step)
  source.cursor = start
  if (!count) return
  const sx = (dx * step) / distance
  const sy = (dy * step) / distance
  const marks = source.trail
  const first = Math.max(0, count - trailLimit)
  const overflow = marks.length + count - first - trailLimit
  if (overflow > 0) for (const old of marks.splice(0, overflow)) old.remove?.()
  const spray = motionAllowed() ? Math.min(0.55, 0.18 + 0.06 * count) : 0
  for (let i = first; i < count; i++) {
    marks.push({
      kind: 'trail',
      head: head && i === first,
      seed: ++source.sequence,
      x: start.x + (i + 0.5) * sx,
      y: start.y + (i + 0.5) * sy,
      dx: sx,
      dy: sy,
      direction: sx < 0 ? -1 : 1,
      width: to.width * 0.82,
      depth: to.depth * 0.86,
      profile: runner,
      time,
      cover,
      spray: i === count - 1 ? spray : 0,
    })
  }
  source.cursor = { id: to.id, x: start.x + count * sx, y: start.y + count * sy, traced: true }
}

function same(p, q) {
  return (
    p &&
    p.id === q.id &&
    p.x === q.x &&
    p.y === q.y &&
    p.width === q.width &&
    p.depth === q.depth &&
    p.across === q.across
  )
}

// Reuse the game's snow imprint in the recovery panorama. No extra canvas,
// frame loop or pointer target. Discard these marks once the 3D bed is ready.
function fallback(game, trail) {
  const village = game.querySelector?.(':scope > .village')
  if (!village) return
  const fill = snowFill(game)
  const cover = fill.total()
  for (const mark of trail) {
    if (mark.remove || cover - mark.cover >= 1 || (mark.profile.trail && mark.spray)) continue
    const node = document.createElement('span')
    node.className = 'snow-print ' + (mark.kind ? 'figure-groove' : 'visitor-print')
    node.ariaHidden = 'true'
    const { x, y, dx, dy, width } = mark
    const span = Math.hypot(dx, dy)
    node.style.transform = 'translate(' + x + 'px,' + y + 'px) rotate(' + Math.atan2(dy, dx) + 'rad)'
    node.style.width = (span ? span * 2.3 : width * 1.07) + 'px'
    node.style.height = width * (span ? 0.36 + (0.45 * Math.abs(dy)) / span : 0.345) + 'px'
    if (fill.fade(node, mark, mark.strength ?? 0.62)) village.append(node)
  }
}

export function prune(trail, cover) {
  while (trail.length && cover - trail[0].cover >= 1) trail.shift().remove?.()
}

export function clearTraces(game) {
  const fill = snowFill(game)
  for (const mark of fill.residual) mark.remove?.()
  fill.residual.length = 0
}

// Footprints belong to the clearing after the actor leaves. Never turn
// a powder-only impulse, a contact still under a foot, or a shadow into one.
export function leaveTracks(game, marks) {
  if (!marks.length) return
  const fill = snowFill(game)
  const trail = fill.residual
  const cover = fill.total()
  prune(trail, cover)
  for (const mark of marks) {
    if (cover - mark.cover >= 1 || (mark.spray && mark.profile.trail)) continue
    if (trail.length >= maxTracks) trail.shift().remove?.()
    trail.push(mark)
  }
  marks.length = 0
  if (!game.snowBed?.available) fallback(game, trail)
}

export function recoverTracks(game) {
  fallback(game, snowFill(game).residual)
  for (const source of snowSources(game)) fallback(game, source.trail)
}

function clearTrail(source) {
  source.cursor = null
  for (const mark of source.trail) mark.remove?.()
  source.trail.length = 0
}

export function bindSnow(game) {
  const fill = snowFill(game)
  const view = game.querySelector(':scope > .view')
  function reset() {
    fill.revision++
    clearTraces(game)
    for (const source of snowSources(game)) clearTrail(source)
    game.snowBed?.invalidate()
  }
  const changed = new MutationObserver(reset)
  if (view) changed.observe(view, { attributeFilter: ['data-view'] })
  let width = game.clientWidth,
    height = game.clientHeight
  const size = new ResizeObserver(() => {
    if (width === game.clientWidth && height === game.clientHeight) return
    width = game.clientWidth
    height = game.clientHeight
    reset()
  })
  size.observe(game)
  return () => {
    changed.disconnect()
    size.disconnect()
    reset()
  }
}

export function snowContact(game, kind) {
  const sources = snowSources(game)
  const source = { kind, points: [], trail: [], sequence: 0 }
  sources.add(source)
  function reset() {
    source.cursor = null
    if (!source.points.length && !source.trail.length) return
    clearTrail(source)
    source.points.length = 0
    game.snowBed?.invalidate()
  }
  return {
    update(rows, draggedId) {
      if (!sources.has(source)) return
      if (draggedId == null) source.cursor = null
      const old = source.points
      if (old.length === rows.length && rows.every((p, i) => same(old[i], p))) return
      const next = []
      for (const row of rows) {
        const { id, x, y, width, depth, across } = row
        if (
          !Number.isFinite(x + y + width + depth) ||
          !(width > 0 && depth > 0) ||
          (across != null && !(Number.isFinite(across) && across > 0))
        )
          continue
        const saved = old[next.length]
        next.push(
          same(saved, row)
            ? saved
            : {
                id,
                kind,
                x,
                y,
                width,
                depth,
                across,
                profile: { across: across ?? 0.5 },
              },
        )
      }
      source.points = next
      if (kind === 'figure' && draggedId != null) {
        const from = old.find((p) => p.id === draggedId)
        const to = next.find((p) => p.id === draggedId)
        if (from && to && from.width === to.width) {
          const now = performance.now() / 1000
          const cover = snowFill(game).total(now)
          prune(source.trail, cover)
          groove(source, from, to, now, cover)
          if (!game.snowBed?.available) fallback(game, source.trail)
        } else source.cursor = null
      }
      game.snowBed?.invalidate()
    },
    reset,
    dispose() {
      sources.delete(source)
      reset()
    },
  }
}
