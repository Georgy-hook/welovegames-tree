import { fieldLight, canopyShade } from '../fieldLight.js'
import { clamp, ease } from './math.js'

// Project a screen-space silhouette down to the snow. The light is fixed to
// the village, not to the sprite. A right-hand entrance only mirrors the
// pose. A jumping animal's feet leave its shadow in the direction of light.
export function projectShadow({ center, middle, spin, facing }, ground, { castX, castY }) {
  const radians = (spin * Math.PI) / 180
  const c = Math.cos(radians)
  const s = Math.sin(radians)
  const height = ground - middle
  return {
    x: center + castX * height,
    y: ground + castY * height,
    a: (c - castX * s) * facing,
    b: -castY * s * facing,
    c: -s - castX * c,
    d: -castY * c,
  }
}

// A small copy of the active frame's alpha, never a second model render or
// a CPU readback. The blur is applied *after* projection so it stays soft
// across the narrow axis. Sprites update the mask only on a change of cel.
const side = 128
function silhouette(parent, key) {
  const plane = document.createElement('span')
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = side
  let ctx
  try {
    ctx = canvas.getContext('2d')
  } catch {
    return
  }
  if (!ctx) return
  plane.dataset.caster = key
  plane.hidden = true
  plane.append(canvas)
  parent.append(plane)
  let photo, crop, tint
  function paint(source, sheet, cell, shade, live) {
    if (!live && source === photo && cell === crop && shade === tint) return
    // Match object-fit: contain, including the portrait's trimmed sheets
    // centered on the untrimmed 210px rig. The canvas is already mirrored
    // and banked in Three; pre-rendered cells use the sprite transform.
    const w = sheet?.width ?? (source.naturalWidth || source.width)
    const h = sheet?.height ?? (source.naturalHeight || source.height)
    const x = sheet ? (cell % 4) * w : 0
    const y = sheet ? Math.floor(cell / 4) * h : 0
    const scale = side / (sheet ? 210 : Math.max(w, h))
    const width = w * scale
    const height = h * scale
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(source, x, y, w, h, (side - width) / 2, (side - height) / 2, width, height)
    ctx.globalCompositeOperation = 'source-in'
    ctx.fillStyle = shade
    ctx.fillRect(0, 0, side, side)
    photo = source
    crop = cell
    tint = shade
  }
  return { plane, canvas, paint }
}

export function paradeShadows(game, id) {
  const village = game.querySelector(':scope > .village')
  const shadows = new Map()
  let layer, pool, illuminated
  function groundLayer() {
    if (!layer) {
      layer = document.createElement('div')
      layer.className = 'parade-shadows'
      layer.dataset.cast = id
      village.append(layer)
    }
    return layer
  }
  function lantern(body, ground, power, frame) {
    if (!village || !body.opacity) return
    if (!pool) {
      pool = document.createElement('div')
      pool.className = 'snow-spill fox-pool'
      groundLayer().append(pool)
    }
    illuminated = frame
    if (pool.hidden) pool.hidden = false
    // Same 255,216 lantern origin within the 320px cel as the flying spark.
    const a = (body.spin * Math.PI) / 180
    const x = body.center + (body.width * (95 * body.facing * Math.cos(a) - 56 * Math.sin(a))) / 320
    // The handheld lamp is emissive. Only the silhouettes below should
    // be attenuated by the opacity of the sun or moon shadow.
    pool.style.opacity = clamp(body.opacity * power * 0.96)
    pool.style.transform = `translate3d(${x}px,${ground}px,0) scale(${(body.width * 1.28) / side})`
  }
  function place(body, ground, lift, frame, stage) {
    const { width, center, opacity, key, sheet, cell, image, live } = body
    if (!(width > 0) || !village || !image || opacity <= 0) return
    const altitude = Math.max(0, lift / width)
    // Pull the shade out of the picture with the actor. On right-hand
    // exits a long cast could otherwise be cut off before leaving the snow.
    const edge = ease((stage.w - center + 0.26 * width) / (0.53 * width))
    const strength = (clamp(opacity) * edge * (body.actor ? 1 : 0.82)) / (1 + altitude * 1.6)
    if (strength < 0.045 || center < -width) return
    const light = fieldLight(stage.day)
    const p = projectShadow(
      live ? { center, middle: body.middle, spin: 0, facing: 1 } : body,
      ground,
      light,
    )
    if (p.x < -width || p.x > stage.w + width || p.y > stage.mapHeight + width * 0.3) return
    if (!shadows.has(key)) shadows.set(key, silhouette(groundLayer(), key))
    const mask = shadows.get(key)
    if (!mask) return
    const { plane, canvas } = mask
    mask.paint(image, sheet, cell, light.shade, live)
    mask.frame = frame
    if (plane.hidden) plane.hidden = false
    // Sample the receiving spot as well. A flyer may still be in full
    // sunlight while its shadow crosses the one already on the ground.
    const dim = Math.max(body.shelter || 0, canopyShade(game, p.x, p.y, width))
    plane.style.opacity =
      light.opacity * strength * (1 - 0.72 * dim) * (1 - 0.5 * (body.illumination || 0))
    plane.style.transform = `translate3d(${p.x}px,${p.y}px,0) scale(${width / side})`
    plane.style.filter = `blur(${1.85 + 6.2 * clamp(altitude * 0.7)}px)`
    canvas.style.transform = `matrix(${p.a},${p.b},${p.c},${p.d},0,0)`
  }
  return {
    place,
    lantern,
    finish(frame) {
      if (pool && illuminated !== frame && !pool.hidden) pool.hidden = true
      for (const mask of shadows.values()) {
        if (mask && mask.frame !== frame && !mask.plane.hidden) mask.plane.hidden = true
      }
    },
    close() {
      layer?.remove()
      shadows.clear()
    },
  }
}
