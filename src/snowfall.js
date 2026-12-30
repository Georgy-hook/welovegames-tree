import { motionAllowed } from './motion.js'
import { windAt } from './parade/wind.js'

const turn = Math.PI * 2
// R2 sequence with jitter keeps each depth spread across the screen, even
// when a phone only has two or three of the largest crystals in view.
const laneStep = 0.754877666
const heightStep = 0.569840291
const depthOf = (index) => [1, 0, 2, 0, 1][index % 5]
const smooth = (fraction) => {
  const t = Math.max(0, Math.min(1, fraction))
  return t * t * (3 - 2 * t)
}
const fixed = (value) => value.toFixed(2)

export function snowCount(intensity, width, height, blizzard = false) {
  if (!(intensity > 0) || !width || !height) return 0
  const limit = Math.min(40, Math.max(12, Math.sqrt(width * height) / 30))
  return Math.round(limit * (0.16 + 0.84 * Math.min(intensity, 1)) * (blizzard ? 1.25 : 1))
}

// Plan once per flight, not once per frame. Nearby crystals share a gust,
// then separate as the eddy passes. Each has its own mass and tumble axis.
export function snowFlight(index, now, progress, random = Math.random, skipPast = false) {
  const depth = depthOf(index)
  const lane = (0.37 + index * laneStep + now * 0.009 + 0.18 * random()) % 1
  const size = 7 + depth * 5 + depth * depth + random() * (3 + depth)
  const ground = 57 + 10 * depth + random() * 9 + 4 * Math.abs(2 * lane - 1)
  const seconds = 19 - 4.9 * depth + random() * 4
  const start = now - progress * seconds
  const phase = turn * random()
  const speed = 1.24 + random() * 1.08
  const spin = (random() < 0.5 ? -1 : 1) * (15 + random() * 24)
  const frames = []
  const steps = Math.ceil(seconds * 2.7)
  const land = steps - 3
  // A new flake can start halfway down the screen. Keep the two keys
  // bracketing its first frame, then every remaining sample through melt.
  const first = skipPast ? Math.min(steps - 1, Math.floor(progress * steps)) : 0
  for (let i = first; i <= steps; i++) {
    // At ground contact stop drift, catch the light once and tilt flat.
    const s = (seconds * Math.min(i, land)) / steps
    const t = start + s
    const p = Math.min(1, i / land)
    const melt = smooth((i - land) / 3)
    const gust = Math.sin(t * 0.58 - lane * 1.8) + 0.36 * Math.sin(t * 1.07 + 0.7)
    const gather = smooth(Math.sin(t * 0.62)) * Math.sin(lane * turn * 3 + t * 0.17)
    const rocking = Math.sin(phase + speed * s)
    const dx = (2.35 + depth) * gust + 2.4 * gather + (0.6 + 0.62 * depth) * rocking
    // Ease vertical speed to zero during the last 12% of the descent.
    const fall = p < 0.88 ? p / 0.94 : 1 - (1 - p) ** 2 / (0.24 * 0.94)
    const dy = (ground + 5) * fall - 5 + (0.54 * rocking - 0.6 * gust) * Math.sin(Math.PI * fall)
    const roll = spin * s + 11 * rocking + phase * 57.3
    const tilt = 9 + 38 * Math.sin(phase + speed * s * 0.73) + 7 * gust
    const pitch = tilt * (1 - melt) + (tilt < 0 ? -81 : 81) * melt
    const light = (0.38 + 0.16 * depth) * (0.92 + 0.08 * Math.cos(tilt * 0.055))
    frames.push({
      transform:
        `translate3d(${fixed(dx)}vmin,${fixed(dy)}dvh,0) translate(-50%,-50%) ` +
        `rotateX(${fixed(pitch)}deg) rotateZ(${fixed(roll)}deg) scale(${fixed(1 - 0.81 * melt)})`,
      opacity: smooth(p * 8) * (light + 0.16 * Math.sin(Math.PI * melt)) * (1 - melt * melt),
    })
  }
  const duration = seconds * 1000
  return {
    frames,
    start,
    duration,
    delay: (first / steps) * duration,
    size,
    lane,
    landAt: (duration * land) / steps,
  }
}

