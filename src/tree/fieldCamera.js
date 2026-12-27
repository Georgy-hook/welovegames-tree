import { fullFit, limit } from './cameraMath.js'

// The panorama scales with background-size: cover. Use the same lamppost
// and snowline as the visiting actors, independently of the chat width.
function onSnow({ left, width, height }, controls, treeWidth) {
  const portrait = width * 3 <= height * 2
  const scale = Math.max(width / (portrait ? 628 : 1672), height / 941)
  const lamp = width / 2 - 397 * scale
  const lampEdge = lamp + 33 * scale
  const horizontal = controls.width > width * 0.45
  const bank = horizontal ? 0 : controls.right - left
  const branches = (width - treeWidth * 0.71) / 2
  let size = Math.min(163, height * 0.155, width * 0.17)
  let x, depth
  if (horizontal) {
    // Short, nearly square windows still use the phone toolbar but
    // expose the lamppost on the wide panorama. Clear its whole base.
    x = Math.max(size * 0.68, Math.min(width * 0.141, branches - size * 0.39))
    if (!portrait) x = Math.max(x, lampEdge + size * 0.46)
    depth = portrait ? 70 : 85
  } else if (lamp - bank >= size + 42 * scale) {
    x = bank + 0.58 * (lamp - bank)
    depth = 151
    // On ultrawide displays the bottom controls bring the snow line
    // back to the steps. Slide into the gap between the steps and lamp.
    const shortfall = Math.max(0, depth * scale - (height / 2 - 64))
    const gap = lamp - 78 * scale
    x += Math.min(1, shortfall / (30 * scale)) * Math.max(0, gap - x)
  } else {
    const start = Math.max(bank + 5, lampEdge)
    size = Math.min(size, Math.max(46, branches - start))
    // In a low landscape window the bows reach almost as far back as
    // the cabinet. Keep a passage on its right, clear of the lamp.
    const inset = Math.min((branches - start) / 2, Math.max(0, height - 350) + size * 0.46)
    x = start + Math.max(size * 0.46, inset)
    depth = 83
  }
  size = Math.max(45, size)
  // The soles land 93.1% down the square. Use its centre as the pivot.
  const y = Math.min(height - 64, height / 2 + depth * scale) - size * (0.931 - 0.5)
  return { x, y, size, bank, mapWidth: width, mapHeight: height }
}

// Project the ground plane without moving the HUD. The fir is nearer than
// the village. Keep the snow line near its base and never expose a map edge.
export function fieldProjection(camera, viewport, area, rail) {
  const { size, fit, side, page, span, top, detail } = camera
  const centre = viewport.left - area.left + viewport.width * 0.5
  const origin = viewport.top - area.top
  const height = viewport.height * size
  const width = height * 0.8
  const zoom = Math.max(0, size - fit)
  const treeWidth = fit * viewport.height * 0.8
  // The gramophone is planted in the village. Reserve the full-grown
  // canopy so the cabinet and the camera pivot never move on a feed.
  const roomWidth = fullFit(viewport.width / viewport.height) * viewport.height * 0.8
  const horn = onSnow(area, rail, roomWidth)
  // Ease the zoom pivot towards the gramophone when a centred zoom
  // would push it under the toolbar. Explicit sideways panning stays free.
  const clearance = Math.max(0, horn.x - horn.size * 0.5 - horn.bank - 3)
  const depth = (0.38 * zoom) / (1 + 0.2 * zoom)
  const room = clearance / Math.max(1, centre - horn.x)
  const k = depth * (0.55 + (0.45 * room) / (0.08 + depth + room))
  // Reserve space for the enlarged cabinet. A smooth saturation prevents
  // a sudden change of direction as it approaches the rail.
  const shift = Math.max(1, clearance * 0.35)
  const drift = shift * -Math.expm1((-k * Math.max(0, centre - horn.x)) / shift)
  const x = limit(-k * horn.x - drift - side * width * 0.2, -k * area.width, 0)
  const y = limit(
    -k * (origin + viewport.height * 0.945) + page * span * viewport.height * Math.min(0.24, k),
    -k * area.height,
    0,
  )
  return {
    detail,
    scale: 1 + k,
    x: x || 0,
    y: y || 0,
    mapWidth: area.width,
    mapHeight: area.height,
    treeWidth,
    horn,
    // Visitors follow routes in the unscaled clearing, including snow imprints.
    // Zooming cannot shorten a stride or move the obstacle mid-step.
    treeTop: origin + viewport.height * (0.9444 - fit * 0.96),
    plant: { left: centre - width * (0.5 + side), top: origin + viewport.height * top, width, height },
  }
}

// Reading any of these boxes while React is committing new gifts or lights
// forces a synchronous layout of the whole clearing. They depend on the
// HUD and viewport, never on a tree's height or the camera transform.
export function measureField(view) {
  const game = view.parentElement
  const viewport = view.getBoundingClientRect()
  if (!viewport.height || !viewport.width) return
  const rail = game.querySelector(':scope > .rail')
  if (!rail) return
  return { viewport, area: game.getBoundingClientRect(), rail: rail.getBoundingClientRect() }
}

// Size changes arrive from ResizeObserver. A keyboard or safe-area change
// can also move an unchanged frame relative to the pointer's client pixels.
export function watchField(view, change) {
  const game = view.parentElement
  const rail = game.querySelector(':scope > .rail')
  const sync = () => change(measureField(view))
  sync()
  const observer = new ResizeObserver(sync)
  observer.observe(view)
  observer.observe(game)
  if (rail) observer.observe(rail)
  const events = new AbortController()
  const options = { signal: events.signal, passive: true }
  for (const target of [window, window.visualViewport]) {
    target?.addEventListener('resize', sync, options)
    target?.addEventListener('scroll', sync, options)
  }
  return () => {
    events.abort()
    observer.disconnect()
  }
}

export function projectField(view, camera, space) {
  if (!space) return
  const game = view.parentElement
  const field = fieldProjection(camera, space.viewport, space.area, space.rail)
  const { x, y, scale } = field
  const transform = scale === 1 ? 'none' : `translate3d(${x}px,${y}px,0) scale(${scale})`
  // Only siblings move. Snow can be toggled mid-zoom. Never walk into
  // the hundreds of individual ornaments, UI elements and snowflakes.
  for (let layer = game.firstElementChild; layer; layer = layer.nextElementSibling) {
    if (layer.matches('.village,.parade,.falling-snow,.figure-field')) layer.style.transform = transform
  }
  game.fieldCamera = field
  game.dispatchEvent(new CustomEvent('field-camera', { detail: field }))
}
