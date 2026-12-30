import { ease } from '../parade/math.js'
import { motionAllowed } from '../motion.js'

// Layout runs before the valley finishes loading, sometimes even before it
// mounts. Keep the unzoomed soles with the game, independent of the renderer.
const fields = new WeakMap()
export const trailLimit = 48
export const trailLife = 3.2
export function trailPressure(age) {
  return 1 - ease((age - 0.44) / (trailLife - 0.44))
}
const runner = { across: 0.73, grains: 2 }

export function snowSources(game) {
  let sources = fields.get(game)
  if (!sources) fields.set(game, (sources = new Set()))
  return sources
}

// Space the samples by travel, not pointer events. Perspective foreshortens
// the vertical axis of the map; the renderer recovers the exact 3D tangent.
function groove(source, from, to, time) {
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
  if (overflow > 0) for (const old of marks.splice(0, overflow)) old.node?.remove()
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
  for (const mark of trail) {
    if (mark.printed) continue
    mark.printed = true
    const node = document.createElement('span')
    node.className = 'snow-print figure-groove'
    node.ariaHidden = 'true'
    const { x, y, dx, dy, width } = mark
    node.style.transform = 'translate(' + x + 'px,' + y + 'px) rotate(' + Math.atan2(dy, dx) + 'rad)'
    node.style.width = Math.hypot(dx, dy) * 2.3 + 'px'
    node.style.height = width * (0.36 + (0.45 * Math.abs(dy)) / Math.hypot(dx, dy)) + 'px'
    village.append(node)
    mark.node = node
    const fade = node.animate(
      [{ opacity: 0.62 }, { opacity: 0.62, offset: 0.35 }, { opacity: 0 }],
      trailLife * 1000,
    )
    fade.oncancel = fade.onfinish = () => {
      node.remove()
      mark.node = null
    }
  }
}

export function snowContact(game, kind) {
  const sources = snowSources(game)
  const source = { kind, points: [], trail: [], sequence: 0 }
  sources.add(source)
  function reset() {
    source.cursor = null
    if (!source.points.length && !source.trail.length) return
    for (const mark of source.trail) mark.node?.remove()
    source.points.length = source.trail.length = 0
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
          groove(source, from, to, performance.now() / 1000)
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
