import { wingPhase } from './wingPhase.js'

// Inputs are shared by the entire group. The DOM rectangles around a guest
// include transparent margins, and camera motion is applied to their common
// parent. Work directly from the last painted pose, including fallback sheets.
// Local ellipses [centre x, centre y, radius x, radius y] in fractions of
// the track. Fit broad and narrow parts separately so a magnified cloud
// is clickable at its tips without taking taps beside the rider's head.
const shape = {
  keeper: [[0, 0, 0.225, 0.465]],
  georgy: [
    [0, -0.095, 0.15, 0.38],
    [0, 0.327, 0.38, 0.145],
    [-0.135, -0.28, 0.06, 0.15],
  ],
  airmail: [
    [-0.025, 0, 0.41, 0.188],
    [0.28, 0, 0.075, 0.18],
  ],
  santa: [
    [-0.249, 0, 0.228, 0.467],
    [-0.236, 0.345, 0.247, 0.136],
    [0.18, 0.135, 0.31, 0.24],
    [0.29, -0.19, 0.168, 0.29],
  ],
  cat: [[0, 0, 0.41, 0.39]],
  rabbit: [[0, 0, 0.34, 0.46]],
  elf: [[0, 0, 0.34, 0.46]],
  fox: [[0, 0, 0.38, 0.43]],
  penguin: [[0, 0, 0.36, 0.43]],
  'snow-friend': [[0, 0, 0.34, 0.48]],
}
const round = [[0, 0, 0.46, 0.46]]
// The live plane rolls in depth as well as turning in the picture plane.
const bankedPlane = [...shape.airmail, [-0.135, -0.1, 0.19, 0.18], [0.12, 0.1, 0.18, 0.18]]
// Share the eight wing poses with the fallback sheets. The head and
// trailing feet keep the same envelope throughout each stroke.
const bird = [
  [-0.095, 0.04, 0.22, 0.27],
  [-0.056, -0.16, 0.225, 0.28],
  [-0.1, -0.17, 0.19, 0.27],
  [-0.12, -0.145, 0.19, 0.28],
  [-0.11, 0, 0.204, 0.253],
  [-0.15, 0.105, 0.165, 0.235],
  [-0.13, 0.12, 0.16, 0.255],
  [-0.11, 0.12, 0.16, 0.255],
].map((wing) => [[0, 0, 0.48, 0.12], [0.36, -0.02, 0.14, 0.15], [-0.36, 0.017, 0.09, 0.09], wing])

// A small mobile target can grow into empty air, never over a different
// actor. Prefer the actual silhouette before comparing draw order.
export function proximity(body, point, padding, contact) {
  if (!(body.opacity > 0.2 && body.width >= 4)) return
  const dx = point.x - body.center
  const dy = point.y - body.middle
  const extent = Math.max(body.width, body.height) * 0.71 + padding
  if (Math.abs(dx) > extent || Math.abs(dy) > extent) return
  let zones = shape[body.art ?? body.actor] ?? round
  if (body.actor === 'flamingo') zones = bird[wingPhase(body.wingTime ?? 0)]
  if (body.actor === 'airmail' && !body.track) zones = bankedPlane
  let cos = 1,
    sin = 0
  if (body.spin) {
    const rad = (body.spin * Math.PI) / 180
    cos = Math.cos(rad)
    sin = Math.sin(rad)
  }
  const sign = body.facing < 0 ? -1 : 1
  const u = (dx * cos + dy * sin) * sign
  const v = dy * cos - dx * sin
  let nearest = Infinity
  for (const [cx, cy, a, b] of zones) {
    const x = u - body.width * cx
    const y = v - body.height * cy
    const rx = body.width * a
    const ry = body.height * b
    if (Math.abs(x) > rx + padding || Math.abs(y) > ry + padding) continue
    const distance = (x / rx) ** 2 + (y / ry) ** 2
    if (distance <= 1) {
      if (contact) {
        contact.x = point.x
        contact.y = point.y
      }
      return 0
    }
    if ((x / (rx + padding)) ** 2 + (y / (ry + padding)) ** 2 > 1) continue
    const fraction = 1 - 1 / Math.sqrt(distance)
    const gap = Math.hypot(x, y) * fraction
    if (gap >= nearest) continue
    nearest = gap
    // On pointer-down the visibility check needs the actual boundary
    // of this part, which can be a long way from the actor's centre.
    if (contact) {
      contact.x = point.x - fraction * (sign * x * cos - y * sin)
      contact.y = point.y - fraction * (sign * x * sin + y * cos)
    }
  }
  if (nearest < Infinity) return nearest
}

