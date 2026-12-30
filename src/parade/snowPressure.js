import { clamp, ease } from './math.js'
import { fillSeconds } from '../valley/snowFill.js'

// Widths refer to the current *sole*, not the square used to display the cel.
// A blade cuts a shallow channel. A parcel and its bouncing corner displace
// much more snow than ribbon, glass and the slender end of the cane.
export function bearing(key, actor) {
  if (key === 'cloud') return
  if (key.startsWith('skater')) return blade
  if (key === 'model-cane') return cane
  if (key.startsWith('model') || (key.startsWith('hero') && actor === 'elf')) return boot
  if (key === 'envelope') return letter
  if (key === 'box' || key.startsWith('parcel')) return packageBase
  if (key === 'drift' || key === 'snow') return roller
  if (key === 'snowman' || key.startsWith('drift')) return bank
  if (key.startsWith('bell') || key === 'ball') return ornament
  return paw
}

// Depression as a fraction of projected width, depth in the direction of
// the camera, loose grains per landing and the extra width of a corner.
const paw = { depth: 0.105, across: 0.58, grains: 7 }
const boot = { depth: 0.093, across: 0.52, grains: 8, edge: 0.65 }
const blade = { depth: 0.052, across: 0.24, grains: 5, trail: true, edge: 0.27 }
const cane = { depth: 0.22, across: 0.67, grains: 0, edge: 0.23 }
const bank = { depth: 0.069, across: 0.5, grains: 0, sink: 0.68 }
const ornament = { depth: 0.09, across: 0.45, grains: 3, sink: 0.7 }
const letter = { depth: 0.086, across: 0.55, grains: 4, spread: 1.65, sink: 0.57 }
const packageBase = { depth: 0.135, across: 0.56, grains: 14, spread: 1.7, sink: 0.74 }
const roller = { depth: 0.102, across: 0.65, grains: 6, trail: true, sink: 0.68 }

export function depression(profile, width, lift, impact, opacity) {
  const reach = Math.min(7, Math.max(profile === cane ? 0.7 : 1.15, width * profile.depth))
  const weight = clamp(opacity) * (1 - ease(Math.max(0, lift) / reach))
  if (!weight) return 0
  return reach * weight * (1 + 0.38 * impact)
}

// Pool ground samples in map space. One high-speed traverse can leave many
// more marks than a stroll. Fixed limits keep work independent of session age.
export const maxTracks = 64
export const maxGrains = 64
export function snowHistory(actor, side, fill) {
  const marks = []
  const runs = new Map()
  const sign = side === 'right' ? -1 : 1
  let seed = 0
  // Offline choreography uses the scene clock. The live clearing keeps
  // accumulating snow across scene boundaries, including while paused.
  const cover = fill ? () => fill.total() : (time) => time / fillSeconds.snow
  function leave(key, x, y, width, time, direction, strength, spray, profile = bearing(key, actor)) {
    if (!profile || width < 2 || !Number.isFinite(width + x + y)) return
    // A spray-only landing has no depression. Reuse it once the last
    // crystal has landed, before evicting any of the visible impressions.
    let mark
    if (marks.length < maxTracks) mark = { slot: marks.length }
    else {
      const idle = marks.findIndex((p) => p.spray && p.profile.trail && time - p.time > 0.49)
      mark = idle < 0 ? marks.shift() : marks.splice(idle, 1)[0]
    }
    Object.assign(mark, {
      key,
      x,
      y,
      width,
      time,
      direction: direction || sign,
      strength,
      profile,
      spray,
      seed: fill ? ++fill.seed : ++seed,
      cover: cover(time),
    })
    mark.view = undefined
    mark.dx = mark.dy = mark.length = 0
    marks.push(mark)
    return mark
  }
  function impact(key, mark, height) {
    const profile = bearing(key, actor)
    if (!profile?.grains || key.endsWith('-other')) return
    const { x, y, width, time, direction, strength } = mark
    // A sliding runner has a continuous furrow. Only add the crystals
    // once at the impulse rather than repeating them at every sample.
    leave(
      key,
      x,
      y,
      width,
      time,
      direction,
      strength,
      clamp(0.65 * strength + 0.35 * clamp(height / width)),
      profile,
    )
  }
  function glide(key, point, time) {
    const { x, y, width, lift, opacity, profile } = point
    if (!profile?.trail || key.endsWith('-other')) return
    const last = runs.get(key)
    if (lift > 0.18 || opacity < 0.28 || width < 3) {
      runs.delete(key)
      return
    }
    const distance = last ? Math.hypot(x - last.x, y - last.y) : 0
    // Do not join the ends of a skipped shot, lift or seek.
    if (!last || time < last.time || time - last.time > 0.2 || distance > width * 4) {
      runs.set(key, { x, y, time })
      return
    }
    const gap = Math.max(2, width * 0.59)
    if (distance < gap) {
      last.time = time
      return
    }
    const count = Math.min(7, Math.floor(distance / gap))
    const dx = ((x - last.x) * gap) / distance,
      dy = ((y - last.y) * gap) / distance
    for (let i = 0; i < count; i++) {
      const mark = leave(
        key,
        last.x + dx * (i + 0.5),
        last.y + dy * (i + 0.5),
        width,
        time,
        Math.sign(x - last.x),
        opacity * 0.46,
        0,
        profile,
      )
      if (mark) {
        mark.dx = dx
        mark.dy = dy
      }
    }
    last.x += count * dx
    last.y += count * dy
    last.time = time
  }
  return {
    marks,
    cover,
    impact,
    glide,
    clear() {
      marks.length = 0
      runs.clear()
    },
  }
}

// A crystal starts at the compressed edge and falls back onto the same
// ground plane. Its position depends on elapsed time, not the frame count.
export function flight(target, mark, i, age, wind) {
  const size = mark.width
  const impulse = mark.spray
  const r = ((mark.seed * 41 + i * 73) % 131) / 131
  const t = ((mark.seed * 53 + i * 31) % 89) / 89
  const duration = 0.15 + 0.16 * r + 0.17 * impulse
  const u = age / duration
  if (u < 0 || u >= 1) return false
  const side = (i % (impulse > 0.7 ? 2 : 3) === 0 ? 1 : -1) * mark.direction
  // Jump landings eject the powder past the silhouette. A soft step
  // tucks it closer to the sole and leaves most of the powder behind.
  const span = size * (0.34 + 0.96 * t) * (0.52 + impulse * 1.11)
  const height = Math.min(32, Math.max(3, size * (0.17 + 0.6 * r) * (0.58 + impulse * 0.73)))
  const launch = mark.profile.spread ? 0.72 : 0.34 + impulse * 0.21
  target.x = side * (size * launch + span * u) + wind * size * u * u * 0.63
  target.y = height * 4 * u * (1 - u)
  target.z = size * ((i % 2 ? 0.13 : -0.13) + (t - 0.31) * u * 0.71)
  target.radius =
    Math.min(3.3, Math.max(1.05, size * (0.044 + 0.064 * t))) *
    (0.83 + 0.79 * impulse) *
    (1 - ease((u - 0.59) / 0.41))
  target.angle = mark.seed + i * 2.7 + side * u * 4
  return true
}
