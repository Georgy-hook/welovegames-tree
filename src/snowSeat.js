import { clamp, ease } from './parade/math.js'
import './snowSeat.css'

function part(parent, name, key) {
  const el = document.createElement('span')
  el.className = name
  el.dataset.support = key
  parent.append(el)
  return el
}

// Paint a small window onto the *same* centre/cover panorama as the game.
// Position the snow independently of the mask, even on a mirrored route.
// Only these little patches repaint. No screenshot, full-scene canvas or
// GPU readback is needed to follow a foot into a differently lit area.
export function snowPatch(parent, name, key, zoom = 1) {
  const el = part(parent, name, key)
  let w, h
  function place(x, y, width, height, opacity, order, mapX, mapY, mapWidth, mapHeight) {
    if (opacity <= 0 || !width || !height) {
      el.hidden = true
      return
    }
    if (el.hidden) el.hidden = false
    const style = el.style
    if (mapWidth !== w || mapHeight !== h) {
      w = mapWidth
      h = mapHeight
      style.backgroundSize = 'max(' + w * zoom + 'px, ' + h * zoom + 'px * var(--village-aspect)) auto'
    }
    style.backgroundPosition =
      'calc(50% + ' + (w / 2 - mapX) * zoom + 'px) calc(50% + ' + (h / 2 - mapY) * zoom + 'px)'
    style.width = width + 'px'
    style.height = height + 'px'
    style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'
    style.opacity = clamp(opacity)
    style.zIndex = order
  }
  return { el, place }
}

export function createSnowSeat(parent, key) {
  const shadow = part(parent, 'snow-contact', key)
  const rim = key === 'cloud' || key === 'phonograph' ? null : snowPatch(parent, 'snow-rim', key)
  let shade
  const foot = key === 'foot'
  const blade = key.startsWith('skater')
  const cane = key === 'model-cane'
  const boot = key === 'model-left' || key === 'model-right'
  const sink = cane ? 0.53 : foot ? 0.35 : blade ? 0.071 : boot ? 0.076 : 0.108
  function hide() {
    shadow.hidden = true
    if (shade) shade.hidden = true
    if (rim) rim.el.hidden = true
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
    bodyX,
    bodyWidth,
  }) {
    const reach = bodyWidth || width
    if (opacity <= 0 || width <= 0 || mapX < -reach || mapX > mapWidth + reach) return hide()
    // The soft shadow belongs to the whole body. Unlike the sharp contact
    // at a toe, it does not jump from side to side when the weight shifts.
    if (bodyWidth) {
      shade ??= part(parent, 'snow-shade', key)
      if (shade.hidden) shade.hidden = false
      const height = key === 'model-left' ? 0 : lift / bodyWidth
      const blur = Math.min(1, height)
      const span = (bodyWidth * (1 + 0.43 * blur)) / 100
      shade.style.transform =
        'translate3d(' +
        bodyX +
        'px,' +
        (y - bodyWidth * 0.025) +
        'px,0) scale(' +
        span +
        ',' +
        span * (1 + blur) +
        ')'
      shade.style.opacity = clamp(opacity / (1 + 1.65 * height))
    }
    if (shadow.hidden) shadow.hidden = false
    const altitude = Math.max(0, lift) / width
    const spread = 1 + (0.62 * altitude) / (1 + altitude)
    const size = (width * spread) / 100
    shadow.style.transform =
      'translate3d(' + x + 'px,' + y + 'px,0) scale(' + size + ',' + size * (blade ? 0.65 : 1) + ')'
    shadow.style.opacity = clamp(opacity / (1 + (rim ? 6 : 2.4) * altitude))
    if (!rim) return
    // A boot compresses the snow; the displaced edge settles again after
    // landing. Once the sole clears the ridge only its diffuse shadow stays.
    const pressure = 1 - ease(lift / depth)
    const d = depth * (1 + impact * 0.34)
    // The thin shaft extends a little below the rubber ferrule.
    const rise = d * ((cane ? 0.19 : foot ? 0.35 : 0.31) - 0.65 * (1 - pressure))
    rim.place(
      x,
      y - rise,
      width * (blade ? 1.18 : cane ? 1.85 : foot ? 1.64 : 1.36),
      d * (foot ? 4.4 : cane ? 3.35 : 4),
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
      shadow.remove()
      shade?.remove()
      rim?.el.remove()
    },
  }
}
