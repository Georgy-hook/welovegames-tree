import { Vector3 } from 'three'
import { motionAllowed } from '../motion.js'
import { windAt } from '../parade/wind.js'

// Centres of the clay flue mouths and the bakery's snow-covered chimney
// cap in hamlet.glb. Light only the four stoves with unobstructed mouths.
// The workshops and the opposite inn flues can sit behind other roofs.
const up = new Vector3(0, 1, 0)
function mouth({ name, x }) {
  if (name === 'Bakery') return [1.089, 4.859, -0.315]
  if (name === 'Chalet' && x < 0) return [-1.32, 5.142, -0.65]
  if (name === 'Inn') return x > 0 ? [-1.64, 5.703, 0.66] : [1.5, 5.867, -0.72]
}

export function projectFlues(set, camera, width, height) {
  const sources = []
  if (!(width > 0 && height > 0)) return sources
  for (const house of set) {
    const point = mouth(house)
    // At a very oblique viewing angle the chalet gable conceals its stack.
    if (!point || (house.name === 'Chalet' && camera.aspect > 2.3)) continue
    const cap = new Vector3(...point)
      .applyAxisAngle(up, house.yaw)
      .multiplyScalar(house.scale)
      .add(house)
    const upright = cap.clone().addScaledVector(up, house.scale).project(camera)
    cap.project(camera)
    const size = (upright.y - cap.y) * height * 0.5
    if (Math.abs(cap.x) >= 1 || Math.abs(cap.y) >= 1 || size < 8) continue
    sources.push({
      name: house.name,
      x: (1 + cap.x) * width * 0.5,
      y: (1 - cap.y) * height * 0.5,
      size,
      distance: -house.z,
    })
  }
  return sources
}

// Only the little plumes move. The village and its shadow map stay cached.
// The root shares the village transform, so panning never moves smoke relative
// to the roof. Both the prevailing wind and a passing gust bend about the rim.
export function chimneySmoke(canvas, signal) {
  const host = document.createElement('div')
  host.className = 'chimneys'
  host.ariaHidden = 'true'
  canvas.after(host)
  function still() {
    host.toggleAttribute('data-still', document.hidden)
  }
  function wind({ detail }) {
    if (!detail.active) {
      // Skipping a wind scene must not leave the chimneys blowing sideways.
      for (const draft of host.children) {
        for (const animation of draft.getAnimations()) {
          const transform = getComputedStyle(draft).transform
          animation.cancel()
          if (transform !== 'none' && motionAllowed() && !host.closest('[data-modal]'))
            draft.animate([{ transform }, { transform: 'none' }], { duration: 460, easing: 'ease-out' })
        }
      }
      return
    }
    if (!motionAllowed() || host.closest('[data-modal]')) return
    const now = performance.now()
    const remaining = detail.startedAt + detail.duration - now
    if (remaining < 250) return
    const breeze = Array.from({ length: 28 }, (_, i) => {
      const t = now + (remaining * i) / 27
      const strength = windAt(t)
      return {
        transform: 'skewX(' + -37 * strength + 'deg) scaleY(' + (1 - 0.23 * Math.abs(strength)) + ')',
      }
    })
    for (const draft of host.children) {
      draft.getAnimations().forEach((a) => a.cancel())
      draft.animate(breeze, { duration: remaining })
    }
  }
  function layout(set, camera, width, height) {
    const sources = projectFlues(set, camera, width, height)
    for (const [index, source] of sources.entries()) {
      let draft = host.children[index]
      if (!draft) {
        draft = document.createElement('div')
        const column = document.createElement('div')
        draft.append(column)
        // Different phases and periods avoid a row of synchronised chimneys.
        const period = 4.1 + ((0.71 * index) % 1.2)
        column.style.setProperty('--period', period + 's')
        for (let i = 0; i < 8; i++) {
          const puff = document.createElement('i')
          puff.style.animationDelay = -(i / 8 + 0.27 * index) * period + 's'
          column.append(puff)
        }
        host.append(draft)
      }
      draft.dataset.flue = source.name
      draft.style.left = source.x + 'px'
      draft.style.top = source.y + 'px'
      draft.style.fontSize = source.size + 'px'
      draft.style.setProperty('--depth-fade', Math.min(1, 31 / source.distance))
    }
    while (host.children.length > sources.length) host.lastElementChild.remove()
  }
  let previous
  function update(state) {
    // Switching windows can repaint the valley without changing the air.
    if (previous === state) return
    previous = state
    const { daylight, dusk, haze, weather } = state
    host.dataset.sky = weather
    const tint = [191 + 64 * daylight + 22 * dusk, 213 + 31 * daylight, 249 - 23 * daylight - 25 * dusk]
    host.style.setProperty('--vapour', 'rgb(' + tint.join(' ') + ')')
    host.style.setProperty('--air-fade', (0.78 + 0.22 * daylight) * (1 - 0.52 * haze * haze))
  }
  function dispose() {
    signal.removeEventListener('abort', dispose)
    window.removeEventListener('weloveyolki:wind', wind)
    document.removeEventListener('visibilitychange', still)
    host.remove()
  }
  document.addEventListener('visibilitychange', still)
  window.addEventListener('weloveyolki:wind', wind)
  signal.addEventListener('abort', dispose, { once: true })
  still()
  return { layout, update, dispose }
}
