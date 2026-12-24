import { effectsBus, makeRoom } from './mix.js'
import { playFx } from './effects.js'
import { openChimes as open } from './rewardAudio.js'

// See scripts/ticket_audio.py. The foil has a 100 ms guard on each side,
// then three half-second slots for the seals and four for the outcomes.
const endings = ['coins', 'gift', 'jackpot', 'miss']
const lift = 0.72 // The prize starts to rise after the ticket folds away.

export function createLotterySounds() {
  let enabled = false
  let session, idle, friction, rewardTimer, reward
  let lastStroke = 0,
    nextNote = 0

  function stop() {
    clearTimeout(idle)
    clearTimeout(rewardTimer)
    reward?.abort()
    const audio = session
    if (!audio) return
    session = friction = null
    nextNote = lastStroke = 0
    const now = audio.context.currentTime
    if (audio.bus) {
      audio.bus.gain.setTargetAtTime(0, now, 0.003)
      for (const voice of audio.voices) voice.stop(now + 0.02)
      if (!audio.voices.size) audio.bus.disconnect()
    }
    audio.release()
  }

  function expire(ms = 12000) {
    clearTimeout(idle)
    idle = setTimeout(stop, ms)
  }

  // Warm up on entry and renew on a fresh gesture after a long pause.
  function prepare() {
    if (!enabled || document.hidden) return
    if (session?.context.state === 'running') return expire()
    if (session) stop()
    const audio = open()
    if (!audio) return
    session = audio
    expire()
    audio.ready
      .then((buffer) => {
        if (session !== audio) return
        if (!buffer || document.hidden || audio.context.state !== 'running') return stop()
        audio.buffer = buffer
        audio.voices = new Set()
        audio.bus = audio.context.createGain()
        audio.bus.gain.value = 0.72
        audio.bus.connect(effectsBus(audio.context))
      })
      .catch(() => {
        if (session === audio) stop()
      })
  }

  function source(audio, gain) {
    const node = audio.context.createBufferSource()
    node.buffer = audio.buffer
    node.connect(gain || audio.bus)
    audio.voices.add(node)
    node.onended = () => {
      audio.voices.delete(node)
      node.disconnect()
      gain?.disconnect()
      if (friction?.node === node) friction = null
      if (audio !== session && !audio.voices.size) audio.bus.disconnect()
    }
    return node
  }

  function pressCoin() {
    prepare()
    // Holding the last seal defers the draw. Only idle between gestures.
    clearTimeout(idle)
  }

  function liftCoin() {
    if (session) expire()
    lastStroke = 0
    if (!friction) return
    const { node, gain, start } = friction
    friction = null
    // Keep the short attack audible even on a single-frame flick.
    const liftAt = Math.max(node.context.currentTime, start + 0.022)
    gain.cancelScheduledValues(liftAt)
    gain.setTargetAtTime(0, liftAt, 0.005)
    node.stop(liftAt + 0.03)
  }

  // One moving voice, driven by newly removed foil per frame. Schedule the
  // fade on the audio thread so even a stalled frame cannot leave it buzzing.
  function rub(area) {
    // Ignore the few anti-aliased edge pixels lost by tracing the same line.
    if (!session?.buffer || document.hidden || area <= 0.002) return
    const { context, bus } = session
    const now = context.currentTime
    const dt = lastStroke ? Math.max(0.01, Math.min(0.05, now - lastStroke)) : 0.017
    const speed = Math.min(1, area / (dt * 3.5))
    lastStroke = now
    if (!friction || now > friction.until) {
      const level = context.createGain()
      level.gain.value = 0
      level.connect(bus)
      const node = source(session, level)
      node.loop = true
      node.loopStart = 0.1
      node.loopEnd = 1.1
      node.start(now, 0.1 + (now % 1))
      friction = { node, gain: level.gain, start: now }
    }
    const { node, gain } = friction
    node.playbackRate.setTargetAtTime(0.82 + 0.38 * speed, now, 0.018)
    gain.cancelScheduledValues(now)
    gain.setTargetAtTime(0.22 + 0.48 * Math.sqrt(speed), now, 0.008)
    gain.setTargetAtTime(0, now + 0.04, 0.016)
    friction.until = now + 0.14
    node.stop(friction.until)
  }

  function cue(offset, duration, delay = 0) {
    const audio = session
    if (!audio || document.hidden) return
    const started = performance.now()
    audio.ready
      .then(() => {
        if (audio !== session || !audio.buffer || document.hidden) return
        const { context } = audio
        const elapsed = (performance.now() - started) / 1000
        // Don't replay actions that happened while a slow asset was loading.
        if (context.state !== 'running' || elapsed > delay + 0.18) return
        let when =
          context.currentTime + Math.max(0, delay - elapsed - Math.min(0.06, context.outputLatency || 0))
        if (duration < 1) {
          // A wide swipe can uncover several icons in one frame.
          when = Math.max(when, nextNote)
          nextNote = when + 0.115
        }
        source(audio).start(when, offset, duration)
      })
      .catch(() => {
        if (session === audio) stop()
      })
  }

  function seal(order) {
    cue(1.25 + 0.5 * order, 0.46)
  }

  function reveal(result, animated, seen) {
    if (!session) return
    liftCoin()
    if (animated) {
      for (let i = seen; i < 3; i++) seal(i)
    }
    const kind = result.kind === 'gift' && !result.item ? 'coins' : result.kind
    const index = endings.indexOf(kind)
    if (index >= 0) {
      cue(2.75 + index * 1.75, 1.7, animated ? lift : 0)
      const at = performance.now() + (animated ? lift * 1000 : 0)
      reward = new AbortController()
      rewardTimer = setTimeout(
        () => {
          if (document.hidden || performance.now() - at > 120 || !enabled) return
          makeRoom(kind === 'jackpot' ? 1400 : 850)
          if (kind !== 'miss')
            playFx(kind === 'gift' ? 'sparkle' : kind, {
              scope: 'reward',
              volume: 0.68,
              signal: reward.signal,
            })
        },
        animated ? lift * 1000 : 0,
      )
    }
    expire(2800)
  }

  return {
    enable(on) {
      enabled = on
      if (!on) stop()
    },
    prepare,
    pressCoin,
    rub,
    liftCoin,
    seal,
    reveal,
    stop,
  }
}
