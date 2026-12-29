import { soundSprite } from './rewardAudio.js'
import { clips } from './fxClips.js'
import { channelFor, channels, getMix, effectsBus, makeRoom, refreshMix, subscribeMix } from './mix.js'

const open = soundSprite('/sounds/winter.mp3', true)
const active = new Set()
const last = new Map()
const variants = { step: ['step', 'step2', 'step3'], rustle: ['rustle', 'rustle2'] }
const rotations = new Map()
const delays = {
  tap: 70,
  tick: 55,
  pad: 42,
  // Memory confirms each reveal once and bounds simultaneous card voices.
  // A hint or the next pair can legitimately arrive within 85 ms.
  'memory-flip': 0,
  'memory-frost': 0,
  // The garland groups an entire cross into at most one attack per direction.
  'lights-on': 0,
  'lights-off': 0,
  turn: 57,
  step: 130,
  meow: 1800,
  coins: 260,
  bell: 260,
  glass: 140,
  porcelain: 105,
  rustle: 125,
  pop: 50,
  land: 120,
  fly: 900,
}
const levels = {
  pad: 0.29,
  turn: 0.44,
  tap: 0.4,
  tick: 0.37,
  page: 0.47,
  card: 0.8,
  switch: 0.41,
  hit: 0.67,
  miss: 0.39,
  light: 0.49,
  pop: 0.52,
  glass: 0.43,
  hang: 0.75,
  pair: 0.57,
  bonus: 0.66,
  win: 0.78,
  lose: 0.62,
  growth: 0.75,
  bell: 0.55,
  eat: 0.55,
  bounce: 0.46,
  combo: 0.62,
  bag: 0.65,
  roll: 0.71,
  fly: 0.61,
  step: 0.84,
  meow: 0.69,
}
const accents = {
  win: 1000,
  jackpot: 1300,
  coins: 680,
  growth: 540,
  hang: 330,
  fly: 600,
  'lights-finale': 1050,
  'match-shower': 540,
}
let unlocked = false
let localUnlocked = false
let warmed = false
let warm = null
let retryAfter = 0

function allowed(scope, local) {
  const mix = getMix()
  return (
    (local ? localUnlocked : unlocked) &&
    mix.enabled &&
    mix[channelFor(scope)] > 0 &&
    globalThis.document &&
    !document.hidden
  )
}

function ready(input) {
  if (performance.now() < retryAfter) return
  const session = open(input)
  if (!session) return
  session.ready.then((buffer) => {
    if (!buffer) retryAfter = performance.now() + 5000
  })
  return session
}

// Optional one-shots never hold the device open during a transfer. Expose
// only decoded samples so a failed load cannot retry on every contact.
export function prepareLocalFx(path, scope, signal) {
  if (!allowed(scope, true) || signal.aborted) return
  const open = soundSprite(path)
  const session = open(false, signal)
  if (!session) return
  session.release()
  return session.ready.then((buffer) => (buffer && !signal.aborted ? open : null))
}

// Never play a delayed click after a slow download or a closed overlay.
export function stopFx(scope) {
  for (const item of active) if (!scope || scope === item.scope) item.stop()
  for (const key of last.keys()) if (!scope || key.startsWith(scope + ':')) last.delete(key)
}