// The integral of two overlapping fronts. Its slope stays positive, so
// a lull slows the crystals down without making them retrace their path.
const sweep = (t) => t + 0.25 * Math.sin(1.32 * t) + 0.09 * Math.sin(2.4 * t + 0.6)

// In a crosswind many flakes enter through the upwind edge instead of the
// top. Trim offscreen flight time, especially on narrow portrait screens.
export function blizzardFlight(
  index,
  now,
  progress,
  aspect,
  random = Math.random,
  skipPast = false,
  near = false,
) {
  const depth = depthOf(index)
  // A small number of nearby crystals blow past the camera. They cross
  // the lower lane even when the map is magnified or shifted to one side.
  const size = (near ? 13 : 5) + depth * 3.5 + random() * (2 + depth)
  const ground = (near ? 84 : 57) + 10 * depth + random() * 9
  const travel = Math.min(158, ((ground + 4) * (0.82 + 0.19 * depth)) / aspect)
  const track = (0.37 + index * laneStep + now * 0.037 + 0.13 * random()) % 1
  const margin = Math.min(13, travel * 0.24)
  const release = -2 - travel + margin + (104 + travel - 2 * margin) * track
  const enter = Math.max(0, (-2 - release) / travel)
  const exit = Math.min(1, (102 - release) / travel)
  const lane = (release + travel * (enter + exit) * 0.5) / 100
  const span = travel * (exit - enter)
  const flight = Math.max(
    near ? 1.2 : 1.65,
    (8.5 - depth * 1.95 + random() * 1.5) * (exit - enter) * (near ? 0.58 : 1),
  )
  const land = Math.ceil(flight * 3.8)
  const steps = exit === 1 ? land + 2 : land
  const duration = (flight * steps * 1000) / land
  const start = now - (progress * duration) / 1000
  const front = start - lane * 0.45
  const initial = sweep(front)
  const distance = sweep(front + flight) - initial
  const phase = turn * random()
  const spin = (random() - 0.5) * 158
  const frames = []
  const first = skipPast ? Math.min(steps - 1, Math.floor(progress * steps)) : 0
  for (let i = first; i <= steps; i++) {
    const p = Math.min(1, i / land)
    const s = flight * p
    const melt = Math.max(0, (i - land) / 2)
    const drift = (sweep(front + s) - initial) / distance
    const flutter = Math.sin(phase + 3.1 * s)
    const dx = span * (drift - 0.5)
    const fall = enter + (exit - enter) * p
    const dy = (ground + 4) * fall - 4 + (0.5 + depth * 0.45) * flutter * Math.sin(Math.PI * p)
    const pitch = (28 + 26 * flutter) * (1 - melt) + 81 * melt
    const roll = spin * s + 18 * flutter + phase * 57.3
    const light = ((near ? 0.77 : 0.61) + depth * 0.11) * (0.92 + 0.08 * Math.cos(phase + 3.2 * s))
    frames.push({
      transform:
        `translate3d(${fixed(dx)}vw,${fixed(dy)}dvh,0) translate(-50%,-50%) ` +
        `rotateX(${fixed(pitch)}deg) rotateZ(${fixed(roll)}deg) scale(${fixed(1 - 0.78 * melt)})`,
      opacity: light * smooth(s / 0.32) * (exit === 1 ? 1 - melt * melt : smooth((flight - s) / 0.3)),
    })
  }
  return {
    frames,
    start,
    duration,
    delay: (first / steps) * duration,
    size,
    lane,
    landAt: flight * 1000,
  }
}

