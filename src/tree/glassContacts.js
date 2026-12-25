import { motionAllowed } from '../motion.js'
import { glassMount } from './hitPose.js'
import { contactRadius } from './glassProfile.js'
import { approach, sweepGlass } from './glassImpact.js'
import { glassBody } from './tinselShapes.js'
import { nudge, currentAngle, pendulumAngle } from './sway.js'

function pendant(node) {
  const mount = glassMount(node)
  if (mount) return { node, mount, shape: node.dataset.shape, id: node.dataset.ornament }
}

function strike(root, a, b, hit, kind) {
  const { size, x } = b.mount
  root.dispatchEvent(
    new CustomEvent('fir-clink', {
      detail: {
        a: a.id,
        b: b.id,
        kind,
        strength: hit.strength,
        x: Math.max(0, Math.min(1, 0.5 + x / 80)),
        size,
        shape: b.shape,
      },
    }),
  )
}

// One short-lived sweep per gesture. Remember separate/contact state for
// each rim, so passing through the same toy over many frames is one hit.
export function carryGlass(root, node, toys, started) {
  const a = pendant(node)
  if (!a || !motionAllowed()) return
  const size = a.mount.size
  const radius = contactRadius(a.shape, size)
  const neighbours = []
  let from = glassBody(a.mount, a.shape)
  let time = started
  for (const other of toys) {
    if (other === node) continue
    const b = pendant(other)
    if (!b) continue
    b.reach = radius + contactRadius(b.shape, b.mount.size)
    b.last = -Infinity
    b.touching = false
    neighbours.push(b)
  }
  return (point, now) => {
    const to = glassBody(
      { x: (point.x - 0.5) * 80, y: (1 - point.y) * 100 + size / 2, z: 0, size },
      a.shape,
    )
    if (!motionAllowed() || Math.hypot(to.x - from.x, to.y - from.y) < 0.002 * size) return
    const hits = []
    for (const b of neighbours) {
      if (!b.node.isConnected) continue
      const { x, y } = b.mount
      const pad = 1.25 * b.reach
      if (
        x < Math.min(from.x, to.x) - pad ||
        x > Math.max(from.x, to.x) + pad ||
        y < Math.min(from.y, to.y) - pad ||
        y > Math.max(from.y, to.y) + pad
      ) {
        b.touching = false
        continue
      }
      const center = glassBody(b.mount, b.shape, currentAngle(b.node))
      const inside = Math.hypot(center.x - to.x, center.y - to.y) < b.reach * 1.08
      const hit = !b.touching && now - b.last > 175 && sweepGlass(from, to, center, b.reach, now - time)
      b.touching = inside && (b.touching || !!hit)
      if (!hit) continue
      b.last = now
      hits.push({ b, hit })
    }
    // A diagonal swipe through a dense row should sound like the most
    // audible strike. The mixer separately caps the number of voices.
    hits.sort((p, q) => q.hit.strength - p.hit.strength)
    for (const { b, hit } of hits) {
      nudge(b.node, -hit.side * (0.46 + 0.89 * hit.strength), { kind: 'swing', from: a.id, chain: 1 })
      strike(root, a, b, hit, 'drag')
    }
    from = to
    time = now
  }
}

// A swing reuses the compositor's clock for the print and both 3D views.
// Only check neighbours within the maximum possible arc. No timers run for
// still ornaments or for administrative movement (a refit or a tree switch).
export function watchGlassContacts(root) {
  const pending = new Map()
  const active = new Map()
  const recent = new Map()
  let frame
  function wake({ target, detail }) {
    const cause = detail.cause
    if (!cause || cause.chain >= 2 || cause.signal?.aborted || target === root) return
    pending.set(target, detail)
    frame ||= requestAnimationFrame(advance)
  }
  function stop() {
    if (frame) cancelAnimationFrame(frame)
    frame = null
    pending.clear()
    active.clear()
    recent.clear()
  }
  function prepare() {
    const nodes = root.querySelectorAll('.hanging[data-ornament]:not(.preview)')
    const all = []
    for (const node of nodes) {
      const a = pendant(node)
      if (a) all.push(a)
    }
    for (const a of all) {
      const driver = pending.get(a.node)
      if (!driver || driver.cause.signal?.aborted) continue
      active.delete(a.node)
      const neighbours = []
      for (const b of all) {
        if (b === a || b.id === driver.cause.from) continue
        const reach = 0.595 * (a.mount.size + b.mount.size)
        if (Math.abs(a.mount.x - b.mount.x) > reach || Math.abs(a.mount.y - b.mount.y) > reach) continue
        if (Math.abs(a.mount.z - b.mount.z) > reach) continue
        const other = pending.get(b.node)
        neighbours.push({ ...b, angle: other?.angles[0] ?? currentAngle(b.node) })
      }
      if (neighbours.length)
        active.set(a.node, { ...a, driver, angle: driver.angles[0], elapsed: 0, neighbours })
    }
    pending.clear()
  }
  function advance() {
    frame = null
    if (!motionAllowed() || !root.isConnected || root.closest('[inert],[data-modal]')) return stop()
    if (pending.size) prepare()
    const now = performance.now()
    const struck = new Set()
    for (const [node, a] of active) {
      const { motion, cause } = a.driver
      const angle = pendulumAngle(a.driver)
      const elapsed = motion.currentTime ?? 0
      if (
        angle == null ||
        cause.signal?.aborted ||
        elapsed > 580 ||
        !node.isConnected ||
        motion.playState === 'paused' ||
        node.dataset.ornament !== a.id
      ) {
        active.delete(node)
        continue
      }
      const dt = elapsed - a.elapsed
      if (dt < 4 || struck.has(node)) continue
      const mount = glassMount(node)
      // A new layout invalidates the impulse, even at the same tree id.
      if (!sameHook(a.mount, mount)) {
        active.delete(node)
        continue
      }
      a.mount = mount
      let best
      for (const b of a.neighbours) {
        if (!b.node.isConnected || b.node.dataset.ornament !== b.id || struck.has(b.node)) continue
        const m = glassMount(b.node)
        if (!sameHook(b.mount, m)) continue
        b.mount = m
        const other = currentAngle(b.node)
        const hit = approach(a, b, angle, other, dt)
        b.angle = other
        if (!hit || (best && hit.strength <= best.hit.strength)) continue
        const key = a.id < b.id ? a.id + '/' + b.id : b.id + '/' + a.id
        if (now - (recent.get(key) ?? -Infinity) > 320) best = { b, hit, key }
      }
      a.angle = angle
      a.elapsed = elapsed
      if (!best) continue
      const { b, hit, key } = best
      recent.set(key, now)
      struck.add(node)
      struck.add(b.node)
      active.delete(node)
      active.delete(b.node)
      // Positive angular speed moves the glass left. The two impulses
      // oppose each other. Only the receiver can pass the motion onward.
      nudge(node, hit.side * hit.recoil, { kind: cause.kind, signal: cause.signal, chain: 2 })
      nudge(b.node, -hit.side * hit.kick, { ...cause, from: a.id, chain: (cause.chain ?? 0) + 1 })
      strike(root, a, b, hit, cause.kind)
    }
    if (active.size || pending.size) frame ||= requestAnimationFrame(advance)
    else recent.clear()
  }
  function sameHook(first, second) {
    return second && first.x === second.x && first.y === second.y && first.size === second.size
  }
  root.addEventListener('fir-swing', wake)
  document.addEventListener('visibilitychange', stop)
  return () => {
    stop()
    root.removeEventListener('fir-swing', wake)
    document.removeEventListener('visibilitychange', stop)
  }
}
