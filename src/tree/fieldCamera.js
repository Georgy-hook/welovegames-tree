import { baseTop, fullFit } from './cameraMath.js'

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
    depth = portrait ? 70 : 100
  } else if (lamp - bank >= size + 42 * scale) {
    // The last step ends at x=295 on the 1672px panorama. Fit the
    // cabinet between it and the lamppost even when the rail recedes.
    x = Math.max(lamp - 92 * scale, bank + 0.48 * size)
    // On a cinema-wide crop the lower bank is already outside the
    // usable snow. Keep the delivery lane below the cabinet.
    depth = Math.min(143, Math.max(113, height / (4 * scale) - 30))
  } else {
    const start = Math.max(bank + 5, lampEdge)
    size = Math.min(size, Math.max(46, branches - start))
    // In a low landscape window the bows reach almost as far back as
    // the cabinet. Keep a passage on its right, clear of the lamp.
    const inset = Math.min((branches - start) / 2, Math.max(0, height - 350) + size * 0.46)
    x = start + Math.max(size * 0.46, inset)
    depth = portrait ? 70 : 68 + Math.min(34, Math.max(0, (height - 320) * 0.22))
  }
  size = Math.max(45, size)
  // The soles land 93.1% down the square. Use its centre as the pivot.
  const y = Math.min(height - 64, height / 2 + depth * scale) - size * (0.931 - 0.5)
  return { x, y, size, bank, mapWidth: width, mapHeight: height }
}

export function hornSeat(viewport, area, rail) {
  // Reserve the adult canopy. Growth never moves the gramophone.
  return onSnow(area, rail, fullFit(viewport.width / viewport.height) * viewport.height * 0.8)
}

// One map, one camera. The two fixed reference points are the centre of
// the trunk and the top of its layout box. The canopy is drawn at the
// projected resolution, everything else uses the same affine transform.
export function fieldProjection(camera, viewport, area, rail) {
  const { size, fit, side, top, detail, editing } = camera
  const centre = viewport.left - area.left + viewport.width / 2
  const origin = viewport.top - area.top
  const h = viewport.height
  const scale = size / fit
  const width = h * size * 0.8
  const treeTop = origin + h * baseTop(fit, editing)
  const plant = { left: centre - width * (0.5 + side), top: origin + h * top, width, height: h * size }
  return {
    detail,
    landscape: camera.landscape,
    scale,
    x: detail ? centre * (1 - scale) - side * width : 0,
    y: detail ? plant.top - treeTop * scale : 0,
    left: area.left,
    top: area.top,
    mapWidth: area.width,
    mapHeight: area.height,
    horn: hornSeat(viewport, area, rail),
    fit,
    treeLeft: centre - fit * h * 0.4,
    treeWidth: fit * h * 0.8,
    treeTop,
    plant,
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
  // Opt in from CSS. A layer mounted mid-gesture gets the current frame
  // immediately, without rescanning the game or copying a sibling's style.
  game.style.setProperty('--field-view', transform)
  game.fieldCamera = field
  game.dispatchEvent(new CustomEvent('field-camera', { detail: field }))
}
