import { exposedFigure } from '../tree/figureHit.js'

// Inputs are shared by the entire group. The DOM rectangles around a guest
// include transparent margins, and camera motion is applied to their common
// parent. Work directly from the last painted pose, including fallback sheets.
const shape = {
  keeper: [0.225, 0.465],
  georgy: [0.36, 0.45],
  airmail: [0.46, 0.31],
  flamingo: [0.49, 0.31],
  santa: [0.49, 0.47],
  cat: [0.41, 0.39],
  rabbit: [0.34, 0.46],
  elf: [0.34, 0.46],
  fox: [0.38, 0.43],
  penguin: [0.36, 0.43],
  'snow-friend': [0.34, 0.48],
}
const round = [0.46, 0.46]

// A small mobile target can grow into empty air, never over a different
// actor. Prefer the actual silhouette before comparing draw order.
export function proximity(body, point, padding) {
  if (!(body.opacity > 0.2 && body.width >= 4)) return
  const dx = point.x - body.center
  const dy = point.y - body.middle
  const [a, b] = shape[body.art ?? body.actor] ?? round
  let u = dx,
    v = dy
  if (body.spin) {
    const rad = (body.spin * Math.PI) / 180
    u = dx * Math.cos(rad) + dy * Math.sin(rad)
    v = dy * Math.cos(rad) - dx * Math.sin(rad)
  }
  const rx = body.width * a,
    ry = body.height * b
  if (Math.abs(u) > rx + padding || Math.abs(v) > ry + padding) return
  const distance = (u / rx) ** 2 + (v / ry) ** 2
  if (distance <= 1) return 0
  if ((u / (rx + padding)) ** 2 + (v / (ry + padding)) ** 2 <= 1)
    return Math.hypot(u, v) * (1 - 1 / Math.sqrt(distance))
}

export function targetAt(acts, point, padding, background) {
  let best, spare
  for (const [stage, act] of acts) {
    if (
      !stage.size ||
      (!act.visible() && stage.actor !== 'wind') ||
      stage.signal.aborted ||
      point.x < 0 ||
      point.y < 0 ||
      point.x > stage.w ||
      point.y > stage.mapHeight
    )
      continue
    if (stage.actor === 'wind') {
      if (background)
        spare = { stage, act, body: { key: 'wind', actor: 'wind', center: point.x }, point }
      continue
    }
    const consider = (body) => {
      if (!body.key || body.serial !== act.frame()) return
      const gap = proximity(body, point, padding)
      if (
        gap == null ||
        (best && (gap > best.gap || (gap === best.gap && body.order < best.body.order)))
      )
        return
      best = { stage, act, body, point, gap }
    }
    consider(act.model)
    for (const piece of act.pieces.values()) consider(piece)
  }
  return best ?? spare
}

function clearOfBushes(point, { mapWidth, mapHeight }) {
  if (mapWidth * 3 <= mapHeight * 2) return true
  const scale = Math.max(mapWidth / 1672, mapHeight / 941)
  const y = (point.y - mapHeight / 2) / scale + 470.5
  const x = 836 - Math.abs(point.x - mapWidth / 2) / scale
  return y < 702 || x > Math.min(354, (y - 702) * 2.1 + 74)
}

