import { playFx } from '../music/effects.js'

const tuning = new Map([
  ['drop', -0.06],
  ['round', -0.03],
  ['heart', -0.02],
  ['facet', 0.035],
  ['star', 0.06],
  ['violet', 0.02],
])

// Each glass sample rings for about a second. Leave space for the tails,
// especially when a gust reaches a whole row of ornaments in one frame.
export function watchGlassChime(root) {
  const controller = new AbortController()
  const recent = []
  let lastWind = -Infinity
  function clink({ detail }) {
    if (!detail) return
    const { a, b, kind, strength, x, size, shape } = detail
    const wind = kind === 'wind'
    if (
      typeof a !== 'string' ||
      typeof b !== 'string' ||
      !a ||
      !b ||
      a === b ||
      (!wind && kind !== 'drag' && kind !== 'swing') ||
      !Number.isFinite(strength) ||
      strength < (wind ? 0.1 : 0.025) ||
      !Number.isFinite(x) ||
      !Number.isFinite(size)
    )
      return
    const now = performance.now()
    if (wind && now - lastWind < 2800) return
    while (recent.length && now - recent[0].at >= 1250) recent.shift()
    if (recent.length === 3 || root.closest?.('[inert],[data-modal]')) return
    const gap = wind ? 900 : kind === 'drag' ? 220 : 420
    for (const hit of recent) {
      if (now - hit.at < gap) return
      if ((hit.a === a && hit.b === b) || (hit.a === b && hit.b === a)) return
    }

    const energy = Math.min(1, strength)
    const span = (Math.min(11, Math.max(2, size)) - 2) / 9
    const played = playFx('glass', {
      scope: 'tree',
      incidental: true,
      signal: controller.signal,
      volume: (0.12 + 0.31 * Math.sqrt(energy)) * (wind ? 0.44 : kind === 'swing' ? 0.78 : 1),
      pan: Math.min(0.5, Math.max(-0.5, x - 0.5)),
      rate: 1.22 - 0.22 * span + (tuning.get(shape) ?? 0) + energy * 0.05,
    })
    // Muted or locked audio shouldn't block the first audible contact.
    if (!played) return
    recent.push({ a, b, at: now })
    if (wind) lastWind = now
  }
  root.addEventListener('fir-clink', clink, { signal: controller.signal })
  return () => controller.abort()
}
