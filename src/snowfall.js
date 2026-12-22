import { motionAllowed } from './motion.js'

const turn = Math.PI * 2
// R2 sequence with jitter keeps each depth spread across the screen, even
// when a phone only has two or three of the largest crystals in view.
const laneStep = 0.754877666
const heightStep = 0.569840291
const smooth = (fraction) => {
  const t = Math.max(0, Math.min(1, fraction))
  return t * t * (3 - 2 * t)
}
const fixed = (value) => value.toFixed(2)

export function snowCount(intensity, width, height) {
  if (!(intensity > 0) || !width || !height) return 0
  const limit = Math.min(40, Math.max(12, Math.sqrt(width * height) / 30))
  return Math.round(limit * (0.16 + 0.84 * Math.min(intensity, 1)))
}

// Plan once per flight, not once per frame. Nearby crystals share a gust,
// then separate as the eddy passes. Each has its own mass and tumble axis.
export function snowFlight(index, now, progress, random = Math.random) {
  const depth = [1, 0, 2, 0, 1][index % 5]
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
  for (let i = 0; i <= steps; i++) {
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
  return { frames, start, duration: seconds * 1000, size, lane }
}

export function fallingSnow(host) {
  if (!host.animate) return
  const game = host.parentElement
  const flakes = []
  const startTime = Math.random() * 600
  let gustSignal
  let intensity = 0
  let frozen = false

  function launch(flake, progress = 0) {
    // A flake already in flight is our shared clock. It stops while the
    // tab is hidden or a dialog is open, including several pauses in a row.
    const first = flakes[0]
    const now = first?.animation ? first.start + first.animation.currentTime / 1000 : startTime
    const { frames, start, duration, size, lane } = snowFlight(flake.index, now, progress)
    const { node } = flake
    node.style.left = fixed(96 * lane + 2) + '%'
    node.style.width = fixed(size) + 'px'
    const animation = node.animate(frames, duration)
    flake.start = start
    flake.animation = animation
    if (progress) animation.currentTime = duration * progress
    if (frozen) animation.pause()
    animation.onfinish = () => launch(flake)
  }

  function remove() {
    const { node, animation, gust } = flakes.pop()
    animation.onfinish = null
    animation.cancel()
    gust?.cancel()
    node.remove()
  }

  function resize() {
    const count = snowCount(intensity, window.innerWidth, window.innerHeight)
    while (flakes.length > count) remove()
    while (flakes.length < count) {
      const index = flakes.length
      const node = new Image()
      node.alt = ''
      node.draggable = false
      node.fetchPriority = 'low'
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
    if (frozen) stopGust()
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

  // A passing sleigh, a swoop or a sneeze sends a short wave from the
  // same side as the tree's reaction. Skip crystals about to settle.
  function breeze({ detail: { kind, x, power, signal } }) {
    if (kind !== 'gust' || frozen || signal?.aborted) return
    stopGust()
    gustSignal = signal
    for (const flake of flakes) {
      const { node, animation } = flake
      if (animation.effect.getComputedTiming().progress > 0.72) continue
      const reach = parseFloat(node.style.width) * power
      const delay = 360 * Math.abs(x - parseFloat(node.style.left) / 100)
      const side = x < 0.5 ? 1 : -1
      flake.gust = node.animate(
        [
          { translate: '0px 0px' },
          { translate: `${side * reach * 1.6}px ${-reach * 0.66}px`, offset: 0.39 },
          { translate: '0px 0px' },
        ],
        { duration: 1340, delay, easing: 'ease-in-out' },
      )
    }
    signal?.addEventListener('abort', stopGust, { once: true })
  }

  game.addEventListener('fir-cue', breeze, true)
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
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('resize', resize)
      stopGust()
      while (flakes.length) remove()
    },
  }
}
