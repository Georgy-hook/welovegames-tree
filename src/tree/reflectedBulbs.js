import { glassBody } from './tinselShapes.js'

// Linear colours shared by the glass shader and the snow on each bough.
const amber = [1, 0.39, 0.045]
const honey = [amber, amber, amber]
const strands = new Map([
  ['berry', [[1, 0.042, 0.098], amber, [1, 0.12, 0.028]]],
  [
    'ice',
    [
      [0.08, 0.57, 1],
      [0.09, 0.21, 1],
      [0.41, 0.92, 1],
    ],
  ],
  [
    'aurora',
    [
      [0.008, 1, 0.62],
      [1, 0.04, 0.57],
      [0.39, 0.08, 1],
    ],
  ],
])
export const lampTints = (palette) => strands.get(palette) ?? honey

// The DOM and the instanced shader must agree on which bulbs pulse.
export function bulbChannel(index, x, sides) {
  const bank = Number(x >= 50)
  return sides[bank]++ < 3 || index % 4 === 0 ? bank : undefined
}

const cache = new WeakMap()
const dark = []
export function reflectedBulbs(model) {
  if (!model?.bulbs?.length) return dark
  const cached = cache.get(model)
  if (cached) return cached
  const sides = [0, 0]
  const lamps = model.bulbs.map(({ x, y, branch, fraction, size }, i) => {
    const b = model.branches[branch]
    const facing = Math.cos(b.yaw) * fraction
    const bank = bulbChannel(i, x, sides)
    return {
      x: (x - 50) * 0.8,
      y: 100 - y,
      z: facing * Math.sin(b.pitch) * b.length,
      code: 1 + (i % 3) + (bank == null ? 0 : (1 + bank) * 3),
      strength: (0.59 + 0.4 * size) * (0.75 + 0.25 * facing),
    }
  })
  cache.set(model, lamps)
  return lamps
}

// Orthographic eye at +Z. The projection of normalize(toLamp + toEye)
// onto XY predicts the highlight on a spherical shell. A second bulb in
// almost the same spot would only clip the first highlight to white.
function pick(lamps, centre, first) {
  let best,
    power = 0,
    hx = 0,
    hy = 0
  for (const lamp of lamps) {
    if (lamp === first?.lamp) continue
    const dx = lamp.x - centre.x
    const dy = lamp.y - centre.y
    const lateral = dx * dx + dy * dy
    if (lateral < centre.r * centre.r) continue
    const dz = lamp.z - centre.z
    const d2 = lateral + dz * dz
    let energy = lamp.strength / (1 + 0.007 * d2)
    if (energy <= power) continue
    const distance = Math.sqrt(d2)
    // At grazing incidence a rear light illuminates only a thin rim.
    if (dz < -0.5 * distance) energy *= Math.max(0, 2.4 + (2.8 * dz) / distance)
    if (energy <= power) continue
    const k = 1 / Math.sqrt(2 * distance * (distance + dz))
    const x = dx * k,
      y = dy * k
    if (first) {
      const gap = (x - first.hx) ** 2 + (y - first.hy) ** 2
      if (gap < 0.09) continue
      energy *= Math.min(1, gap / 0.24)
      // Lower boughs are wider. When the primary comes from below,
      // favour a side or upper glint over a second at the bottom rim.
      if (first.hy < 0 && y < 0) energy *= Math.max(0.62, 1 + Math.max(first.hy, y))
      if (energy <= power) continue
    }
    best = lamp
    power = energy
    hx = x
    hy = y
  }
  return best && { lamp: best, power, hx, hy }
}

// Two vec4s per instance, offset in floats. XYZ are world coordinates in
// the 80 x 100 tree. W = 1 + tint + 3 * pulse + energy, or 0 if absent.
// Tint indexes lampTints, pulse is 0 steady / 1 left / 2 right, and
// fract(W) is the attenuated energy. Select at rest, never on a yaw or
// swing frame. The vertex shader follows the real centre as it moves.
export function writeBulbs(target, offset, lamps, mount, shape) {
  const centre = glassBody(mount, shape)
  // Include the 0.47-wide clearance from coverLights and the very
  // small offset between its projected centre and the tilted shell.
  centre.r = Math.max(centre.r, 0.48 * mount.size)
  let first
  for (let i = offset; i < offset + 8; i += 4) {
    const hit = pick(lamps, centre, first)
    if (!hit) {
      target.fill(0, i, offset + 8)
      break
    }
    const { lamp, power } = hit
    target[i] = lamp.x
    target[i + 1] = lamp.y
    target[i + 2] = lamp.z
    target[i + 3] = lamp.code + Math.min(power, 0.99)
    first = hit
  }
}
