import { createContext } from 'react'
import { playFx, prepareLocalFx, stopFx } from '../music/effects.js'
import { arcadeCues } from './arcadeCues.js'

export const ArcadeFeedback = createContext(null)

const samples = {
  snow: ['duel-bets', 'duel-casino', 'duel-gust', 'duel-syberia'],
  catch: ['catch-twitch', 'catch-pizza', 'catch-gg', 'catch-dodo'],
  snake: ['snake-eat', 'snake-gold', 'snake-shield', 'snake-snow', 'snake-leaf', 'snake-save'],
}

// Give the rim and the confirmed outcome one shared voice. Aborting it
// fades only its tail through playFx, leaving steering and music alone.
function sledMix(emit) {
  let voice, previous
  let last = -Infinity
  return (name, options = {}) => {
    const now = performance.now()
    const gap = now - last
    if (name === 'pad') return emit(name, options)
    if (name === 'land') {
      if (gap < 270) return
      options = { ...options, volume: 0.32, incidental: true }
    } else {
      // Never queue a burst of delayed server replies across different
      // sample names. Real waves are at least 602 ms apart.
      if (gap < 120) return
      const repeat = name === previous && gap < 1300
      const volume = (options.volume ?? 1) * (repeat ? 0.76 : gap < 720 ? 0.9 : 1)
      options = { ...options, volume }
      previous = name
      last = now
    }
    voice?.abort()
    voice = new AbortController()
    return emit(name, { ...options, signal: voice.signal })
  }
}

// The shared effects player owns the output. The round owns just its scope
// and the short gap between a move and its animation's point of contact.
export function createArcadeSounds(output = playFx, silence = stopFx) {
  let active = false
  let loading, warm, sled, bite, rink
  const pending = new Set()
  // Keep successful decodes across replays while the arcade is open.
  // Retry a failed effect on a new round or unmute, never per pickup.
  const decoded = new Map()

  function cancelPending() {
    for (const timer of pending) clearTimeout(timer)
    pending.clear()
  }

  function clear() {
    rink?.release()
    rink = null
    loading?.abort()
    loading = null
    warm = null
    sled = null
    bite?.abort()
    bite = null
    cancelPending()
    silence('arcade')
  }

  function stop() {
    active = false
    clear()
  }

  function prepare(kind) {
    clear()
    active = true
    if (kind === 'catch') sled = sledMix(emit)
    const bank = samples[kind]
    if (!bank) return
    loading = new AbortController()
    const { signal } = loading
    // Another tab can unmute the game before this tab gets a trusted
    // gesture. In that case the first local input can still warm the bank.
    warm = () => {
      for (const name of bank) {
        if (decoded.has(name)) continue
        const ready = prepareLocalFx('/sounds/' + name + '.mp3', 'arcade', signal)
        if (!ready) return
        ready.then((open) => {
          if (open && !signal.aborted) decoded.set(name, open)
        })
      }
      warm = null
    }
    warm()
  }

  function emit(name, options) {
    return output(name, { local: decoded.get(name), ...options, scope: 'arcade' })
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
    if (!sled) {
      if (!options?.flavor) return emit(name, options)
      // A shield can break on the very next cell. Crossfade the pickup
      // voice only, leaving pad taps, turns and the soundtrack independent.
      const { at, deadline } = options.cue
      const now = performance.now()
      if (now > at + 100 || now > deadline) return
      const sample = 'snake-' + options.flavor
      bite?.abort()
      bite = new AbortController()
      return emit(decoded.has(sample) ? sample : name, { ...options, signal: bite.signal })
    }
    // Decide before playing. A muted or rate-limited sound must never be
    // retried as an ordinary catch. Only a missing decode needs a fallback.
    const sample = options?.flavor && 'catch-' + options.flavor
    return sled(decoded.has(sample) ? sample : name, options)
  }

  function update(prev, g, delay) {
    if (!active) return
    if (g.result) clear()
    else if (g.kind === 'snake') {
      if (g.silent || g.tick > prev?.tick) cancelPending()
      // On phones, waking Web Audio can take longer than a whole contact.
      // Retain a decoded session only while the live rink is on screen.
      // This starts no sound, fetch or extra context.
      if (!rink && !g.silent) rink = decoded.get('snake-eat')?.()
    }
    arcadeCues(prev, g, play, delay)
    if (g.result) active = false
  }

  return { prepare, play, update, stop }
}
