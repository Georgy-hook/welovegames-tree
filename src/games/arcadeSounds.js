import { createContext } from 'react'
import { playFx, prepareLocalFx, stopFx } from '../music/effects.js'
import { arcadeCues } from './arcadeCues.js'

export const ArcadeFeedback = createContext(null)

// The shared effects player owns the output. The round owns just its scope
// and the short gap between a move and its animation's point of contact.
export function createArcadeSounds(output = playFx, silence = stopFx) {
  let active = false
  let loading, warm
  const pending = new Set()
  // Keep successful decodes across replays while the arcade is open.
  // Retry a failed effect on a new round or unmute, never per throw.
  const duelSounds = new Map()

  function clear() {
    loading?.abort()
    loading = null
    warm = null
    for (const timer of pending) clearTimeout(timer)
    pending.clear()
    silence('arcade')
  }

  function stop() {
    active = false
    clear()
  }

  function prepare(kind) {
    clear()
    active = true
    if (kind !== 'snow') return
    loading = new AbortController()
    const { signal } = loading
    // Another tab can unmute the game before this tab gets a trusted
    // gesture. In that case the first local throw can still warm the bank.
    warm = () => {
      for (const name of ['duel-bets', 'duel-casino', 'duel-gust', 'duel-syberia']) {
        if (duelSounds.has(name)) continue
        const ready = prepareLocalFx('/sounds/' + name + '.mp3', 'arcade', signal)
        if (!ready) return
        ready.then((open) => {
          if (open && !signal.aborted) duelSounds.set(name, open)
        })
      }
      warm = null
    }
    warm()
  }

  function play(name, options, delay = 0) {
    if (!active) return
    if (globalThis.document?.hidden) return stop()
    warm?.()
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
    return output(name, { local: duelSounds.get(name), ...options, scope: 'arcade' })
  }

  function update(prev, g, delay) {
    if (!active) return
    if (g.result) clear()
    arcadeCues(prev, g, play, delay)
    if (g.result) active = false
  }

  return { prepare, play, update, stop }
}