export function playFx(
  name,
  { scope = 'ui', rate = 1, volume = 1, pan = 0, signal, incidental = false, cue, local } = {},
) {
  if (
    (local ? typeof local !== 'function' : !Object.hasOwn(clips, name)) ||
    !allowed(scope, local) ||
    signal?.aborted ||
    volume <= 0
  )
    return
  // A contact can immediately follow a tap on the same glass. Share the
  // sample and mixer controls, but let direct input take priority over it.
  const scheduled = Number.isFinite(cue?.at)
  const key = scope + ':' + name + (scheduled ? ':cue' : incidental ? ':incidental' : '')
  const at = performance.now()
  const expires = scheduled ? Math.min(cue.at + (incidental ? 65 : 100), cue.deadline ?? Infinity) : 0
  if (scheduled && at > expires) return
  if (at - (last.get(key) ?? -Infinity) < (delays[name] ?? 85)) return
  const priority =
    accents[name] || (scheduled && !incidental)
      ? 3
      : scope === 'scene' || incidental
        ? 0
        : ['tap', 'pad', 'tick'].includes(name)
          ? 1
          : 2
  if (active.size >= 6) {
    const old = Array.from(active).find((v) => v.priority < priority)
    if (!old) return
    old.stop()
  }
  const session = local ? local() : ready(clips[name][0] + clips[name][1] <= 0.75)
  if (!session) return
  const { context } = session
  last.set(key, at)
  let node, gain, stereo
  const item = { scope, priority, stop }
  active.add(item)
  const maxDelay = scheduled
    ? expires - at
    : scope === 'scene' || incidental
      ? 115
      : priority === 3
        ? 350
        : 165
  const deadline = setTimeout(stop, maxDelay)
  signal?.addEventListener('abort', stop, { once: true })

  function interrupted() {
    if (context.state !== 'running') stop()
  }
  function dispose() {
    clearTimeout(deadline)
    if (scheduled || local) context.removeEventListener?.('statechange', interrupted)
    active.delete(item)
    signal?.removeEventListener('abort', stop)
    session.release()
  }
  function clean() {
    node?.disconnect()
    gain?.disconnect()
    stereo?.disconnect()
    dispose()
  }
  function stop() {
    if (!active.has(item)) return
    dispose()
    if (!node) return
    try {
      const now = context.currentTime
      if (context.state !== 'running') {
        node.stop()
        clean()
        return
      }
      gain.gain.cancelScheduledValues(now)
      gain.gain.setTargetAtTime(0, now, 0.003)
      node.stop(now + 0.018)
    } catch {
      clean()
    }
  }

  session.ready
    .then((buffer) => {
      if (!active.has(item)) return
      clearTimeout(deadline)
      if (
        !buffer ||
        !allowed(scope, local) ||
        context.state !== 'running' ||
        performance.now() - at > maxDelay
      )
        return stop()
      const choices = variants[name]
      let id = name
      if (choices) {
        const index = (rotations.get(name) ?? 0) % choices.length
        id = choices[index]
        rotations.set(name, index + 1)
      }
      const [offset, length] = local ? [0, buffer.duration] : clips[id]
      node = context.createBufferSource()
      gain = context.createGain()
      node.buffer = buffer
      node.playbackRate.value = Math.min(1.7, Math.max(0.63, rate))
      const bus = effectsBus(context, scope)
      // Set future attacks on the device clock before a busy frame can
      // block the JS thread. Never queue a new effect on a paused tab.
      // Relative accents follow an immediate sound on the very same output.
      // Compensating only the second attack would collapse the pair on Bluetooth.
      const latency = scheduled && !cue.relative ? Math.min(0.06, context.outputLatency || 0) : 0
      const delay = scheduled ? Math.max(0, (cue.at - performance.now()) / 1000 - latency) : 0
      const start = context.currentTime + delay
      const end = start + length / node.playbackRate.value
      gain.gain.value = (levels[name] ?? 0.69) * Math.min(volume, 1.3)
      gain.gain.setTargetAtTime(0, end - Math.min(0.016, length * 0.15), 0.003)
      node.connect(gain)
      if (pan && context.createStereoPanner) {
        stereo = context.createStereoPanner()
        stereo.pan.value = Math.max(-0.8, Math.min(0.8, pan))
        gain.connect(stereo)
        stereo.connect(bus)
      } else gain.connect(bus)
      node.onended = clean
      if (scheduled || local) context.addEventListener?.('statechange', interrupted)
      node.start(start, offset, length)
      if (accents[name]) makeRoom(accents[name], scope)
    })
    .catch(clean)
  return true
}

// A browser may unlock only on release (touch) or on keydown. Warm the one
// small bank on a real gesture, never on a background scene or on page load.
export function listenForEffects() {
  function unlock(e) {
    if (e.repeat || document.hidden || !getMix().enabled || (!e.isTrusted && e.type)) return
    if (e.target?.closest?.('textarea,input:not([type="range"]),[contenteditable=true]')) return
    // Local sounds resume the device on demand, even if the winter bank
    // failed offline. A figurine tap alone need not fetch that bank.
    localUnlocked = true
    if (e.target?.closest?.('.figure-field [data-figure]')) return
    // Before the first successful resume, a touch release must still be able
    // to unblock a pending touchstart. Later idle suspensions are intentional.
    if (warmed && warm && ['running', 'suspended'].includes(warm.context.state)) return
    unlocked = true
    const s = ready()
    if (!s) {
      unlocked = false
      return
    }
    warm = s
    warmed = false
    const timer = setTimeout(s.release, 1500)
    s.ready.then((buffer) => {
      clearTimeout(timer)
      if (warm === s) {
        warmed = !!buffer && s.context.state === 'running'
        unlocked = warmed
      }
      s.release()
    })
  }
  function visibility() {
    if (document.hidden) stopFx()
  }
  function leave() {
    stopFx()
  }
  let previous = getMix()
  const unsubscribe = subscribeMix(() => {
    const next = getMix()
    if (previous.enabled && !next.enabled) stopFx()
    else {
      for (const key of channels) {
        if (previous[key] && !next[key]) {
          stopFx(key)
          if (key === 'ui') stopFx('reward')
        }
      }
    }
    if (
      !previous.enabled &&
      next.enabled &&
      !document.hidden &&
      document.hasFocus() &&
      window.navigator?.userActivation?.isActive !== false
    ) {
      unlock({})
      playFx('switch')
    }
    previous = next
  })
  const gestures = ['keydown', 'pointerdown', 'pointerup', 'click']
  for (const name of gestures) window.addEventListener(name, unlock, true)
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('pagehide', leave)
  window.addEventListener('storage', refreshMix)
  return () => {
    for (const name of gestures) window.removeEventListener(name, unlock, true)
    window.removeEventListener('pagehide', leave)
    window.removeEventListener('storage', refreshMix)
    document.removeEventListener('visibilitychange', visibility)
    unsubscribe()
    warm?.release()
    warm = null
    warmed = false
    unlocked = false
    localUnlocked = false
    stopFx()
  }
}
