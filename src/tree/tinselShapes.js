// Same hook-local centre and ZXY rotation as the glass in fittings.js.
// Turning around local Y leaves (0, -.59, 0) fixed. Both LODs include
// rigid metalwork around the glass. The flexible hanging loop is separate.
export function glassBody(m, shape, tilt = 0) {
  const pitch = -0.115 - 0.4 * tilt
  const arm = 0.59 * m.size
  const vertical = arm * Math.cos(pitch)
  const radius = shape === 'star' || shape === 'heart' ? 0.5 : shape === 'facet' ? 0.45 : 0.43
  return {
    x: m.x - vertical * Math.sin(tilt),
    y: m.y + 0.012 * m.size - vertical * Math.cos(tilt),
    z: m.z - arm * Math.sin(pitch),
    r: radius * m.size,
  }
}

// Use the full foil scale before the material multiplier. The bead envelope
// includes both rigid glass and the gold links at the tightest bends.
export function threadRadius(kind, width) {
  if (kind === 'beads') return 1.1 * width
  if (kind === 'ribbon') return 1.08 * width
  return 1.24 * width
}
