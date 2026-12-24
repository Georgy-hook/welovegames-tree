import { prefs } from '../prefs.js'

const levels = { music: 42, effects: 68 }
const keys = { enabled: 'giftSound', scenes: 'sceneSounds', music: 'musicLevel', effects: 'effectLevel' }
const listeners = new Set()
const players = new Map()
const buses = new WeakMap()
let mix = readMix()
let duckUntil = 0
let duckTimer, ramp

function readMix() {
  const values = {}
  for (const [name, key] of Object.entries(keys)) {
    const saved = prefs.getItem(key)
    values[name] =
      name in levels
        ? saved && /^\d{1,3}$/.test(saved) && Number(saved) > 0 && Number(saved) <= 100
          ? Number(saved)
          : levels[name]
        : saved !== 'off'
  }
  return values
}

export const getMix = () => mix

export function subscribeMix(notify) {
  listeners.add(notify)
  return () => listeners.delete(notify)
}

export function refreshMix(event) {
  if (event?.key && !Object.values(keys).includes(event.key)) return
  const next = readMix()
  if (Object.keys(next).every((key) => next[key] === mix[key])) return
  mix = next
  if (!mix.enabled) {
    clearTimeout(duckTimer)
    duckUntil = 0
  }
  updateMusic()
  for (const listener of listeners) listener()
}

export function setMix(key, value) {
  if (!Object.hasOwn(keys, key)) return
  if (key in levels) {
    if (!Number.isFinite(value)) return
    value = Math.max(key === 'music' ? 1 : 0, Math.min(100, Math.round(value)))
    // Dragging a silent effects slider up should be audible immediately.
    if (key === 'effects') {
      if (value) prefs.setItem(keys.enabled, 'on')
      else {
        prefs.setItem(keys.enabled, 'off')
        refreshMix()
        return
      }
    }
  } else {
    value = value ? 'on' : 'off'
  }
  prefs.setItem(keys[key], value)
  refreshMix()
}

export function effectsBus(context) {
  if (buses.has(context)) return buses.get(context)
  const bus = context.createGain()
  const level = () => (mix.enabled ? mix.effects / 100 : 0)
  bus.gain.value = level()
  // Protect simultaneous glass, coins, footsteps and box transients. Avoid
  // compressing ordinary single clicks or routing music through this bus.
  if (context.createDynamicsCompressor) {
    const limiter = context.createDynamicsCompressor()
    limiter.threshold.value = -6
    limiter.knee.value = 3
    limiter.ratio.value = 12
    limiter.attack.value = 0.002
    limiter.release.value = 0.12
    bus.connect(limiter)
    limiter.connect(context.destination)
  } else bus.connect(context.destination)
  buses.set(context, bus)
  const unsubscribe = subscribeMix(() => {
    bus.gain.setTargetAtTime(level(), context.currentTime, 0.008)
  })
  context.addEventListener?.('statechange', () => {
    if (context.state === 'closed') unsubscribe()
  })
  return bus
}

// The gramophone and the arcade pause one another. Keep both at the chosen
// level so resuming either one never starts at the browser's full volume.
function target(trim) {
  return (mix.music / 100) * trim * (duckUntil > performance.now() ? 0.59 : 1)
}

function applyVolume(player, value) {
  try {
    player.volume = value
  } catch {
    // Hardware-only media volume controls should never break play or pause.
  }
}

export function mixMusic(player, trim = 1) {
  players.set(player, trim)
  applyVolume(player, target(trim))
  return () => {
    players.delete(player)
    if (!players.size) {
      clearTimeout(ramp)
      ramp = null
      clearTimeout(duckTimer)
      duckUntil = 0
    }
  }
}

function updateMusic() {
  if (ramp != null || !players.size) return
  let moving = false
  for (const [player, trim] of players) {
    const goal = target(trim)
    const old = player.volume
    const next = (goal < old ? 0.48 : 0.19) * (goal - old)
    const done = player.paused || Math.abs(goal - old) < 0.003
    applyVolume(player, done ? goal : old + next)
    // Some mobile browsers reserve the audio level for hardware buttons.
    moving ||= !done && player.volume !== old
  }
  if (moving)
    ramp = setTimeout(() => {
      ramp = null
      updateMusic()
    }, 22)
}

// Only prominent events need space. UI ticks and repeated movement must
// never pump the music. Overlaps extend one envelope, never multiply gains.
export function makeRoom(ms) {
  if (!mix.enabled || !players.size) return
  const end = performance.now() + ms
  if (end <= duckUntil) return
  duckUntil = end
  clearTimeout(duckTimer)
  duckTimer = setTimeout(() => {
    duckUntil = 0
    updateMusic()
  }, ms)
  updateMusic()
}