export function targetAt(acts, point, padding, background) {
  let best, spare
  for (const [stage, act] of acts) {
    if (
      !stage.size ||
      !act.visible() ||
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

// There are gaps between boughs and the two banks have different outlines.
// Sample the same alpha as the CSS mask once, outside the input/paint loops.
// Only the two lower corners contain bushes. Keep 74 KiB of alpha, no
// references to the canvas or the full bitmap after reading the corners.
const bankWidth = 432,
  bankTop = 597,
  stride = bankWidth / 2
let banks, preparing
function prepareBanks() {
  if (banks || preparing || typeof Image === 'undefined') return
  const mask = new Image()
  mask.src = '/parade/clearing.webp'
  preparing = mask
    .decode()
    .then(() => {
      const canvas = document.createElement('canvas')
      canvas.width = bankWidth
      canvas.height = (941 - bankTop) / 2
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return
      for (const [at, offset] of [
        [0, 0],
        [1672 - bankWidth, stride],
      ])
        ctx.drawImage(mask, at, bankTop, bankWidth, 941 - bankTop, offset, 0, stride, canvas.height)
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
      banks = new Uint8Array(data.length / 4)
      for (let i = 0; i < banks.length; i++) banks[i] = data[i * 4 + 3]
    })
    .catch(() => {})
    .finally(() => {
      preparing = undefined
    })
}

function clearOfBushes(point, { mapWidth, mapHeight }) {
  if (mapWidth * 3 <= mapHeight * 2) return true
  const scale = Math.max(mapWidth / 1672, mapHeight / 941)
  const y = (point.y - mapHeight / 2) / scale + 470.5
  const x = (point.x - mapWidth / 2) / scale + 836
  const edge = Math.min(x, 1672 - x)
  if (y < bankTop || edge >= bankWidth) return true
  if (!banks) return y < 702 || edge > Math.min(354, (y - 702) * 2.1 + 74)
  const u = x < bankWidth ? x : x - (1672 - 2 * bankWidth)
  return banks[Math.floor((y - bankTop) / 2) * bankWidth + Math.floor(u / 2)] >= 128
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
  const snow = game.querySelector('.village')
  const ground = (target) => !!target && (target === game || target === view || target === snow)
  // The lamps mount and unmount as the player changes trees. Their accessible
  // button sits above the path, while the actual lights are behind our guests.
  const lamp = (target) => target?.dataset?.clearingOpen != null
  const surface = (target) => ground(target) || (plant && target === plant) || lamp(target)
  // These short-lived notices intentionally let gestures through to the
  // camera. Do not start a scene reaction underneath their visible artwork.
  // Only test actual tap candidates, never during animation or hover.
  function covered(x, y) {
    const overlays = game.querySelectorAll(
      ':scope > :is(.toast:not(.sr-only), .stage-banner, .duck-tip), :scope > .view:not([data-camera]) > .growth-mark[data-side]',
    )
    for (const overlay of overlays) {
      const box = overlay.getBoundingClientRect()
      if (x >= box.left && x < box.right && y >= box.top && y < box.bottom) return true
    }
    return false
  }
  function exposed(target, x, y) {
    if (!surface(target) || covered(x, y)) return false
    return target !== plant || plant.coversScene?.(x, y) === false
  }
  function project(event) {
    const { left = 0, top = 0, x = 0, y = 0, scale = 1 } = game.fieldCamera ?? {}
    return {
      x: (event.clientX - left - x) / scale,
      y: (event.clientY - top - y) / scale,
      scale,
    }
  }
  function visiblePoint(point) {
    const { left = 0, top = 0, x = 0, y = 0, scale = 1 } = game.fieldCamera ?? {}
    const u = left + x + point.x * scale
    const v = top + y + point.y * scale
    return exposed(document.elementFromPoint(u, v), u, v)
  }
  function lookup(point, touch, background, checkMargin = false) {
    const padding = (touch ? 10 : 3) / point.scale
    const found = targetAt(acts, point, padding, background)
    if (!found || !clearOfBushes(point, found.stage)) return
    // A touch margin just outside the toolbar or screen edge must not
    // activate a guest hidden behind it. Check the nearest painted point.
    if (checkMargin && found.gap > 0) {
      const contact = {}
      proximity(found.body, point, padding, contact)
      const { stage } = found
      if (
        contact.x < 0 ||
        contact.x > stage.w ||
        contact.y < 0 ||
        contact.y > stage.mapHeight ||
        !clearOfBushes(contact, stage) ||
        !visiblePoint(contact)
      )
        return
    }
    return found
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
    const overLamp = lamp(e.target)
    const found = lookup(point, e.pointerType !== 'mouse', !overLamp, true)
    // Only a direct hit on the visible character takes precedence over a lamp.
    if (!found || (overLamp && found.gap !== 0) || !exposed(e.target, e.clientX, e.clientY)) return
    press = { ...found, start: e, side: point.x < found.body.center ? -1 : 1 }
  }
  const moved = (e) => Math.hypot(e.clientX - press.start.clientX, e.clientY - press.start.clientY) >= 7
  function move(e) {
    if (
      press &&
      (e.pointerId !== press.start.pointerId || moved(e) || e.getCoalescedEvents?.().some(moved))
    )
      press = undefined
    if (e.pointerType !== 'mouse' || e.buttons || !acts.size) return
    if (ground(e.target) && !blocked()) {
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
    if (!ok || e.defaultPrevented || blocked() || stage.signal.aborted || !act.visible()) return
    const target = document.elementFromPoint(e.clientX, e.clientY)
    if ((target === plant && start.target !== plant) || !exposed(target, e.clientX, e.clientY)) return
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
      (e.pointerId > 0 && e.pointerId !== guard.pointerId) ||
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
    const { scale = 1 } = game.fieldCamera ?? {}
    const candidates = []
    let wind
    for (const [stage, act] of acts) {
      if (stage.actor === 'wind') {
        // The visible part of the snow can be far from its map centre.
        const box = view.getBoundingClientRect()
        for (const fraction of [0.25, 0.75, 0.1, 0.9]) {
          const clientX = box.left + box.width * fraction
          const clientY = box.top + box.height * 0.6
          const target = document.elementFromPoint(clientX, clientY)
          if (lamp(target) || !exposed(target, clientX, clientY)) continue
          wind = lookup(project({ clientX, clientY }), false, true)
          if (wind?.body.key === 'wind') break
        }
        continue
      }
      for (const body of [act.model, ...act.pieces.values()]) {
        if (!body.actor || body.serial !== act.frame()) continue
        const point = { x: body.center, y: body.middle, scale }
        if (!visiblePoint(point)) continue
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
  const wide = window.matchMedia?.('(aspect-ratio > 2/3)')
  if (wide?.matches) prepareBanks()
  else if (!banks) wide?.addEventListener('change', prepareBanks, { once: true, signal })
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