// Integrate the shared wind as a velocity. Each flake settles in a new
// lane, rather than flying backwards when the branches spring upright.
// The crosswind is a helix in the vertical/depth plane, seen through the
// layer's perspective. Only the compositor has work to do between samples.
export function snowDrift(flake, storm, now) {
  const { index, left, landAt, animation } = flake
  const flight = landAt - animation.currentTime
  const duration = Math.min(flight, storm.startedAt + storm.duration - now)
  if (duration < 180) return
  const depth = depthOf(index)
  const lane = left / 100
  const delay = 270 * (storm.direction > 0 ? lane : 1 - lane)
  const phase = turn * (lane + index * heightStep)
  const speed = 5 + 2.6 * depth
  const radius = 1.8 + 1.45 * depth
  const steps = Math.ceil(duration / 165)
  const dt = duration / steps
  const drift = []
  const translate = []
  let dx = 0
  let before = 0
  for (let i = 0; i <= steps; i++) {
    const t = dt * i
    // The gust never lifts a crystal after its contact with the snow.
    const force = windAt(now + t - delay) * smooth(t / 340) * smooth((duration - t) / 800)
    const angle = phase + 0.0026 * t
    const height = radius * Math.abs(force)
    const dy = height * (Math.cos(angle) - 0.8)
    const dz = height * 3.8 * Math.sin(angle)
    dx += 0.0005 * dt * speed * (before + force)
    before = force
    drift.push(dx)
    translate.push(`${fixed(dx)}vw ${fixed(dy)}vmin ${fixed(dz)}vmin`)
  }
  return { duration, drift, translate }
}

