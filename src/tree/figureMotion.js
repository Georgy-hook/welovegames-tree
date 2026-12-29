import { isGnome } from '../../shared/figurines.mjs'
import { motionAllowed } from '../motion.js'
import { windAt } from '../parade/wind.js'

// Divide the free snow between neighbours. Never let a short second row's
// enlarged touch area cover the visible button in front of it (or vice versa).
export function figureRoom(seat, seats, area) {
  const { x, y, width, height } = seat
  let left = x - width / 2
  let right = area.width - x - width / 2
  let top = y - height
  let bottom = area.height - y
  for (const other of seats) {
    if (seat === other) continue
    const across = Math.abs(other.x - x) - (width + other.width) / 2
    const above = y - height - other.y
    const below = other.y - other.height - y
    const vertical = Math.max(above, below)
    if (across > vertical) {
      if (other.x < x) left = Math.min(left, across / 2)
      else right = Math.min(right, across / 2)
    } else if (above > below) top = Math.min(top, above / 2)
    else bottom = Math.min(bottom, below / 2)
  }
  const padX = Math.max(0, (30 - width) / 2)
  const padY = Math.max(0, (42 - height) / 2)
  const inset = (space, pad) => -Math.max(0, Math.min(space, pad)) + 'px'
  // Rotating about the foot sweeps at most height * angle sideways and
  // width/2 * angle vertically. Both pieces can recoil at the same time.
  const limit = Math.max(0, Math.min(0.145, (2 * top) / width, (2 * bottom) / width))
  return {
    inset: [inset(top, padY), inset(right, padX), inset(bottom, padY), inset(left, padX)].join(' '),
    left: Math.max(0, Math.min(limit, left / height)),
    right: Math.max(0, Math.min(limit, right / height)),
  }
}

export function figureImpulse(seat, impact) {
  const { x, y, strength = 1, radius, direction } = impact ?? {}
  if (![x, y, strength, radius].every(Number.isFinite) || radius <= 0 || strength <= 0) return 0
  const dx = seat.x - x
  const falloff = Math.max(0, 1 - Math.hypot(dx, seat.y - y) / radius)
  if (!falloff) return 0
  const side = direction === -1 || direction === 1 ? direction : Math.sign(dx) || 1
  return side * Math.min(1, strength) * falloff * falloff * (3 - 2 * falloff)
}

// The wide frog base resists tipping. Slim gnomes and the lamb respond faster.
const inertia = new Map([
  ['frog', 1.4],
  ['welovegames', 1.24],
  ['juice', 1.18],
  ['dmitry_bale', 1.1],
  ['bigrussianmum', 1.04],
  ['tabula', 0.94],
  ['lamb', 0.86],
])

export function figureSpring(id) {
  const weight = isGnome(id) ? 0.68 : (inertia.get(id) ?? 1)
  return { angle: 0, speed: 0, weight }
}

export function rockFigure(body, room, seconds, wind, impulse = 0) {
  const frequency = 15 / Math.sqrt(body.weight)
  const target = wind * Math.min(0.058 / body.weight, 0.94 * (wind > 0 ? room.right : room.left))
  const kick = Math.min(3.2 / body.weight, 1.65 * frequency * (impulse > 0 ? room.right : room.left))
  body.speed = Math.max(-5, Math.min(5, body.speed + kick * impulse))
  // Substep a delayed frame. Cushion the stop against a neighbouring piece.
  const elapsed = Math.min(seconds, 0.1)
  const count = Math.max(1, Math.ceil(elapsed * 120))
  const dt = elapsed / count
  for (let i = 0; i < count; i++) {
    body.speed += (frequency * frequency * (target - body.angle) - 0.74 * frequency * body.speed) * dt
    body.angle += body.speed * dt
    if (body.angle < -room.left || body.angle > room.right) {
      body.angle = Math.max(-room.left, Math.min(room.right, body.angle))
      body.speed = 0
    }
  }
  if (!wind && Math.abs(body.angle) < 0.0004 && Math.abs(body.speed) < 0.006) {
    body.angle = body.speed = 0
    return false
  }
  return true
}

