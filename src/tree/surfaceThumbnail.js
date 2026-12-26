import { printConnection } from './remoteArt.js'
import { PAINT_SIZE } from '../../shared/paint.mjs'

// Project the same +Z-facing glass as the orthographic scene. A lookup
// table belongs to a shape, not an artwork. Zero denotes clear background,
// other values are 1-based offsets into the decoded 2:1 player texture.
export function frontProjection(pieces, side, height) {
  const width = 2 * height
  const pixels = new Uint32Array(side * side)
  const depth = new Float32Array(pixels.length)
  for (const piece of pieces) {
    const { position: p, uv } = piece.attributes
    for (let a = 0; a < p.count; a += 3) {
      const b = a + 1
      const c = a + 2
      const ax = (0.5 + p.getX(a)) * side
      const bx = (0.5 + p.getX(b)) * side
      const cx = (0.5 + p.getX(c)) * side
      const ay = -p.getY(a) * side
      const by = -p.getY(b) * side
      const cy = -p.getY(c) * side
      const area = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
      if (Math.abs(area) < 1e-8) continue
      const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5))
      const right = Math.min(side - 1, Math.floor(Math.max(ax, bx, cx) - 0.5))
      const top = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5))
      const bottom = Math.min(side - 1, Math.floor(Math.max(ay, by, cy) - 0.5))
      for (let y = top; y <= bottom; y++) {
        const dy = y + 0.5 - cy
        for (let x = left; x <= right; x++) {
          const dx = x + 0.5 - cx
          const s = ((by - cy) * dx + (cx - bx) * dy) / area
          const t = ((cy - ay) * dx + (ax - cx) * dy) / area
          const r = 1 - s - t
          if (Math.min(s, t, r) < -1e-7) continue
          const i = y * side + x
          const z = s * p.getZ(a) + t * p.getZ(b) + r * p.getZ(c)
          if (z < depth[i]) continue
          depth[i] = z
          const u = s * uv.getX(a) + t * uv.getX(b) + r * uv.getX(c)
          const v = s * uv.getY(a) + t * uv.getY(b) + r * uv.getY(c)
          // Repeat across the rear seam. The canvas origin is at the top.
          const column = Math.floor((u - Math.floor(u)) * width) % width
          const row = Math.max(0, Math.min(height - 1, Math.floor((1 - v) * height)))
          pixels[i] = 1 + row * width + column
        }
      }
    }
  }
  return pixels
}

const tables = new Map()
const decoders = new Map()

// Do not import the 3D library for a stock ornament, or when the main scene
// already has this drawing. The shared GLB is read only, no GL context here.
async function prepare() {
  const [{ loadBaubles }, { surfaceGeometry }] = await Promise.all([
    import('./fittings.js'),
    import('./surfaceGeometry.js'),
  ])
  const library = await loadBaubles()
  if (!library) throw new Error('Glass unavailable')
  return (shape, side, height) => {
    const key = shape + '/' + side
    if (!tables.has(key)) {
      const pieces = surfaceGeometry(library.getObjectByName('Orb_' + shape), shape)
      try {
        tables.set(key, frontProjection(pieces, side, height))
      } finally {
        for (const piece of pieces) piece.dispose()
      }
    }
    return tables.get(key)
  }
}

// Reuse a pair of scratch buffers. Native downsampling keeps fine, transparent
// brush strokes legible on a 40px button without reading the full-size bitmap.
function decode(image, height) {
  const width = height * 2
  if (!decoders.has(height)) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    decoders.set(height, canvas.getContext('2d', { willReadFrequently: true }))
  }
  const context = decoders.get(height)
  context.clearRect(0, 0, width, height)
  context.drawImage(image, 0, 0, width, height)
  return new Uint32Array(context.getImageData(0, 0, width, height).data.buffer)
}