export function sceneInput(layer, view, signal) {
  const game = layer.parentElement
  const plant = view.querySelector('.plant')
  const acts = new Map()
  const listen = { capture: true, signal, passive: true }
  let press, hover, guard, cursor, lastFrame
  const blocked = () =>
    signal.aborted ||
    document.hidden ||
    game.matches('[inert],[data-modal],[data-threading]') ||
    view.matches('[inert],[data-placing],[data-dragging]') ||
    plant?.matches('[data-panning],[data-holding],[data-turning],[data-threading]')
  const surface = (target) => target === game || target === view || (plant && target === plant)
  function project(event) {
    const stage = acts.keys().next().value
    const { x = 0, y = 0, scale = 1 } = game.fieldCamera ?? {}
    return {
      x: (event.clientX - (stage?.originLeft ?? 0) - x) / scale,
      y: (event.clientY - (stage?.originTop ?? 0) - y) / scale,
      scale,
    }
  }
  function lookup(point, touch, background) {
    const found = targetAt(acts, point, (touch ? 10 : 3) / point.scale, background)
    return found && clearOfBushes(point, found.stage) ? found : undefined
  }
  function setCursor(next) {
    if (cursor === next) return
    cursor?.removeAttribute('data-scene-hover')
    cursor = next
    cursor?.setAttribute('data-scene-hover', '')
  }
  function refresh(now) {
    if (!hover || now === lastFrame) return
    lastFrame = now
    setCursor(lookup(hover.point, false, false) ? hover.target : undefined)
  }
  function reset() {
    hover = press = guard = undefined
    setCursor()
  }
  function down(e) {
    reset()
    if (!e.isPrimary || e.button !== 0 || !surface(e.target) || blocked() || e.defaultPrevented) return
    const point = project(e)
    const found = lookup(point, e.pointerType !== 'mouse', e.target !== plant)
    if (
      !found ||
      (e.target === plant && plant.coversScene?.(e.clientX, e.clientY) !== false) ||
      exposedFigure(view, e)
    )
      return
    press = { ...found, start: e, side: point.x < found.body.center ? -1 : 1 }
  }
  const moved = (e) => Math.hypot(e.clientX - press.start.clientX, e.clientY - press.start.clientY) >= 7
  function move(e) {
    if (press && (e.pointerId !== press.start.pointerId || moved(e))) press = undefined
    if (e.pointerType !== 'mouse' || e.buttons || !acts.size) return
    if ((e.target === game || e.target === view) && !blocked()) {
      hover = { point: project(e), target: e.target }
      refresh(e.timeStamp)
    } else {
      hover = undefined
      setCursor()
    }
  }
  function up(e) {
    if (!press) return
    const { stage, act, body, point, start, side } = press
    const ok = e.pointerId === start.pointerId && !moved(e) && e.timeStamp - start.timeStamp < 430
    press = undefined
    if (
      !ok ||
      e.defaultPrevented ||
      blocked() ||
      stage.signal.aborted ||
      (!act.visible() && stage.actor !== 'wind')
    )
      return
    const target = document.elementFromPoint(e.clientX, e.clientY)
    if (
      !surface(target) ||
      (target === plant &&
        (start.target !== plant || plant.coversScene?.(e.clientX, e.clientY) !== false))
    )
      return
    // Keep the original target when the actor runs out from under a finger.
    // Do not redirect a vanishing prop to its owner or to the wind.
    if (body.key !== 'wind' && (body.serial !== act.frame() || body.opacity <= 0.12)) return
    act.answer(body, point, side)
    guard = e
  }
  function click(e) {
    if (
      !guard ||
      !e.detail ||
      e.timeStamp - guard.timeStamp > 480 ||
      !surface(e.target) ||
      Math.hypot(e.clientX - guard.clientX, e.clientY - guard.clientY) > 9
    )
      return
    guard = undefined
    e.preventDefault()
    e.stopPropagation()
  }
  // Existing keyboard focus on the clearing doubles as a way to greet a
  // passing guest. A second press can reach the other player in a duet.
  let previous
  function key(e) {
    if (
      e.target !== view ||
      !['Enter', ' '].includes(e.key) ||
      e.defaultPrevented ||
      e.repeat ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.isComposing ||
      blocked()
    )
      return
    const rect = layer.getBoundingClientRect()
    const scale = game.fieldCamera?.scale ?? 1
    const candidates = []
    let wind
    for (const [stage, act] of acts) {
      if (stage.actor === 'wind') {
        wind = lookup({ x: stage.w * 0.3, y: stage.top + stage.h * 0.68, scale }, false, true)
        continue
      }
      for (const body of [act.model, ...act.pieces.values()]) {
        if (!body.actor || body.serial !== act.frame()) continue
        const point = { x: body.center, y: body.middle, scale }
        const target = document.elementFromPoint(rect.left + point.x * scale, rect.top + point.y * scale)
        if (!surface(target) || target === plant) continue
        const choice = lookup(point, false, false)
        if (choice?.body === body) candidates.push(choice)
      }
    }
    if (wind?.body.key === 'wind') candidates.push(wind)
    if (!candidates.length) return
    const choice = candidates[(candidates.findIndex((c) => c.body === previous) + 1) % candidates.length]
    e.preventDefault()
    previous = choice.body
    choice.act.answer(choice.body, choice.point, 1)
  }
  window.addEventListener('pointerdown', down, listen)
  window.addEventListener('pointermove', move, listen)
  window.addEventListener('pointerup', up, listen)
  window.addEventListener('click', click, { capture: true, signal })
  view.addEventListener('keydown', key, { signal })
  window.addEventListener('blur', reset, { signal })
  for (const type of ['wheel', 'pointercancel', 'resize', 'pagehide'])
    window.addEventListener(type, reset, listen)
  window.addEventListener(
    'pointerout',
    (e) => {
      if (!e.relatedTarget && e.pointerType === 'mouse') reset()
    },
    listen,
  )
  document.addEventListener('visibilitychange', reset, listen)
  game.addEventListener('field-camera', reset, { signal })
  signal.addEventListener('abort', reset, { once: true })
  return {
    add(stage, act) {
      acts.set(stage, act)
      stage.signal.addEventListener(
        'abort',
        () => {
          acts.delete(stage)
          if (press?.stage === stage) press = undefined
          if (!acts.size) reset()
          else if (hover) refresh(performance.now())
        },
        { once: true },
      )
    },
    refresh,
  }
}
