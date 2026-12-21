import { prefs } from './prefs.js'

// WebGL, WAAPI and CSS use the same effective preference, including startup.
export function motionAllowed() {
  return (
    typeof document !== 'undefined' &&
    !document.hidden &&
    document.documentElement.dataset.motion !== 'off' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}
export function applyMotion(reduced) {
  const root = document.documentElement
  const setting = reduced ? 'off' : 'on'
  if (root.dataset.motion === setting) return
  root.dataset.motion = setting
  if (reduced) {
    for (const effect of document.getAnimations?.() ?? []) {
      if (effect.effect?.target?.closest?.('.game')) effect.cancel()
    }
  }
}

export function startMotion() {
  applyMotion(
    prefs.getItem('motion') === 'off' || window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
}
