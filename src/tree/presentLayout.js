// The camera is orthographic. Pitch the snow under the tree towards the
// viewer, keeping all three footprints and the trunk on the same plane.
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

// Seed an independent stream so neither a feed nor decorating a branch
// changes the wrapping. Visitors to the same tree see the same presents.
export function presentLayout(seed) {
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
  return lineup.map((shape, i) => {
    const side = i - 1
    const width = (shape === 'Wide' ? 9.1 : shape === 'Cube' ? 8.35 : 8.65) + random() * 0.46
    const z = side ? 1.35 + random() * 1.05 : 12.1
    const x = side ? side * (8.45 + random() * 0.48) : random() * 1.5 - 0.75
    const yaw = side ? -side * (0.23 + random() * 0.14) : (random() - 0.5) * 0.3
    const bottom = snowLine - front * z
    const lid = bottom + up * width * packages[shape].lid
    const top = bottom + up * width * packages[shape].height
    return {
      shape,
      width,
      x,
      z,
      bottom,
      top,
      lid,
      yaw,
      pattern: pick(patterns),
      palette: pick(pick(colors)),
    }
  })
}
