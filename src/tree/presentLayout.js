import { tiers } from './growth.js'

// The camera is orthographic. Pitch the snow under the tree towards the
// viewer, keeping the footprints and the trunk on the same plane.
export const pitch = 0.235
export const snowLine = 4.55
const front = Math.sin(pitch)
const up = Math.cos(pitch)

// Lid height, knot and actual base of each Blender mesh in units of lid width.
export const packages = {
  Cube: { lid: 0.885, height: 1.175, depth: 0.89 },
  Wide: { lid: 0.597, height: 0.887, depth: 0.73 },
  Round: { lid: 0.725, height: 1.015, depth: 0.95 },
}

export const fallbackYaw = { Cube: 0.3, Round: 0.29, Wide: 0.09 }

// Fraction of lid width pressed into the bank, measured normal to the snow.
export const presentSink = 0.046

// The paper body is 95% of the lid width. A turned carton has a wider
// footprint than its front panel, whose centre moves towards one corner.
// The stills use a baked angle, mirrored to match the live pose.
export function presentBase({ shape, width, x, bottom, yaw }, still = false) {
  const round = shape === 'Round'
  const angle = round ? 0 : still ? fallbackYaw[shape] * (yaw < 0 ? -1 : 1) : yaw
  const sin = Math.sin(angle)
  const cos = Math.cos(angle)
  const body = width * 0.95
  const length = width * packages[shape].depth
  const span = body * cos + length * Math.abs(sin)
  return {
    x,
    y: 100 - bottom,
    width: span,
    depth: width * presentSink,
    across: (length * cos + body * Math.abs(sin)) / (2 * span),
    face: {
      x: x + length * sin * 0.5,
      y: 100 - bottom + front * length * cos * 0.5,
      width: body * cos,
      slope: -front * Math.tan(angle),
    },
    // At very shallow angles the paper's bevel hides the return.
    side: Math.abs(sin) > 0.07 && {
      x: x - Math.sign(sin) * body * cos * 0.5,
      y: 100 - bottom + front * body * Math.abs(sin) * 0.5,
      width: length * Math.abs(sin),
      slope: front / Math.tan(angle),
    },
  }
}

// A bare sapling has no parcel meshes, shadows or controls. The first
// three retain their original patterns and seats as the crown opens.
const milestones = [150, 220, 350, 540, 880]
export const minSpread = 0.76
export const maxPresents = milestones.length

export function presentCount(height) {
  return milestones.findLastIndex((cm) => height >= cm) + 1
}

// Fit the outer pair to the narrower flank of the lower three whorls.
// The small boxes sit closer together under a spire than under a bell.
export function presentSpread(model) {
  if (model.height < milestones[3]) return 1
  let left = 0,
    right = 0
  for (const b of model.branches) {
    if (b.i >= 3) break
    const x = Math.sin(b.yaw) * Math.sin(b.pitch) * b.length
    left = Math.max(left, -x + b.needles * 0.28)
    right = Math.max(right, x + b.needles * 0.28)
  }
  // Subpixel changes on a crowded shared tree shouldn't rebuild every
  // snow patch and its observer. One step moves an edge by <0.1 units.
  return Math.min(1, Math.max(minSpread, Math.floor((Math.min(left, right) / 28) * 100) / 100))
}

// Rotation, tint and zoom don't change the settled parcel silhouette.
// Stop refitting the cached light after the final whorl has opened.
export function glintKey(model) {
  const { treeKey, seed, height, crown, species } = model
  return [treeKey, seed, crown, species, presentCount(height), presentSpread(model), tiers(height)].join(
    '/',
  )
}

function seat(shape, width, x, z, yaw, pattern, palette) {
  const bottom = snowLine - front * z
  return {
    shape,
    width,
    x,
    z,
    bottom,
    top: bottom + up * width * packages[shape].height,
    lid: bottom + up * width * packages[shape].lid,
    yaw,
    pattern,
    palette,
  }
}

// Seed an independent stream so neither a feed nor decorating a branch
// changes the wrapping. Visitors to the same tree see the same presents.
export function presentLayout(seed, count = 3, spread = 1) {
  if (!count) return []
  let state = (seed | 0) ^ 0x6a09e667
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) | 0
    return (state >>> 0) / 4294967296
  }
  random()
  random()
  const mirrored = random() < 0.5
  const patterns = [0, 1, 2, 3]
  const colors = [
    [0, 3],
    [1, 4],
    [2, 5],
  ]
  const pick = (list) => list.splice(Math.floor(random() * list.length), 1)[0]
  const lineup = mirrored ? ['Round', 'Wide', 'Cube'] : ['Cube', 'Wide', 'Round']
  const row = lineup.slice(0, count).map((shape, i) => {
    const side = i - 1
    const width = (shape === 'Wide' ? 9.1 : shape === 'Cube' ? 8.35 : 8.65) + random() * 0.46
    const z = side ? 1.35 + random() * 1.05 : 12.1
    const x = side ? side * (8.45 + random() * 0.48) : random() * 1.5 - 0.75
    const yaw = side ? -side * (0.23 + random() * 0.14) : (random() - 0.5) * 0.3
    return seat(shape, width, x, z, yaw, pick(patterns), pick(pick(colors)))
  })
  if (count < 4) return row
  // One unused colour from each family. Always alternate shapes against
  // the neighbour and keep the new bows in front of the rear pair.
  const remaining = row.map(({ palette }) => (palette + 3) % 6)
  for (const side of [-1, 1]) {
    const neighbour = row[1 + side]
    const shape = neighbour.shape === 'Round' ? 'Cube' : 'Round'
    const width = (7.5 + random() * 0.46) * spread
    const z = 12.45 + random() * 0.43
    const x = side * (11.4 + spread * 5.3 + random() * 0.28)
    const yaw = -side * (0.12 + random() * 0.18)
    const pattern = side < 0 ? patterns[0] : pick([row[0].pattern, row[1].pattern])
    row.push(seat(shape, width, x, z, yaw, pattern, pick(remaining)))
    if (row.length === count) break
  }
  return row
}
