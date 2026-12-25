// The fitted helix is the rest shape. Simulate only displacements from it:
// gravity is already balanced by the sag of each span and by its branches.
// Coordinates match the 80 x 100 orthographic projection and are never saved.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const stride = 3

// A short pull draws a soft bend. As the cord stretches up a whole tier,
// straighten its sides progressively so it doesn't fold back at the hook.
// The same profile is used for the free ends of a saved placement.
export function pullWeight(t, distance) {
  const bend = 0.5 + 0.5 * Math.cos(Math.PI * t)
  return bend + (1 - Math.abs(t) - bend) * clamp((distance - 32) / 16, 0, 1)
}

export function createStrand() {
  let rest = [],
    points = [],
    offsets,
    goals,
    velocity,
    pinned,
    grip,
    returning,
    previous
  let moving = false

  function fit(path, pins = [], animate = true, refit = false) {
    const replace = rest.length !== path.length
    if (replace) {
      points = path.map((p) => ({ ...p }))
      offsets = new Float32Array(stride * path.length)
      goals = new Float32Array(offsets.length)
      velocity = new Float32Array(offsets.length)
      pinned = new Uint8Array(path.length)
      returning = new Uint8Array(path.length)
      previous = undefined
      grip = undefined
    }
    // A grab belongs to the old placement. The editor reapplies an active
    // grab against the new path, but only a real release sends a ripple.
    const dragged = grip != null
    if (dragged && !refit && animate) pull(null)
    if (dragged) {
      grip = undefined
      goals.fill(0)
    }
    returning.fill(0)
    pinned.fill(0)
    pinned[0] = pinned[path.length - 1] = 1
    for (const { slot } of pins) pinned[slot] = 1
    for (let i = 0; i < path.length; i++) {
      const p = path[i],
        q = points[i],
        j = stride * i
      q.front = p.front
      if (pinned[i] || !animate || (refit && dragged)) {
        offsets.fill(0, j, j + 3)
        velocity.fill(0, j, j + 3)
      } else if (replace) {
        // Lay the strand over the branch tips. The middle of a loose span
        // arrives last, then drops a little below equilibrium on its way back.
        const arc = Math.max(0, Math.sin((Math.PI * i) / (path.length - 1)))
        offsets[j + 1] = (1.45 + 0.7 * Math.sin(i * 0.15)) * arc
        offsets[j + 2] = 0.65 * arc
      } else if (refit) {
        // Carry the current spring displacement in the branch's local frame.
        // A narrower crown must never produce a sideways pull. An identical
        // depth readback leaves the current gust uninterrupted.
        const old = rest[i]
        const shift = Math.max(Math.abs(p.x - old.x), Math.abs(p.y - old.y), Math.abs(p.z - old.z))
        if (old.front !== p.front) {
          offsets.fill(0, j, j + 3)
          velocity.fill(0, j, j + 3)
        } else if (shift > 0.001) {
          // A fast turn of the helix, or a released grab, may have left
          // more energy than a newly supporting shoot could absorb.
          const keep = clamp(1.2 - shift * 0.14, 0.22, 1)
          offsets[j] = clamp(offsets[j] * keep, -0.8, 0.8)
          offsets[j + 1] = clamp(offsets[j + 1] * keep, -1, 1)
          offsets[j + 2] = clamp(offsets[j + 2] * keep, -0.25, 0.25)
          for (let k = j; k < j + 3; k++) velocity[k] = clamp(velocity[k] * keep, -12, 12)
        }
      } else {
        // A hand pulling a hook gives the neighbouring span inertia in
        // world coordinates until the slack catches up with the pointer.
        offsets[j] = clamp(q.x - p.x, -14, 14)
        offsets[j + 1] = clamp(q.y - p.y, -14, 14)
        offsets[j + 2] = clamp(q.z - p.z, -3, 6)
      }
    }
    rest = path
    moving = true
  }

  function pull(point) {
    const slot = point?.slot
    const next =
      Number.isInteger(slot) &&
      slot > 0 &&
      slot < rest.length - 1 &&
      Number.isFinite(point.x) &&
      Number.isFinite(point.y)
        ? slot
        : undefined
    if (next == null && grip == null) return
    const old = grip
    if (pinned[old] && old !== next) {
      // On a miss, returning just the grabbed pin instantly would leave
      // two long spikes in the still moving span. Let it travel back with
      // its neighbours. A successful placement seats it immediately in fit.
      if (next == null && Math.hypot(offsets[old * 3], offsets[old * 3 + 1]) > 32.001) {
        returning[old] = 1
      } else {
        offsets.fill(0, old * 3, old * 3 + 3)
        velocity.fill(0, old * 3, old * 3 + 3)
      }
    }
    if (next != null) returning[next] = 0
    grip = next
    goals.fill(0)
    moving = true
    if (next == null) {
      // The released knot can be pinned instantly. Carry the reaction as a
      // travelling ripple on the two free lengths rather than moving its hook.
      for (let i = Math.max(1, old - 8); i <= Math.min(old + 8, rest.length - 2); i++) {
        if (pinned[i]) continue
        if (pinned.subarray(Math.min(i, old) + 1, Math.max(i, old)).includes(1)) continue
        const wave = Math.sin((Math.abs(i - old) * Math.PI) / 8)
        velocity[i * 3 + 1] -= 9 * wave
        velocity[i * 3 + 2] += 5 * wave
      }
      return
    }
    const p = rest[next]
    const dx = (clamp(point.x, 3, 97) - 50) * 0.8 - p.x
    const dy = 100 - clamp(point.y, 15, 88) - p.y
    const length = Math.hypot(dx, dy)
    const stretch = point.distant ? 1 : Math.min(1, 32 / Math.max(length, 0.001))
    const distance = length * stretch
    const taut = clamp((distance - 32) / 16, 0, 1)
    const lift = Math.min(3.1, length * 0.21)
    let left = next - 1,
      right = next + 1
    while (!pinned[left] && next - left < 15) left--
    while (!pinned[right] && right - next < 15) right++
    for (let i = left + 1; i < right; i++) {
      const j = stride * i
      const t = (i - next) / (i < next ? next - left : right - next)
      const w = pullWeight(t, distance)
      goals[j] = dx * stretch * w
      goals[j + 1] = dy * stretch * w - Math.min(1.3, length * 0.06) * 4 * w * (1 - w)
      goals[j + 2] = lift * w
      // Keep the grab under the pointer even if a device coalesced a long
      // move into one event. Leave the far span free to trail behind it.
      const follow = w * w + (1 - w * w) * taut
      for (let k = j; k < j + 3; k++) {
        offsets[k] += (goals[k] - offsets[k]) * follow
        if (i === next) velocity[k] = 0
        else velocity[k] *= 1 - taut
      }
    }
  }

  // A glass crossing the thread pushes only the free part of this span.
  // Never transmit an impulse through a fastened knot, or disturb a grip.
  function brush({ i, dx, dy, force }) {
    if (!rest[i]?.front || !force) return
    for (const dir of [-1, 1]) {
      for (let distance = dir < 0 ? 0 : 1; distance <= 6; distance++) {
        const n = i + dir * distance
        if (!rest[n]?.front || n === grip || pinned[n]) break
        const speed = (0.65 + force * 0.35) * 21 * (1 - distance / 7) ** 2
        velocity[n * 3] -= dx * speed
        velocity[n * 3 + 1] -= dy * speed
        velocity[n * 3 + 2] += speed * 0.32
        moving = true
      }
    }
  }

  function impulse({ x, y, kind, power }) {
    if (!rest.length || !(power > 0) || !Number.isFinite(x + y)) return
    const gust = kind === 'breeze' || kind === 'gust'
    const range = gust ? 44 : 22
    for (let i = 1; i < rest.length - 1; i++) {
      if (pinned[i] || i === grip || !rest[i].front) continue
      const dx = rest[i].x - (x - 0.5) * 80,
        dy = rest[i].y - (1 - y) * 100
      const falloff = 1 - (dx * dx + dy * dy) / (range * range)
      if (falloff <= 0) continue
      const force = Math.min(1, power) * falloff * falloff
      velocity[3 * i] += force * (gust ? (x < 0.5 ? 23 : -23) : dx * 0.6)
      velocity[3 * i + 1] += force * (gust ? 10 : kind === 'snow' ? -18 : 13)
      velocity[3 * i + 2] += force * 6
      moving = true
    }
    return moving
  }

  function step(now, animate = true) {
    if (!moving) return false
    const elapsed = previous == null ? 0 : Math.max(0, (now - previous) / 1000)
    previous = now
    // Fixed maximum substep keeps the spring stable on a 20 fps phone.
    // Read all positions before integration so both sides propagate equally.
    const ticks = Math.ceil(Math.min(elapsed, 0.13) * 120)
    const dt = ticks ? Math.min(elapsed, 0.13) / ticks : 0
    if (animate && elapsed < 0.4) {
      for (let n = 0; n < ticks; n++) {
        for (let i = 1; i < rest.length - 1; i++) {
          const j = stride * i
          if (i === grip || (pinned[i] && !returning[i])) continue
          for (let k = j; k < j + 3; k++) {
            const error = goals[k] - offsets[k]
            const tension = offsets[k - 3] - goals[k - 3] + offsets[k + 3] - goals[k + 3] + 2 * error
            velocity[k] = clamp(
              velocity[k] + dt * (225 * error + 480 * tension - 14 * velocity[k]),
              -95,
              95,
            )
          }
        }
        for (let k = 3; k < offsets.length - 3; k++) offsets[k] += velocity[k] * dt
      }
    }
    let energy = 0
    if (animate && elapsed < 0.4) {
      for (let k = 0; k < offsets.length; k++) {
        energy = Math.max(energy, Math.abs(goals[k] - offsets[k]), Math.abs(velocity[k]) * 0.06)
      }
    }
    if (energy < 0.009) {
      offsets.set(goals)
      velocity.fill(0)
      returning.fill(0)
      previous = undefined
      moving = false
    }
    for (let i = 0; i < points.length; i++) {
      const j = stride * i,
        p = points[i],
        base = rest[i]
      if (pinned[i] && grip !== i && !returning[i]) {
        p.x = base.x
        p.y = base.y
        p.z = base.z
        continue
      }
      p.x = clamp(base.x + offsets[j], Math.min(-37.7, base.x), Math.max(37.7, base.x))
      p.y = clamp(base.y + offsets[j + 1], Math.min(10.4, base.y), Math.max(86.5, base.y))
      // The depth readback on the front half is a contact surface. Stop
      // an inward rebound at that surface; the back half remains occluded.
      p.z = base.z + (base.front ? Math.max(0, offsets[j + 2]) : Math.min(0, offsets[j + 2]))
    }
    return moving
  }

  return {
    fit,
    pull,
    brush,
    impulse,
    step,
    get points() {
      return points
    },
    get active() {
      return moving
    },
  }
}