function thumbnail(image, shape, large, table) {
  const side = large ? 288 : 112
  const height = large ? PAINT_SIZE : PAINT_SIZE / 2
  const map = table(shape, side, height)
  const source = decode(image, height)
  const canvas = document.createElement('canvas')
  canvas.className = 'bauble-surface'
  canvas.width = canvas.height = side
  const context = canvas.getContext('2d')
  const frame = context.createImageData(side, side)
  const output = new Uint32Array(frame.data.buffer)
  for (let i = 0; i < map.length; i++) {
    if (map[i]) output[i] = source[map[i] - 1]
  }
  context.putImageData(frame, 0, 0)
  return canvas
}

// A gift picker can contain hundreds of designs. Only build visible thumbnails
// and spread a large group of newly decoded pictures over animation frames.
const visible = new WeakMap()
const jobs = new Set()
let observer, frame, resource
function drain() {
  const until = performance.now() + 4
  for (const job of jobs) {
    jobs.delete(job)
    job()
    if (performance.now() >= until) break
  }
  frame = jobs.size ? requestAnimationFrame(drain) : null
}

export function watchThumbnail(host, shape) {
  const image = host.previousElementSibling
  const preview = host.closest('[data-paint-preview]')
  const hook = host.closest('.hanging, .fir-sample')
  let inView = !globalThis.IntersectionObserver
  let large = !!preview
  let pending = false
  let timer, retry, canvas, lookup, revision
  let generation = 0
  const ready = () =>
    inView &&
    image.complete &&
    image.naturalWidth &&
    preview?.dataset.render !== '3d' &&
    !(hook?.hasAttribute('data-solid') && hook.hasAttribute('data-projected'))

  function cancel() {
    generation++
    pending = false
    clearTimeout(timer)
    if (jobs.delete(draw) && !jobs.size && frame != null) {
      cancelAnimationFrame(frame)
      frame = null
    }
    retry?.()
    retry = null
    if (canvas) {
      canvas.remove()
      canvas.width = 0
      canvas = null
    }
  }
  function draw() {
    if (!ready() || !pending || canvas) return
    try {
      canvas = thumbnail(image, shape, large, lookup)
      host.append(canvas)
    } catch {
      recover()
    }
  }
  function recover() {
    if (!pending) return
    retry = printConnection.recover(revision, () => {
      pending = false
      sync()
    })
  }
  function start() {
    if (!ready() || !pending || canvas) return
    const request = generation
    revision = printConnection.attempt().revision
    resource ??= prepare().catch((error) => {
      resource = null
      throw error
    })
    resource.then(
      (table) => {
        if (!ready() || !pending || request !== generation) return
        lookup = table
        jobs.add(draw)
        frame ??= requestAnimationFrame(drain)
      },
      () => {
        if (request === generation) recover()
      },
    )
  }
  function sync() {
    if (!ready()) return cancel()
    if (pending) return
    pending = true
    // Give the native texture upload a chance to finish first.
    if ((preview || hook) && globalThis.WebGL2RenderingContext && globalThis.wlgSurface !== null)
      timer = setTimeout(start, 140)
    else start()
  }
  if (globalThis.IntersectionObserver) {
    observer ??= new IntersectionObserver(
      (entries) => {
        for (const entry of entries) visible.get(entry.target)?.(entry)
      },
      { rootMargin: '56px' },
    )
    visible.set(host, (entry) => {
      inView = entry.isIntersecting
      large = !!preview || entry.boundingClientRect.width > 100
      sync()
    })
    observer.observe(host)
  }
  const parent = preview || hook
  const updates = parent && new MutationObserver(sync)
  updates?.observe(parent, { attributeFilter: ['data-render', 'data-solid', 'data-projected'] })
  image.addEventListener('load', sync)
  sync()
  return () => {
    inView = false
    image.removeEventListener('load', sync)
    observer?.unobserve(host)
    visible.delete(host)
    updates?.disconnect()
    cancel()
  }
}
