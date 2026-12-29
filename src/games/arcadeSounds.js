import { createContext } from 'react'
import { playFx, prepareLocalFx, stopFx } from '../music/effects.js'
import { arcadeCues } from './arcadeCues.js'
import { memorySamples } from './memoryFeedback.js'
import { lightSamples } from './lightsFeedback.js'
import { matchSamples } from './matchFeedback.js'

export const ArcadeFeedback = createContext(null)

const samples = {
  match: matchSamples,
  memory: memorySamples,
  lights: lightSamples,
  snow: ['duel-bets', 'duel-casino', 'duel-gust', 'duel-syberia'],
  catch: ['catch-twitch', 'catch-pizza', 'catch-gg', 'catch-dodo'],
  snake: ['snake-eat', 'snake-gold', 'snake-shield', 'snake-snow', 'snake-leaf', 'snake-save'],
}

// A fast follow-up replaces both the last shower's tail and its scheduled
// landing. A rejected tap can reply softly without cutting off either one.
function matchMix(emit, decoded) {
  let clear, miss
  let last = -Infinity
  return (fallback, options) => {
    const { scatter, cue } = options
    const sample = 'match-' + scatter
    const now = performance.now()
    if (scatter === 'miss') {
      if (now - last < 95) return
      last = now
      miss?.abort()
      miss = new AbortController()
    } else if (scatter !== 'fall') {
      clear?.abort()
      clear = null
      if (now > cue.at + 100 || now >= cue.deadline) return
      miss?.abort()
      clear = new AbortController()
    } else if (!clear || now >= cue.deadline) return
    return emit(decoded.has(sample) ? sample : fallback, {
      ...options,
      signal: (scatter === 'miss' ? miss : clear).signal,
    })
  }
}

// Never let a burst of taps drown out the path of light. A cross has
// two possible directions. Fade their old tails independently.
function lampMix(emit, decoded) {
  const voices = new Map()
  return (fallback, options) => {
    const { bulb, cue, volume = 1, pressedAt = cue.at } = options
    const sample = 'lights-' + bulb
    const wave = bulb === 'wave' || bulb === 'finale'
    const key = wave ? 'wave' : bulb
    const prev = voices.get(key)
    // Compare the gestures, not the staggered attack of a mixed cross.
    if (prev && pressedAt - prev.at < 48) return
    const voice = new AbortController()
    prev?.voice.abort()
    voices.set(key, { voice, at: pressedAt })
    const rapid = !wave && prev && pressedAt - prev.at < 140
    return emit(decoded.has(sample) ? sample : fallback, {
      ...options,
      volume: volume * (rapid ? 0.78 : 1),
      signal: voice.signal,
    })
  }
}

// Two quick pairs can be in flight. Separate paper from glass, so opening
// the next card doesn't silence the previous match. Limit each to two short
// voices, including sounds already scheduled on the audio hardware.
function cardMix(emit, decoded) {
  const paper = []
  const glass = []
  let lastFlip = -Infinity
  let lastMatch = -Infinity
  return (fallback, options) => {
    const { memory, cue } = options
    const flip = memory === 'flip'
    const pool = flip ? paper : glass
    const gap = cue.at - (flip ? lastFlip : lastMatch)
    const at = flip ? Math.min(cue.at + 80, Math.max(cue.at, lastFlip + 40)) : cue.at
    if (flip) lastFlip = at
    else lastMatch = at
    const sample = 'memory-' + memory
    const voice = new AbortController()
    if (pool.length === 2) pool.shift().abort()
    pool.push(voice)
    // Compressed replies shouldn't stack two attacks at the exact same
    // instant. Never build up a queue of late flips.
    return emit(decoded.has(sample) ? sample : fallback, {
      ...options,
      cue: { ...cue, at },
      volume: options.volume * (gap < (flip ? 130 : 330) ? 0.72 : 1),
      signal: voice.signal,
    })
  }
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
  let loading, warm, sled, bite, session, cards, lamps, scatter
  const pending = new Set()
  // Keep successful decodes across replays while the arcade is open.
  // Retry a failed effect on a new round or unmute, never per pickup.
  const decoded = new Map()

  function cancelPending() {
    for (const timer of pending) clearTimeout(timer)
    pending.clear()
  }

  function clear() {
    session?.release()
    session = null
    loading?.abort()
    loading = null
    warm = null
    sled = null
    cards = null
    lamps = null
    scatter = null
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
    if (kind === 'memory') cards = cardMix(emit, decoded)
    if (kind === 'lights') lamps = lampMix(emit, decoded)
    if (kind === 'match') scatter = matchMix(emit, decoded)
    const bank = samples[kind]
    if (!bank) return
    loading = new AbortController()
    const { signal } = loading
    // Puzzles have no regular ticks to wake the speaker. Keep it ready
    // only for the visible, unmuted round.
    const holdPuzzle = () => {
      if ((cards || lamps || scatter) && !session && !signal.aborted) session = decoded.get(bank[0])?.()
    }
    // Another tab can unmute the game before this tab gets a trusted
    // gesture. In that case the first local input can still warm the bank.
    warm = () => {
      for (const name of bank) {
        if (decoded.has(name)) continue
        const ready = prepareLocalFx('/sounds/' + name + '.mp3', 'arcade', signal)
        if (!ready) return
        ready.then((open) => {
          if (open && !signal.aborted) {
            decoded.set(name, open)
            if (name === bank[0]) holdPuzzle()
          }
        })
      }
      holdPuzzle()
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
    if (scatter && options?.scatter) return scatter(name, options)
    if (cards && options?.memory) return cards(name, options)
    if (lamps && options?.bulb) return lamps(name, options)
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
      if (!session && !g.silent) session = decoded.get('snake-eat')?.()
    }
    arcadeCues(prev, g, play, delay)
    if (g.result) active = false
  }

  return { prepare, play, update, stop }
}
