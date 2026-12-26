import { PAINT_SIZE as height, PAINT_WIDTH as width } from '../../shared/paint.mjs'

// A brush touches a small neighbourhood of the actual glass. Texture-space
// distances would squeeze a line at the poles and connect the back seam
// across the entire front. Store one shape's texel centres in local space,
// binned into small cells for short, pressure-sensitive stroke segments.
const cells = 24
const cell = (x) => Math.min(cells - 1, Math.max(0, Math.floor(x * cells)))
const count = width * height
const edge = 0.0038

export function indexGlass(pieces, previous) {
  // Shape changes reuse the existing 4.5 MiB index. A stroke can only
  // start once the previous one has been committed.
  const xyz = previous?.xyz ?? new Float32Array(count * 3)
  const heads = previous?.heads ?? new Int32Array(cells ** 3)
  const next = previous?.next ?? new Int32Array(count)
  if (previous) xyz.fill(0)
  heads.fill(-1)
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
      const ax = p.getX(a),
        ay = p.getY(a),
        az = p.getZ(a)
      const bx = p.getX(b),
        by = p.getY(b),
        bz = p.getZ(b)
      const cx = p.getX(c),
        cy = p.getY(c),
        cz = p.getZ(c)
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
          xyz[i] = s * ax + t * bx + u * cx
          xyz[i + 1] = s * ay + t * by + u * cy
          xyz[i + 2] = s * az + t * bz + u * cz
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
export function glassStroke(index, ctx, color, eraser, frame, scratch = {}) {
  const { xyz, heads, next } = index
  // The committed frame includes canvas alpha rounding. Keep it immutable
  // until commit, and reuse the editor's two work buffers across gestures.
  const base = (frame ?? ctx.getImageData(0, 0, width, height)).data
  const pixels = (scratch.pixels ??= ctx.createImageData(width, height))
  const coverage = (scratch.coverage ??= new Uint8Array(count))
  coverage.fill(0)
  const dst = pixels.data
  dst.set(base)
  const rgb = parseInt(color.slice(1), 16)
  const red = rgb >> 16,
    green = (rgb >> 8) & 255,
    blue = rgb & 255
  // Split at the front meridian, so a mark across the back seam only
  // touches two narrow strips instead of copying a full-width rectangle.
  let top = height,
    bottom = -1,
    left = width,
    right = -1,
    leftEnd = -1,
    rightStart = width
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
    const y = Math.floor(i / width),
      x = i - y * width
    if (y < top) top = y
    if (y > bottom) bottom = y
    if (x < left) left = x
    if (x > right) right = x
    if (x < width / 2) {
      if (x > leftEnd) leftEnd = x
    } else if (x < rightStart) rightStart = x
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
      if (bottom < 0) return false
      const rows = bottom - top + 1
      if (leftEnd >= 0 && rightStart < width && rightStart - leftEnd > width / 2) {
        ctx.putImageData(pixels, 0, 0, left, top, leftEnd - left + 1, rows)
        ctx.putImageData(pixels, 0, 0, rightStart, top, right - rightStart + 1, rows)
      } else {
        ctx.putImageData(pixels, 0, 0, left, top, right - left + 1, rows)
      }
      top = height
      left = rightStart = width
      bottom = right = leftEnd = -1
      return true
    },
  }
}
