import { createContext } from 'react'
import { playFx, stopFx } from '../music/effects.js'
import { arcadeCues } from './arcadeCues.js'

export const ArcadeFeedback = createContext(null)

// The shared effects player owns the output. The round owns just its scope
// and the short gap between a move and its animation's point of contact.
export function createArcadeSounds(output = playFx, silence = stopFx) {
  let active = false
  const pending = new Set()

  function clear() {
    for (const timer of pending) clearTimeout(timer)
    pending.clear()
    silence('arcade')
  }

  function stop() {
    active = false
    clear()
  }

  function prepare() {
    clear()
    active = true
  }

  function play(name, options, delay = 0) {
    if (!active) return
    if (globalThis.document?.hidden) return stop()
    if (delay > 0) {
      // Separate replies can arrive together on a slow link. A second pair
      // shouldn't cancel the first one's bounce.
      const at = performance.now() + delay
      const timer = setTimeout(() => {
        pending.delete(timer)
        if (performance.now() - at < 100) play(name, options)
      }, delay)
      pending.add(timer)
      return
    }
    output(name, { ...options, scope: 'arcade' })
  }

  function update(prev, g, delay) {
    if (!active) return
    if (g.result) clear()
    arcadeCues(prev, g, play, delay)
    if (g.result) active = false
  }

  return { prepare, play, update, stop }
}
