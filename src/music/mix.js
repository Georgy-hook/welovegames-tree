import { prefs } from '../prefs.js'

const defaults = { music: 42, effects: 68, ui: 100, tree: 100, arcade: 100, scene: 100 }
const levels = {
  music: 'musicLevel',
  effects: 'effectLevel',
  ui: 'uiLevel',
  tree: 'treeLevel',
  arcade: 'arcadeLevel',
  scene: 'sceneLevel',
}
// Preserve the shop, arcade and winter switches. Muting never overwrites a level.
const switches = { ui: 'uiSounds', tree: 'treeSounds', arcade: 'arcade-sounds', scene: 'sceneSounds' }
export const channels = Object.keys(switches)
export const channelFor = (scope) => (Object.hasOwn(switches, scope) ? scope : 'ui')
const masterSwitch = 'giftSound'
const settings = new Set([masterSwitch, ...Object.values(switches), ...Object.values(levels)])
const listeners = new Set()
const players = new Map()
const buses = new WeakMap()
const accents = new Map()
let mix = readMix()
let ramp

function readMix() {
  const values = { enabled: prefs.getItem(masterSwitch) !== 'off' }
  for (const [name, key] of Object.entries(levels)) {
    if (switches[name] && prefs.getItem(switches[name]) === 'off') {
      values[name] = 0
      continue
    }
    const saved = prefs.getItem(key)
    values[name] =
      /^\d{1,3}$/.test(saved) && Number(saved) > 0 && Number(saved) <= 100
        ? Number(saved)
        : defaults[name]
  }
  return values
}

export const getMix = () => mix

export function subscribeMix(notify) {
  listeners.add(notify)
  return () => listeners.delete(notify)
}

function publish(next) {
  if (Object.keys(next).every((key) => next[key] === mix[key])) return
  mix = { ...mix, ...next }
  for (const channel of accents.keys()) {
    if (!mix.enabled || !mix[channel]) clearAccent(channel)
  }
  updateMusic()
  for (const listener of listeners) listener()
}

export function refreshMix(event) {
  if (event?.key && !settings.has(event.key)) return
  publish(readMix())
}

export function setChannelEnabled(key, on) {
  if (!Object.hasOwn(switches, key)) return
  prefs.setItem(switches[key], on ? 'on' : 'off')
  refreshMix()
}

export function setMix(key, value) {
  if (key === 'enabled') {
    prefs.setItem(masterSwitch, value ? 'on' : 'off')
    publish({ enabled: !!value })
    return
  }
  if (!Object.hasOwn(levels, key) || !Number.isFinite(value)) return
  value = Math.max(key === 'music' ? 1 : 0, Math.min(100, Math.round(value)))
  if (!value) {
    if (key === 'effects') setMix('enabled', false)
    else setChannelEnabled(key, false)
    return
  }
  // Dragging a silent slider up opens just that switch. Avoid synchronous
  // storage reads on each pointer movement.
  prefs.setItem(levels[key], value)
  if (key === 'effects' && !mix.enabled) {
    prefs.setItem(masterSwitch, 'on')
    publish({ effects: value, enabled: true })
  } else {
    if (switches[key] && !mix[key]) prefs.setItem(switches[key], 'on')
    publish({ [key]: value })
  }
}

function createBuses(context) {
  const bus = context.createGain()
  const master = () => (mix.enabled ? mix.effects / 100 : 0)
  bus.gain.value = master()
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
  const inputs = new Map()
  for (const channel of channels) {
    const input = context.createGain()
    input.gain.value = mix[channel] / 100
    input.connect(bus)
    inputs.set(channel, input)
  }
  function smooth(node, level) {
    // While suspended the audio clock is frozen. Apply the level immediately
    // so the first attack after a quiet pause doesn't use an old setting.
    if (context.state === 'suspended') {
      node.gain.cancelScheduledValues(context.currentTime)
      node.gain.value = level
    } else node.gain.setTargetAtTime(level, context.currentTime, 0.008)
  }
  let previous = mix
  const unsubscribe = subscribeMix(() => {
    if (mix.enabled !== previous.enabled || mix.effects !== previous.effects) smooth(bus, master())
    for (const [key, input] of inputs) {
      if (previous[key] !== mix[key]) smooth(input, mix[key] / 100)
    }
    previous = mix
  })
  context.addEventListener?.('statechange', () => {
    if (context.state === 'closed') unsubscribe()
  })
  return inputs
}

export function effectsBus(context, scope = 'ui') {
  if (!buses.has(context)) buses.set(context, createBuses(context))
  return buses.get(context).get(channelFor(scope))
}

// The gramophone and the arcade pause one another. Keep both at the chosen
// level so resuming either one never starts at the browser's full volume.
function target(trim) {
  let strongest = 0
  for (const channel of accents.keys()) strongest = Math.max(strongest, mix[channel] / 100)
  const duck = Math.min(1, (strongest * mix.effects) / defaults.effects)
  return (mix.music / 100) * trim * (1 - 0.41 * duck)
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
      for (const channel of accents.keys()) clearAccent(channel)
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

function clearAccent(channel) {
  clearTimeout(accents.get(channel)?.timer)
  accents.delete(channel)
}

// Only prominent events need space. Follow the loudest active group so
// silencing a scene never cancels a simultaneous prize or softens the music.
export function makeRoom(ms, scope = 'ui') {
  const channel = channelFor(scope)
  if (!mix.enabled || !mix[channel] || !players.size) return
  const end = performance.now() + ms
  if (end <= accents.get(channel)?.end) return
  clearAccent(channel)
  const timer = setTimeout(() => {
    accents.delete(channel)
    updateMusic()
  }, ms)
  accents.set(channel, { end, timer })
  updateMusic()
}
