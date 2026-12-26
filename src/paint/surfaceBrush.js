import { PAINT_SIZE as height, PAINT_WIDTH as width } from '../../shared/paint.mjs'

// A brush touches a small neighbourhood of the actual glass. Texture-space
// distances would squeeze a line at the poles and connect the back seam
// across the entire front. Store one shape's texel centres in local space,
// binned into small cells for short, pressure-sensitive stroke segments.
const cells = 24
const cell = (x) => Math.min(cells - 1, Math.max(0, Math.floor(x * cells)))
const count = width * height
const edge = 0.0038

export function indexGlass(pieces) {
  const xyz = new Float32Array(count * 3)
  const heads = new Int32Array(cells ** 3).fill(-1)
  const next = new Int32Array(count).fill(-1)
  for (const piece of pieces) {
    const { uv, position: p } = piece.attributes
    for (let a = 0; a < p.count; a += 3) {
      const b = a + 1,
        c = a + 2
      const x0 = uv.getX(a) * width,
        y0 = (1 - uv.getY(a)) * height
      const x1 = uv.getX(b) * width,
        y1 = (1 - uv.getY(b)) * height
      const x2 = uv.getX(c) * width,
        y2 = (1 - uv.getY(c)) * height
      const det = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0)
      if (Math.abs(det) < 1e-10) continue
      const left = Math.ceil(Math.min(x0, x1, x2) - 0.5)
      const right = Math.floor(Math.max(x0, x1, x2) - 0.5)
      const top = Math.ceil(Math.min(y0, y1, y2) - 0.5)
      const bottom = Math.floor(Math.max(y0, y1, y2) - 0.5)
      for (let row = top; row <= bottom; row++) {
        const y = row + 0.5 - y0
        for (let col = left; col <= right; col++) {
          const x = col + 0.5 - x0
          const t = (x * (y2 - y0) - y * (x2 - x0)) / det
          const u = (y * (x1 - x0) - x * (y1 - y0)) / det
          const s = 1 - t - u
          if (Math.min(s, t, u) < -1e-6) continue
          const i = 3 * (row * width + ((width + col) % width))
          xyz[i] = s * p.getX(a) + t * p.getX(b) + u * p.getX(c)
          xyz[i + 1] = s * p.getY(a) + t * p.getY(b) + u * p.getY(c)
          xyz[i + 2] = s * p.getZ(a) + t * p.getZ(b) + u * p.getZ(c)
        }
      }
    }
  }
  for (let i = 0; i < count; i++) {
    const j = i * 3
    const key = cell(xyz[j] + 0.5) + cells * (cell(xyz[j + 1] + 1) + cells * cell(xyz[j + 2] + 0.5))
    next[i] = heads[key]
    heads[key] = i
  }
  return { xyz, heads, next }
}

// One coverage per texel and per gesture. Moving slowly or receiving more
// pointer samples must not make the antialiased edge thicker or more opaque.
export function glassStroke(index, ctx, color, eraser) {
  const { xyz, heads, next } = index
  const pixels = ctx.getImageData(0, 0, width, height)
  const base = pixels.data.slice()
  const coverage = new Uint8Array(count)
  const dst = pixels.data
  const rgb = parseInt(color.slice(1), 16)
  const red = rgb >> 16,
    green = (rgb >> 8) & 255,
    blue = rgb & 255
  let dirty = false
  function dab(i, opacity) {
    if (opacity <= coverage[i]) return
    coverage[i] = opacity
    const j = i * 4
    if (eraser) {
      if (!base[j + 3]) return
      dst[j + 3] = base[j + 3] * (1 - opacity / 255)
      if (!dst[j + 3]) dst[j] = dst[j + 1] = dst[j + 2] = 0
    } else {
      const below = base[j + 3] * (1 - opacity / 255)
      const alpha = opacity + below
      dst[j] = (red * opacity + base[j] * below) / alpha
      dst[j + 1] = (green * opacity + base[j + 1] * below) / alpha
      dst[j + 2] = (blue * opacity + base[j + 2] * below) / alpha
      dst[j + 3] = alpha
    }
    dirty = true
  }
  function line(a, b) {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      dz = b.z - a.z
    const lengthSq = dx * dx + dy * dy + dz * dz
    const margin = Math.max(a.radius, b.radius) + edge * 0.5
    const x0 = cell(0.5 + Math.min(a.x, b.x) - margin),
      x1 = cell(0.5 + Math.max(a.x, b.x) + margin)
    const y0 = cell(1 + Math.min(a.y, b.y) - margin),
      y1 = cell(1 + Math.max(a.y, b.y) + margin)
    const z0 = cell(0.5 + Math.min(a.z, b.z) - margin),
      z1 = cell(0.5 + Math.max(a.z, b.z) + margin)
    for (let z = z0; z <= z1; z++) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          for (let i = heads[x + cells * (y + cells * z)]; i !== -1; i = next[i]) {
            if (coverage[i] === 255) continue
            const j = i * 3
            const rx = xyz[j] - a.x,
              ry = xyz[j + 1] - a.y,
              rz = xyz[j + 2] - a.z
            const t = lengthSq ? Math.min(1, Math.max(0, (rx * dx + ry * dy + rz * dz) / lengthSq)) : 0
            const d = (rx - t * dx) ** 2 + (ry - t * dy) ** 2 + (rz - t * dz) ** 2
            if (d >= margin * margin) continue
            const radius = a.radius + t * (b.radius - a.radius)
            dab(i, Math.round(255 * Math.min(1, 0.5 + (radius - Math.sqrt(d)) / edge)))
          }
        }
      }
    }
  }
  return {
    line,
    flush() {
      if (!dirty) return false
      ctx.putImageData(pixels, 0, 0)
      dirty = false
      return true
    },
  }
}
