// One clock for the needles, hanging glass, and snow. Sampling in advance
// also lets the snow layer hand its keyframes to the compositor.
export const windDuration = 6600
let current

function smooth(t) {
  return t * t * (3 - 2 * t)
}

export function windAt(time = performance.now()) {
  if (!current) return 0
  const p = (time - current.startedAt) / current.duration
  if (!(p > 0 && p < 0.93)) return 0
  const strength =
    p < 0.27
      ? smooth(p / 0.27)
      : p < 0.44
        ? 1 - 0.63 * smooth((p - 0.27) / 0.17)
        : p < 0.62
          ? 0.37 + 0.33 * smooth((p - 0.44) / 0.18)
          : 0.7 * (1 - smooth((p - 0.62) / 0.31))
  return current.direction * strength
}

export function startWind(side, signal, startedAt = performance.now()) {
  if (signal.aborted) return
  const gust = { direction: side === 'right' ? -1 : 1, duration: windDuration, startedAt, signal }
  function notify(active) {
    window.dispatchEvent(new CustomEvent('weloveyolki:wind', { detail: { ...gust, active } }))
  }
  signal.addEventListener(
    'abort',
    () => {
      if (current !== gust) return
      current = undefined
      notify(false)
    },
    { once: true },
  )
  current = gust
  notify(true)
}