export function fallingSnow(host, { blizzard = false, near = false } = {}) {
  if (!host.animate) return
  const game = host.parentElement
  const flakes = []
  const startTime = Math.random() * 600
  let aspect = 1
  let gustSignal
  let storm
  let intensity = 0
  let frozen = false

  function launch(flake, progress = 0) {
    flake.gust?.cancel()
    flake.gust = null
    flake.wind?.animation.cancel()
    flake.wind = null
    // A flake already in flight is our shared clock. It stops while the
    // tab is hidden or a dialog is open, including several pauses in a row.
    const first = flakes[0]
    const now = first?.animation ? first.start + first.animation.currentTime / 1000 : startTime
    const { frames, start, duration, delay, size, lane, landAt } = blizzard
      ? blizzardFlight(flake.index, now, progress, aspect, Math.random, true, near)
      : snowFlight(flake.index, now, progress, Math.random, true)
    const { node } = flake
    // Keep the exact CSS values handy so a gust doesn't have to read
    // styles back from the DOM for every active crystal.
    flake.left = Number(fixed(blizzard ? 100 * lane : 96 * lane + 2))
    flake.size = Number(fixed(size))
    node.style.left = flake.left + '%'
    node.style.width = flake.size + 'px'
    // Let the browser parse two property arrays instead of a dictionary
    // for every key. The delay is the already flown portion. Seeking to
    // the original time preserves the shared wind and exact landing time.
    const animation = node.animate(
      { transform: frames.map((f) => f.transform), opacity: frames.map((f) => f.opacity) },
      { delay, duration: duration - delay },
    )
    flake.duration = duration
    flake.landAt = landAt
    flake.start = start
    flake.animation = animation
    if (progress) animation.currentTime = duration * progress
    if (frozen) animation.pause()
    animation.onfinish = () => launch(flake)
    if (storm && !frozen) blow(flake, performance.now())
  }

  function remove() {
    const { node, animation, gust, wind } = flakes.pop()
    animation.onfinish = null
    animation.cancel()
    gust?.cancel()
    wind?.animation.cancel()
    node.remove()
  }

  function resize() {
    const { innerWidth, innerHeight } = window
    aspect = innerWidth / innerHeight
    const budget = snowCount(intensity, innerWidth, innerHeight, blizzard)
    const count = near ? Math.ceil(budget * 0.42) : budget
    while (flakes.length > count) remove()
    while (flakes.length < count) {
      const index = flakes.length
      const node = new Image()
      node.alt = ''
      node.draggable = false
      // All six patterns together weigh 18 KB. Keep the whole snowfall
      // moving before the optional buttons and card illustrations arrive.
      node.fetchPriority = 'high'
      node.src = '/hud/flakes/' + (index % 6) + '.webp'
      host.append(node)
      const flake = { node, index }
      flakes.push(flake)
      launch(flake, (0.18 + index * heightStep + 0.11 * Math.random()) % 1)
    }
  }

  function sync() {
    const pause = host.hasAttribute('data-still') || !motionAllowed()
    if (pause === frozen) return
    frozen = pause
    if (frozen) {
      stopGust()
      stopWind()
    }
    for (const { animation } of flakes) {
      if (animation.playState === 'finished') continue
      if (frozen) animation.pause()
      else animation.play()
    }
  }

  function stopGust() {
    gustSignal?.removeEventListener('abort', stopGust)
    gustSignal = null
    for (const flake of flakes) {
      flake.gust?.cancel()
      flake.gust = null
    }
  }

  function blow(flake, now) {
    const path = snowDrift(flake, storm, now)
    if (!path) return
    const { duration, drift, translate } = path
    const animation = flake.node.animate({ translate }, { duration, fill: 'forwards' })
    flake.wind = { animation, duration, drift }
  }

  function stopWind() {
    if (!storm) return
    storm = null
    for (const flake of flakes) {
      if (!flake.wind) continue
      // Skipping a scene keeps the distance already flown, including
      // partial keyframe intervals. No style reads or layout flushes.
      const { animation, duration, drift } = flake.wind
      const index = Math.min(1, animation.currentTime / duration) * (drift.length - 1)
      const a = Math.floor(index)
      const dx = drift[a] + (drift[Math.ceil(index)] - drift[a]) * (index - a)
      flake.left += dx
      flake.node.style.left = fixed(flake.left) + '%'
      animation.cancel()
      flake.wind = null
    }
  }

  function windScene({ detail }) {
    if (!detail.active) {
      if (storm?.signal === detail.signal) stopWind()
      return
    }
    if (frozen || detail.signal?.aborted || !motionAllowed()) return
    stopGust()
    stopWind()
    storm = detail
    const now = performance.now()
    for (const flake of flakes) blow(flake, now)
  }

  // A passing sleigh, a swoop or a sneeze sends a short wave from the
  // same side as the tree's reaction. Skip crystals about to settle.
  function breeze({ detail: { kind, x, power, signal } }) {
    if (kind !== 'gust' || frozen || storm || signal?.aborted) return
    stopGust()
    gustSignal = signal
    const side = x < 0.5 ? 1 : -1
    for (const flake of flakes) {
      const { node, animation } = flake
      if (animation.currentTime > flake.duration * 0.72) continue
      const reach = flake.size * power
      const delay = 360 * Math.abs(x - flake.left / 100)
      // Short side-entry flights can otherwise keep bouncing after landing.
      const duration = blizzard ? Math.min(1340, flake.landAt - animation.currentTime - delay) : 1340
      if (duration < 350) continue
      flake.gust = node.animate(
        {
          translate: ['0px 0px', `${side * reach * 1.6}px ${-reach * 0.66}px`, '0px 0px'],
          offset: [0, 0.39, 1],
        },
        { duration, delay, easing: 'ease-in-out' },
      )
    }
    signal?.addEventListener('abort', stopGust, { once: true })
  }

  game.addEventListener('fir-cue', breeze, true)
  window.addEventListener('weloveyolki:wind', windScene)
  document.addEventListener('visibilitychange', sync)
  window.addEventListener('resize', resize)
  return {
    update(value) {
      intensity = value
      sync()
      resize()
    },
    stop() {
      game.removeEventListener('fir-cue', breeze, true)
      window.removeEventListener('weloveyolki:wind', windScene)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('resize', resize)
      stopGust()
      stopWind()
      while (flakes.length) remove()
    },
  }
}
