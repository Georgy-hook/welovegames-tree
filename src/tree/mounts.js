import { depthAt, hookPixel, seatY } from './support.js'

export { seatY }
export const topperHeight = (name) => (name === 'community' ? 15.1 : 13.95)

// The inset star hangs from the moon's upper horn. Follow the moving support
// with a damped pendulum, integrated in seconds so a slow frame can't add energy.
export function createPendantMotion() {
  let time,
    angle = 0,
    speed = 0
  function reset() {
    time = undefined
    angle = speed = 0
  }
  return {
    reset,
    start() {
      reset()
      speed = 3.8
    },
    step(now, support) {
      const dt = Math.max(0, now - (time ?? now)) / 1000
      time = now
      const phase = dt * 13
      const fall = Math.exp(-4.4 * dt)
      const offset = angle - support
      const b = (speed + 4.4 * offset) / 13
      const sine = Math.sin(phase)
      const cosine = Math.cos(phase)
      angle = support + fall * (offset * cosine + b * sine)
      speed = fall * 13 * (b * cosine - offset * sine) - 4.4 * (angle - support)
      if (Math.abs(support) + Math.abs(angle) + Math.abs(speed) / 13 < 0.003) reset()
      // The first point touches the inside of the rim at 0.39 radians.
      return 0.31 * Math.tanh(angle / 0.31)
    },
    get moving() {
      return time != null
    },
  }
}

// The shop icons already include their own wire and cap. Use the original
// motifs on the actual glass so a red bauble doesn't contain a second ball.
const motifs = new Map([
  ['toy1', '/art/snow.webp'],
  ['toy2', '/tree/star.webp'],
  ['toy3', '/art/bell.webp'],
  ['toy8', '/art/moon.webp'],
])
export const motif = (entry) => motifs.get(entry?.key) ?? entry?.image

// Keep the full metalwork in close-up. Hysteresis prevents fetching or
// swapping back and forth when a feed moves the zoom boundary by one pixel.
export function detailLibrary(config, cssHeight, previous) {
  if (!config?.items.length) return null
  const diameter = cssHeight * config.diameter * 0.008
  return config.items.length >= 60 && diameter && diameter < (previous === 'baubles-small' ? 21 : 18)
    ? 'baubles-small'
    : 'baubles'
}

export function followMount(toy, now) {
  if (!toy.from) return toy.mount
  const t = Math.max(0, (now - toy.start) / 480)
  if (t === 0) return toy.from
  if (t >= 1) {
    toy.from = null
    return toy.mount
  }
  const a = toy.from,
    b = toy.mount
  const mix = (k) => b[k] + (a[k] - b[k]) * (1 - t) ** 2
  return { x: mix('x'), y: mix('y'), z: mix('z'), pin: mix('pin'), size: mix('size') }
}

// The alpha channel of the picking pass stores world Z. A single foreground
// needle can be many units in front of the supporting branch. Sample a disc
// around the belly to clear the foliage without pulling the eye off its twig.
export function mounting(map, point, diameter) {
  const size = diameter * 0.8 * (point.scale ?? 1)
  const x = (point.x - 0.5) * 80
  const y = (1 - point.y) * 100 + size / 2
  const { x: u, y: v, side: step } = hookPixel(map, point, diameter)
  const hook = depthAt(map, u, v)
  // The disc contains at most 57 samples. Its 90th percentile is always
  // among the six largest depths. Keep duplicates, as in the full sort.
  const front = [0, 0, 0, 0, 0, 0]
  let count = 0
  for (let j = -4; j <= 4; j++) {
    const row = v + Math.round(step * (0.56 + j * 0.09))
    for (let i = -4; i <= 4; i++) {
      if (i * i + j * j > 17) continue
      const d = depthAt(map, u + Math.round(step * i * 0.09), row)
      if (!d) continue
      count++
      if (d <= front[5]) continue
      let k = 5
      while (k && d > front[k - 1]) {
        front[k] = front[k - 1]
        k--
      }
      front[k] = d
    }
  }
  const skin = count ? front[count - 1 - Math.floor(count * 0.9)] : hook
  const depth = (byte) => (byte ? (byte / 255 - 0.5) * 88 : 0)
  const pin = depth(hook || skin)
  const z = Math.max(pin - 0.045 * size, depth(skin) - size * 0.065)
  return { x, y, z, pin, size }
}

// Only the first part of the movement lowers the sleeve. The short, damped
// return swings around the seated socket, never around the star's centre.
export function insertion(elapsed, name) {
  const h = topperHeight(name)
  const t = Math.min(1, Math.max(0, elapsed / 640))
  const down = Math.max(0, 1 - t / 0.62)
  const lift = 5.85 * down * down * (3 - 2 * down)
  const bounce = Math.sin(t * Math.PI * 3) * (1 - t) ** 2
  return {
    height: h - lift * 0.98,
    y: seatY + lift,
    twist: -0.75 * down * down + 0.52 * bounce,
    lean: 0.095 * bounce,
    moving: t < 1,
  }
}
