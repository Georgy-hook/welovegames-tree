// Support along the world-space unit normal towards the other glass.
// The centre follows glassBody. Undo the GLB's ZXY rotation so that
// elongated rims retain their actual width as they swing and turn.
export function contactRadius(shape, size, nx, ny, nz = 0, tilt = 0, yaw = 0) {
  // Screen-space dragging has no contact direction. Use the larger of
  // the two axial extents rather than the radius of a protruding tip.
  if (nx == null || ny == null) {
    if (shape === 'heart' || shape === 'star') return 0.45 * size
    if (shape === 'drop' || shape === 'violet') return 0.43 * size
    return 0.42 * size
  }
  if (shape === 'round') return 0.42 * size
  const c = Math.cos(tilt),
    s = Math.sin(tilt)
  const h = c * nx - s * ny,
    v = s * nx + c * ny
  const pitch = 0.115 + 0.4 * tilt
  const y = Math.cos(pitch) * v - Math.sin(pitch) * nz
  const w = Math.sin(pitch) * v + Math.cos(pitch) * nz
  const x = Math.abs(Math.cos(yaw) * h - Math.sin(yaw) * w)
  const z = Math.abs(Math.sin(yaw) * h + Math.cos(yaw) * w)
  // Outer vertices from both detail levels, relative to local y = -.59.
  // Keep the sign of Y: the heart has shoulders and the star has feet.
  let rim, depth
  switch (shape) {
    case 'classic':
      rim = 0.41 * Math.sqrt(x * x + y * y)
      depth = 0.195
      break
    case 'facet':
      rim = 0.41 * Math.max(x, Math.abs(y)) + 0.17 * Math.min(x, Math.abs(y))
      depth = 0.278
      break
    case 'drop':
      rim = Math.max(
        0.33 * Math.sqrt(x * x + y * y) + 0.036 * y,
        0.422 * y,
        -0.41 * y,
        0.115 * x + 0.372 * y,
      )
      depth = 0.316
      break
    case 'star':
      rim = Math.max(0.27 * x - 0.41 * y, 0.438 * x + 0.101 * y, 0.115 * x + 0.372 * y, 0.412 * y)
      depth = 0.207
      break
    case 'heart':
      rim = Math.max(
        0.196 * x + 0.403 * y,
        0.38 * x + 0.316 * y,
        0.445 * x + 0.13 * y,
        0.365 * x - 0.076 * y,
        -0.41 * y,
      )
      depth = 0.225
      break
    case 'violet': {
      if (y <= 0) return 0.416 * size
      const w = Math.sqrt(x * x + z * z)
      return size * (Math.max(0.411 * w, 0.32 * w + 0.21 * y, 0.115 * w + 0.372 * y, 0.42 * y) + 0.005)
    }
    default:
      return 0.42 * size
  }
  // The bevel on the flatter discs adds material at oblique angles.
  const bevel = shape === 'classic' || shape === 'facet' ? 0.09 * rim * z : 0
  return size * (Math.sqrt(rim * rim + (depth * z) ** 2 + bevel) + 0.008)
}
