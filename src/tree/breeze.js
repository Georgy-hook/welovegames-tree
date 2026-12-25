import { motionAllowed } from '../motion.js'
import { nudge } from './sway.js'
import { hitPosition } from './hitPose.js'

// Sample once per passage. Let the compositor lean the entire projection,
// including tinsel and actual hit targets, rather than waking WebGL for six
// seconds. The root is fixed on the very same ground line as the growth zoom.
export function bendFrames(startedAt, duration, sample) {
  const count = Math.ceil(duration / 40)
  const dt = duration / (1000 * count)
  const frames = []
  let bend = 0,
    speed = 0
  for (let i = 0; i <= count; i++) {
    // Lag the snow slightly; allow a soft recoil after each gust.
    const wind = sample(startedAt + (duration * i) / count)
    speed += (76 * (wind - bend) - 9 * speed) * dt
    bend += speed * dt
    const ease = Math.min(1, i / 5, (count - i) / 8)
    const lean = Math.max(-1, Math.min(1, bend)) * ease
    frames.push({ transform: 'skewX(' + -0.012 * lean + 'rad)' })
  }
  return frames
}

// Keep one pendant per band on the windward face. Use cached projection
// coordinates so even 150 ornaments cost zero synchronous layout reads.
export function exposedToys(root, direction) {
  const bands = []
  for (const node of root.querySelectorAll('.hanging[data-ornament]:not(.preview)')) {
    const { x, y } = hitPosition(node, {
      x: parseFloat(node.style.left) / 100,
      y: parseFloat(node.style.top) / 100,
    })
    if (!(y > 0 && y < 1 && x > 0 && x < 1)) continue
    const across = direction > 0 ? x : 1 - x
    if (across > 0.6) continue
    const band = Math.max(0, Math.min(7, Math.floor((y - 0.14) * 10.5)))
    if (!bands[band] || across < bands[band].across) bands[band] = { node, across, y }
  }
  return bands.filter(Boolean)
}

const blocked = '[inert], [data-detail], [data-placing], [data-dragging]'

export function watchBreeze(root, windAt) {
  let clear, settle
  function breeze({ detail }) {
    clear?.()
    if (!detail?.active || !motionAllowed() || !root.animate) return
    const { startedAt, direction, duration, signal } = detail
    if (signal?.aborted || !Number.isFinite(startedAt) || !Number.isFinite(duration) || duration <= 0)
      return
    const view = root.parentElement
    const enabled = () => !view.matches(blocked) && !root.hasAttribute('data-holding')
    if (!enabled()) return
    const elapsed = Math.max(0, performance.now() - startedAt)
    if (elapsed >= duration) return
    const timers = []
    const passage = new AbortController()
    const listen = { signal: passage.signal }
    settle?.cancel()
    const frames = bendFrames(startedAt, duration, windAt)
    const lean = root.animate(frames, { duration, easing: 'linear' })
    lean.currentTime = elapsed
    // A pressure front reaches the upper branches before the lower skirt.
    // The usual local/worker animation paths own each shoot and glass pivot.
    for (const [phase, y, power] of [
      [0.21, 0.43, 0.48],
      [0.56, 0.69, 0.34],
    ]) {
      const delay = phase * duration - elapsed
      if (delay < 0) continue
      timers.push(
        setTimeout(() => {
          if (!motionAllowed() || !enabled() || root.querySelector('.winter-fir[data-waiting]')) return
          const x = direction > 0 ? 0.23 : 0.77
          root.dispatchEvent(
            new CustomEvent('fir-cue', {
              detail: { kind: 'breeze', x, y, power, color: 0xb1deff, signal: passage.signal },
            }),
          )
          for (const toy of exposedToys(root, direction)) {
            // Positive rotation carries a hanging weight to the left.
            // First gust takes up the slack, the second is a lighter echo.
            // Cap the displacement at eight degrees, even on a long drop.
            nudge(toy.node, -direction * power * (2.1 - toy.y) * 2.4, {
              kind: 'wind',
              signal: passage.signal,
            })
          }
        }, delay),
      )
    }
    function stop() {
      if (passage.signal.aborted) return
      clear = undefined
      passage.abort()
      for (const timer of timers) clearTimeout(timer)
      lean.cancel()
    }
    clear = stop
    signal?.addEventListener('abort', stop, listen)
    lean.onfinish = lean.oncancel = stop
    document.addEventListener('visibilitychange', stop, listen)
    // Give direct manipulation priority. Release the projection before a
    // long press lifts the toy. Keep scale and translate under camera control.
    root.addEventListener(
      'pointerdown',
      () => {
        const elapsed = lean.currentTime ?? 0
        const pose = frames[Math.round((elapsed / duration) * (frames.length - 1))]
        stop()
        if (pose && motionAllowed()) {
          settle = root.animate([pose, frames[0]], { duration: 105, easing: 'ease-out' })
        }
      },
      { ...listen, capture: true },
    )
  }
  window.addEventListener('weloveyolki:wind', breeze)
  return () => {
    window.removeEventListener('weloveyolki:wind', breeze)
    clear?.()
    settle?.cancel()
  }
}
