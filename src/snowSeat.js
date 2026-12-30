import { clamp, ease } from './parade/math.js'
import './snowSeat.css'

// Decode the displayed image itself, without a second request or a preload.
// The marker belongs to this exact node. A slow response for a previous tree
// must never uncover the new owner's shadows or invisible buttons.
export async function revealSnowArt({ currentTarget: image }) {
  try {
    await image.decode?.()
  } catch {
    return
  }
  if (image.isConnected && image.complete && image.naturalWidth) image.dataset.snowReady = ''
}

function part(parent, name, key) {
  const el = document.createElement('span')
  el.className = name
  el.dataset.support = key
  parent.append(el)
  return el
}

// A lifted skate may stay off the ground for many consecutive frames.
function conceal(el) {
  if (el && !el.hidden) el.hidden = true
}

// Keep CSS transforms as numbers until the actual contact moves. Reusing the
// floor and scale is common while a visitor stands still or holds a pose.
function shadowLayer(parent, name, key) {
  const el = part(parent, name, key)
  let left, top, sx, sy, alpha
  return {
    hide: () => conceal(el),
    remove: () => el.remove(),
    place(x, y, width, height, opacity) {
      if (el.hidden) el.hidden = false
      if (x !== left || y !== top || sx !== width || sy !== height) {
        left = x
        top = y
        sx = width
        sy = height
        el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + width + ',' + height + ')'
      }
      if (alpha !== opacity) {
        alpha = opacity
        el.style.opacity = clamp(opacity)
      }
    },
  }
}

// Paint a small window onto the *same* centre/cover panorama as the game.
// Position the snow independently of the mask, even on a mirrored route.
// Only these little patches repaint. No screenshot, full-scene canvas or
// GPU readback is needed to follow a foot into a differently lit area.
export function snowPatch(parent, name, key, zoom = 1) {
  const el = part(parent, name, key)
  let w, h, sampleX, sampleY, priorWidth, priorHeight, alpha, layer
  function place(x, y, width, height, opacity, order, mapX, mapY, mapWidth, mapHeight) {
    if (opacity <= 0 || !width || !height) {
      conceal(el)
      return
    }
    if (el.hidden) el.hidden = false
    const style = el.style
    const resized = mapWidth !== w || mapHeight !== h
    if (resized) {
      w = mapWidth
      h = mapHeight
      style.backgroundSize = 'max(' + w * zoom + 'px, ' + h * zoom + 'px * var(--village-aspect)) auto'
    }
    if (resized || mapX !== sampleX || mapY !== sampleY) {
      sampleX = mapX
      sampleY = mapY
      style.backgroundPosition =
        'calc(50% + ' + (w / 2 - mapX) * zoom + 'px) calc(50% + ' + (h / 2 - mapY) * zoom + 'px)'
    }
    if (width !== priorWidth) {
      priorWidth = width
      style.width = width + 'px'
    }
    if (height !== priorHeight) {
      priorHeight = height
      style.height = height + 'px'
    }
    // Props and parcels append their own rotation after each placement.
    style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'
    if (opacity !== alpha) {
      alpha = opacity
      style.opacity = clamp(opacity)
    }
    if (order !== layer) {
      layer = order
      style.zIndex = order
    }
  }
  return { el, place }
}

export function createSnowSeat(parent, key) {
  const contact = shadowLayer(parent, 'snow-contact', key)
  const rim = key === 'cloud' || key === 'phonograph' ? null : snowPatch(parent, 'snow-rim', key)
  let shade
  const foot = key === 'foot'
  const blade = key.startsWith('skater')
  const cane = key === 'model-cane'
  const boot = key === 'model-left' || key === 'model-right'
  const sink = cane ? 0.53 : foot ? 0.35 : blade ? 0.071 : boot ? 0.076 : 0.108
  function hide() {
    contact.hide()
    shade?.hide()
    conceal(rim?.el)
  }
  function update({
    x,
    y,
    width,
    lift = 0,
    opacity = 1,
    mapX = x,
    mapY = y,
    mapWidth,
    mapHeight,
    order = 1,
    depth = Math.max(1.25, width * sink),
    impact = 0,
    packed = false,
    profile,
    bodyX,
    bodyWidth,
  }) {
    const reach = bodyWidth || width
    if (opacity <= 0 || width <= 0 || mapX < -reach || mapX > mapWidth + reach) return hide()
    // The soft shadow belongs to the whole body. Unlike the sharp contact
    // at a toe, it does not jump from side to side when the weight shifts.
    if (bodyWidth) {
      shade ??= shadowLayer(parent, 'snow-shade', key)
      const height = key === 'model-left' ? 0 : lift / bodyWidth
      const blur = Math.min(1, height)
      const span = (bodyWidth * (1 + 0.43 * blur)) / 100
      shade.place(bodyX, y - bodyWidth * 0.025, span, span * (1 + blur), opacity / (1 + 1.65 * height))
    } else shade?.hide()
    const altitude = Math.max(0, lift) / width
    const spread = 1 + (0.62 * altitude) / (1 + altitude)
    const footprint = packed ? (profile?.spread ?? 1) : 1
    const size = (width * spread * footprint) / 100
    contact.place(x, y, size, size * (blade ? 0.65 : 1), opacity / (1 + (rim ? 6 : 2.4) * altitude))
    if (!rim) return
    // A boot compresses the snow; the displaced edge settles again after
    // landing. Once the sole clears the ridge only its diffuse shadow stays.
    const pressure = 1 - ease(lift / depth)
    const d = depth * (1 + impact * 0.34)
    // The thin shaft extends a little below the rubber ferrule.
    // The displaced near bank hides part of the sole. Leave the actor's
    // pivot in place so held objects, hits and the other foot stay attached.
    const lip = profile?.edge ?? (profile?.sink ? 0.02 : 0.61)
    const edge = packed ? lip : cane ? 0.19 : foot ? 0.35 : 0.31
    const rise = d * (edge - 0.65 * (1 - pressure))
    rim.place(
      x,
      y - rise,
      width * footprint * (blade ? 1.18 : cane ? 1.85 : foot ? 1.64 : 1.36),
      d * (foot ? 4.4 : cane ? 3.35 : footprint > 1 ? 5.3 : 4),
      pressure * opacity,
      order,
      mapX,
      mapY - rise,
      mapWidth,
      mapHeight,
    )
  }
  return {
    update,
    hide,
    remove() {
      contact.remove()
      shade?.remove()
      rim?.el.remove()
    },
  }
}