export function watchFigureMotion(node, parts) {
  const game = node.parentElement
  const bodies = new Map()
  let nextSide = 1
  let raf,
    previous,
    windEnd = 0

  function reset({ button, shadow, lustre }) {
    for (const piece of [button, shadow, lustre]) {
      piece?.style.removeProperty('--figure-lean')
      piece?.style.removeProperty('--figure-nod')
    }
  }
  function stop() {
    if (raf !== undefined) cancelAnimationFrame(raf)
    raf = previous = undefined
    windEnd = 0
    for (const id of bodies.keys()) reset(parts.get(id))
    bodies.clear()
  }
  function wake() {
    if (raf === undefined && bodies.size) {
      previous = performance.now()
      raf = requestAnimationFrame(tick)
    }
  }
  function tick(now) {
    if (!motionAllowed() || node.inert || node.querySelector('[data-editing]')) return stop()
    const elapsed = Math.max(0, now - previous) / 1000
    previous = now
    const blowing = now < windEnd
    const wind = blowing ? windAt(now) : 0
    for (const [id, body] of bodies) {
      const part = parts.get(id)
      const { button, room, shadow, lustre } = part
      const moving = rockFigure(body, room, elapsed, wind)
      if (!moving && !blowing) {
        reset(part)
        bodies.delete(id)
      } else {
        const lean = body.angle.toFixed(5) + 'rad'
        if (body.lean !== lean) {
          button.style.setProperty('--figure-lean', lean)
          shadow?.style.setProperty('--figure-lean', lean)
          lustre?.style.setProperty('--figure-lean', lean)
          // In tight rows the same impulse can rock into depth without
          // sweeping across a neighbour. Orthographic pitch only shortens.
          if (body.pitch) {
            const nod = 'rotateX(' + Math.min(0.22, Math.abs(body.angle) * body.pitch) + 'rad)'
            button.style.setProperty('--figure-nod', nod)
            shadow?.style.setProperty('--figure-nod', nod)
            lustre?.style.setProperty('--figure-nod', nod)
          }
        }
        body.lean = lean
      }
    }
    raf = bodies.size ? requestAnimationFrame(tick) : undefined
  }
  function knock({ detail }) {
    const part = parts.get(detail?.id)
    if (!part?.room || !motionAllowed() || node.inert || node.querySelector('[data-editing]')) return
    const { left, right } = part.room
    // Push away from the contact. Alternate centred taps, favouring the
    // open side if the other one is hemmed in by a gift or another piece.
    let side = Math.abs(detail.offset) > 0.1 ? -Math.sign(detail.offset) : nextSide
    if (left < 0.4 * right) side = 1
    if (right < 0.4 * left) side = -1
    nextSide = -side
    const body = figureSpring(detail.id)
    const space = side > 0 ? right : left
    body.pitch = Math.max(0, 0.23 / Math.max(0.01, space) - 2)
    rockFigure(body, part.room, 0, 0, side * 0.91)
    bodies.set(detail.id, body)
    wake()
  }
  function react({ type, detail }) {
    const gust = type === 'weloveyolki:wind'
    if (gust && !detail?.active) {
      windEnd = 0
      return
    }
    if (
      !motionAllowed() ||
      node.inert ||
      !node.figureSeats?.length ||
      node.querySelector('[data-editing],button:active')
    )
      return
    if (gust) {
      const end = detail.startedAt + detail.duration
      if (!Number.isFinite(end) || end <= performance.now() || detail.signal?.aborted) return
      windEnd = end
    }
    for (const seat of node.figureSeats) {
      const part = parts.get(seat.id)
      if (!part?.room) continue
      const impulse = gust ? 0 : figureImpulse(seat, detail)
      if (!gust && !impulse) continue
      const body = bodies.get(seat.id) ?? figureSpring(seat.id)
      if (impulse) rockFigure(body, part.room, 0, 0, impulse)
      bodies.set(seat.id, body)
    }
    wake()
  }
  const controller = new AbortController()
  const listen = { signal: controller.signal }
  window.addEventListener('weloveyolki:wind', react, listen)
  game.addEventListener('figure-impact', react, listen)
  node.addEventListener('figure-knock', knock, listen)
  // A run of taps across the row can ring out independently. Freeze the
  // piece under the pointer immediately, and the whole row on edit/pinch.
  node.addEventListener(
    'pointerdown',
    (event) => {
      const id = event.target.closest?.('[data-figure]')?.dataset.figure
      if (!id || !event.isPrimary) return stop()
      if (bodies.delete(id)) reset(parts.get(id))
      if (!bodies.size) stop()
    },
    listen,
  )
  document.addEventListener('visibilitychange', stop, listen)
  window.addEventListener('pagehide', stop, listen)
  return () => {
    controller.abort()
    stop()
  }
}
