import { motionAllowed } from '../motion.js'
import { windAt } from '../parade/wind.js'
import { playFx } from '../music/effects.js'

const range = (lo, hi) => lo + Math.random() * (hi - lo)
const pose = (x, y, angle, scale, opacity) => ({
  transform: `translate3d(${x}px,${y}px,0) translate(-50%,-50%) rotate(${angle}deg) scale(${scale})`,
  opacity,
})

// Sample the same gust as the pine and falling flakes. Hand the entire
// trajectory, one rebound and the dispersing dust to the compositor.
export function releasePowder(game, bursts, node, key, amount, point) {
  if (!motionAllowed() || !node.animate) return false
  const box = node.getBoundingClientRect()
  if (!box.width || !box.height) return false
  const bounds = game.getBoundingClientRect()
  const camera = game.fieldCamera ?? { x: 0, y: 0, scale: 1 }
  const w = box.width / camera.scale
  const h = box.height / camera.scale
  const lamp = key.startsWith('lamp:')
  const horn = key === 'gramophone'
  const fir = key === 'fir'
  const left = (box.left - bounds.left - camera.x) / camera.scale
  const top = (box.top - bounds.top - camera.y) / camera.scale
  const x = left + w * (point?.x ?? (horn ? 0.39 : 0.5))
  const y = top + h * (point?.y ?? (lamp ? 0.25 : horn ? 0.14 : 0.2))
  const floor = Math.max(y + 9, top + h * (lamp ? 0.86 : 0.94))
  const size = Math.min(64, Math.max(26, Math.min(w, h) * (fir ? 0.23 : 0.66)))
  const now = performance.now()
  const breeze = game.dataset.weather === 'blizzard' ? 45 : 0
  playFx('soft', {
    scope: 'tree',
    volume: 0.17 + amount * 0.21,
    rate: range(0.82, 1.08),
    pan: x / bounds.width - 0.5,
  })

  if (bursts.size >= 4) bursts.values().next().value()
  const layer = document.createElement('div')
  layer.className = 'snow-release'
  layer.dataset.source = key
  layer.setAttribute('aria-hidden', 'true')
  const remove = () => {
    bursts.delete(remove)
    layer.remove()
  }
  bursts.add(remove)
  let longest = 0,
    last
  function particle(dust, width, frames, delay, duration) {
    const img = document.createElement('img')
    img.alt = ''
    img.width = Math.round(width)
    img.src = dust ? '/parade/powder.webp' : '/hud/flakes/' + Math.floor(Math.random() * 6) + '.webp'
    layer.append(img)
    const anim = img.animate(frames, { duration, delay, fill: 'both' })
    if (delay + duration > longest) {
      longest = delay + duration
      last = anim
    }
  }

  const count = Math.ceil(5 + (fir ? 16 : 11) * amount)
  for (let i = 0; i < count; i++) {
    const side = i % 2 ? 1 : -1
    const scale = range(0.65, 1.25)
    const sx = x + side * size * range(0.04, 0.37)
    const sy = y + size * range(-0.09, 0.18)
    const g = range(860, 1150)
    const up = range(28, 92) * scale
    const vx = side * range(0.55, 1.75) * size
    const spin = side * range(120, 390)
    const ground = floor + range(-2, 3)
    const hit = (up + Math.sqrt(up * up + 2 * g * Math.max(1, ground - sy))) / g
    const bounce = Math.min(0.19, (2 * (hit * g - up) * 0.22) / g)
    const delay = range(0, 90)
    const frames = []
    let px
    for (let j = 0; j <= 12; j++) {
      const t = (hit * j) / 12
      const drift = breeze + windAt(now + t * 1000) * 90
      px = sx + vx * t + drift * t * t
      frames.push({
        ...pose(px, sy - up * t + g * t * t * 0.5, spin * t, scale, Math.min(0.96, j * 0.62)),
        offset: t / (hit + bounce),
      })
    }
    frames.push(
      {
        ...pose(
          px + vx * bounce * 0.25,
          ground - (g * bounce * bounce) / 8,
          spin * hit + 23,
          scale * 0.78,
          0.7,
        ),
        offset: (hit + bounce * 0.5) / (hit + bounce),
      },
      pose(px + vx * bounce * 0.5, ground, spin * hit + 35, scale * 0.44, 0),
    )
    particle(false, range(3, 8.5), frames, delay, (hit + bounce) * 1000)
    if (i < 3)
      particle(
        true,
        size * 0.8,
        [
          pose(px, ground, 0, 0.24, 0),
          pose(px, ground - 3, 0, 0.75, 0.76),
          pose(px + side * 7, ground - 6, 0, 1.4, 0),
        ],
        delay + hit * 1000,
        220,
      )
  }
  particle(
    true,
    size * 1.55,
    [pose(x, y, 0, 0.4, 0), pose(x, y - 4, 0, 0.8, 0.85), pose(x + 5, y + 8, 4, 1.35, 0)],
    0,
    280,
  )
  last.onfinish = last.oncancel = remove
  game.insertBefore(
    layer,
    game.querySelector(':scope > .weather-air, :scope > .falling-snow, :scope > .top'),
  )
  return true
}
