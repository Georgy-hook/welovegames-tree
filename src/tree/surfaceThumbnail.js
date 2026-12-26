import { printConnection } from './remoteArt.js'
import { PAINT_SIZE } from '../../shared/paint.mjs'

function degrees(value) {
  const angle = Number(value)
  return Number.isFinite(angle) ? ((angle % 360) + 360) % 360 : 0
}

// Project the same +Z-facing glass as the orthographic scene. A lookup
// table belongs to a shape, not an artwork. Zero denotes clear background,
// other values are 1-based offsets into the decoded 2:1 player texture.
export function frontProjection(pieces, side, height, turn = 0, scratch) {
  const angle = degrees(turn) * (Math.PI / 180)
  const sin = Math.sin(angle)
  const cos = Math.cos(angle)
  const width = 2 * height
  const pixels = scratch?.pixels.fill(0) ?? new Uint32Array(side * side)
  const depth = scratch?.depth ?? new Float32Array(pixels.length)
  // A tilted silhouette can reach behind the plane through the hook.
  depth.fill(angle ? -Infinity : 0)
  for (const piece of pieces) {
    const { position: p, uv } = piece.attributes
    for (let a = 0; a < p.count; a += 3) {
      const b = a + 1
      const c = a + 2
      // Local +Y yaw. Rotate the actual glass, including the shallow heart
      // and the concave sides of the star, before interpolating its UVs.
      const ax = (0.5 + cos * p.getX(a) + sin * p.getZ(a)) * side
      const bx = (0.5 + cos * p.getX(b) + sin * p.getZ(b)) * side
      const cx = (0.5 + cos * p.getX(c) + sin * p.getZ(c)) * side
      const ay = -p.getY(a) * side
      const by = -p.getY(b) * side
      const cy = -p.getY(c) * side
      const area = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
      if (Math.abs(area) < 1e-8 || (angle && area > 0)) continue
      const az = cos * p.getZ(a) - sin * p.getX(a)
      const bz = cos * p.getZ(b) - sin * p.getX(b)
      const cz = cos * p.getZ(c) - sin * p.getX(c)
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
          const z = s * az + t * bz + r * cz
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

// Keep the default views immutable. All other angles, even during a long
// drag across many ornaments, share just one work buffer per resolution.
export function projectionTables(geometry) {
  const meshes = new Map()
  const sizes = new Map()
  return (shape, side, height, turn) => {
    if (!meshes.has(shape)) meshes.set(shape, geometry(shape))
    const pieces = meshes.get(shape)
    const key = side + '/' + height
    if (!sizes.has(key)) sizes.set(key, { front: new Map() })
    const size = sizes.get(key)
    const angle = degrees(turn)
    if (!angle) {
      if (!size.front.has(shape)) size.front.set(shape, frontProjection(pieces, side, height))
      return size.front.get(shape)
    }
    size.work ??= {
      pixels: new Uint32Array(side * side),
      depth: new Float32Array(side * side),
    }
    if (size.shape !== shape || size.angle !== angle) {
      frontProjection(pieces, side, height, angle, size.work)
      size.shape = shape
      size.angle = angle
    }
    return size.work.pixels
  }
}

const decoders = new Map()
const frames = new Map()
let moving

// Do not import the 3D library for a stock ornament, or when the main scene
// already has this drawing. The shared GLB is read only, no GL context here.
async function prepare() {
  const [{ loadBaubles }, { surfaceGeometry }] = await Promise.all([
    import('./fittings.js'),
    import('./surfaceGeometry.js'),
  ])
  const library = await loadBaubles()
  if (!library) throw new Error('Glass unavailable')
  return projectionTables((shape) => {
    const pieces = surfaceGeometry(library.getObjectByName('Orb_' + shape), shape)
    return pieces.map((piece) => {
      const { position, uv } = piece.attributes
      piece.dispose()
      return { attributes: { position, uv } }
    })
  })
}

// Reuse a pair of scratch buffers. Native downsampling keeps fine, transparent
// brush strokes legible on a 40px button without reading the full-size bitmap.
function decode(image, height, rotating) {
  if (moving?.image === image && moving.height === height) return moving.pixels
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
  const pixels = new Uint32Array(context.getImageData(0, 0, width, height).data.buffer)
  // Retain at most the last active ink source, never the full collection.
  if (rotating) moving = { image, height, pixels }
  return pixels
}

function thumbnail(image, shape, large, table, turn, canvas) {
  const side = large ? 288 : 112
  const height = large ? PAINT_SIZE : PAINT_SIZE / 2
  const map = table(shape, side, height, turn)
  const source = decode(image, height, !!canvas)
  if (!canvas) {
    canvas = document.createElement('canvas')
    canvas.className = 'bauble-surface'
  }
  if (canvas.width !== side) canvas.width = canvas.height = side
  const context = canvas.getContext('2d')
  if (!frames.has(side)) frames.set(side, context.createImageData(side, side))
  const frame = frames.get(side)
  const output = new Uint32Array(frame.data.buffer)
  for (let i = 0; i < map.length; i++) {
    output[i] = map[i] ? source[map[i] - 1] : 0
  }
  context.putImageData(frame, 0, 0)
  return canvas
}

// A gift picker can contain hundreds of designs. Only build visible thumbnails
// and spread a large group of newly decoded pictures over animation frames.
const visible = new WeakMap()
const jobs = new Set()
let observer, frame, resource
function loadRenderer() {
  resource ??= prepare().then(
    (table) => (image, shape, large, turn, canvas) =>
      thumbnail(image, shape, large, table, turn, canvas),
    (error) => {
      resource = null
      throw error
    },
  )
  return resource
}

function drain() {
  const until = performance.now() + 4
  for (const job of jobs) {
    jobs.delete(job)
    job()
    if (performance.now() >= until) break
  }
  frame = jobs.size ? requestAnimationFrame(drain) : null
}

export function watchThumbnail(host, shape, load = loadRenderer) {
  const image = host.previousElementSibling
  const preview = host.closest('[data-paint-preview]')
  const hook = host.closest('.hanging, .fir-sample')
  let inView = !globalThis.IntersectionObserver
  let large = !!preview
  let pending = false
  let timer, retry, canvas, render, revision, paintedTurn
  let generation = 0
  const turn = () => degrees(hook?.dataset.turn)
  const ready = () =>
    inView &&
    image.complete &&
    image.naturalWidth &&
    preview?.dataset.render !== '3d' &&
    !hook?.hasAttribute('data-projected')

  function cancel() {
    if (!pending) return
    generation++
    pending = false
    clearTimeout(timer)
    if (jobs.delete(draw) && !jobs.size && frame != null) {
      cancelAnimationFrame(frame)
      frame = null
    }
    retry?.()
    retry = null
    if (moving?.image === image) moving = null
    if (canvas) {
      canvas.remove()
      canvas.width = 0
      canvas = null
    }
  }
  function schedule() {
    jobs.add(draw)
    frame ??= requestAnimationFrame(drain)
  }
  function draw() {
    if (!ready() || !pending) return
    const yaw = turn()
    if (canvas && paintedTurn === yaw) return
    try {
      const next = render(image, shape, large, yaw, canvas)
      if (!canvas) {
        // The small flat illustration has a slightly different silhouette
        // to the GLB, especially in the notches of the star and the heart.
        const glass = image.previousElementSibling
        if (hook && glass?.src)
          host.style.setProperty('--glass-outline', 'url("' + (glass.currentSrc || glass.src) + '")')
        host.append(next)
      }
      canvas = next
      paintedTurn = yaw
    } catch {
      cancel()
      pending = true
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
    load().then(
      (paint) => {
        if (!ready() || !pending || request !== generation) return
        render = paint
        schedule()
      },
      () => {
        if (request === generation) recover()
      },
    )
  }
  function sync() {
    if (!ready()) return cancel()
    // Coalesce pointer events and live snapshots. Keep the last complete
    // image on the branch until the new orientation is ready to replace it.
    if (canvas && turn() !== paintedTurn) return schedule()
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
  updates?.observe(parent, {
    attributeFilter: ['data-render', 'data-solid', 'data-projected', 'data-turn'],
  })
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
