import { effectsBus, makeRoom } from './mix.js'
import { soundSprite } from './rewardAudio'

// scripts/parcel_audio.py packs five 1.5 s slots into a single stereo file.
// Keep 100 ms of silence between cues, even on decoders with MP3 padding.
const slot = { common: 1, rare: 2, epic: 3, legendary: 4 }
const reveal = 1.11

const open = soundSprite('/sounds/gifts.mp3')

// Unlock audio on the original user gesture. Only a confirmed prize starts
// playback, on the very same clock as its 3D or fallback animation.
export function createGiftSounds() {
  let session, pending, active, idle

  function rest() {
    clearTimeout(idle)
    session?.release()
    session = null
  }

  function stop() {
    // Close, visibility and unmount can all arrive in the same frame.
    // Leave the short fade running, and retire the previous watchdog.
    if (!active && !pending) return
    clearTimeout(idle)
    pending = null
    if (!active) return rest()
    const { context } = session
    const { level, voices } = active
    active = null
    const now = context.currentTime
    level.gain.cancelScheduledValues(now)
    level.gain.setTargetAtTime(0, now, 0.003)
    for (const voice of voices) voice.stop(now + 0.016)
    rest()
  }

  function prepare() {
    stop()
    session = open()
    if (!session) return
    pending = session.ready
    // There may be no reveal at all (network error or leaving the shop).
    idle = setTimeout(stop, 15000)
  }

  function play(tier, start, instant = false) {
    if (!pending || document.hidden) return stop()
    const request = pending
    request
      .then((sound) => {
        if (request !== pending) return
        const { context } = session
        if (!sound || document.hidden || context.state !== 'running') return stop()
        pending = null
        clearTimeout(idle)
        const elapsed = (performance.now() - start) / 1000
        // Never replay the landing out of sync when the first download is slow.
        if (elapsed > (instant ? 0.3 : reveal + 0.15)) return rest()
        // Account for the device's output queue without cutting off the swoop
        // on a Bluetooth route that reports a very long delay.
        const late = instant ? 0 : elapsed + Math.min(0.06, context.outputLatency || 0)
        const now = context.currentTime
        const level = context.createGain()
        // A late start can land in the middle of a waveform.
        level.gain.setValueAtTime(0, now)
        level.gain.linearRampToValueAtTime(0.72, now + 0.004)
        level.connect(effectsBus(context))
        makeRoom(instant ? 880 : 1850)
        const voices = new Set()
        active = { level, voices }
        function cue(index, at) {
          const offset = Math.max(0, late - at)
          const voice = context.createBufferSource()
          voice.buffer = sound
          voice.connect(level)
          voices.add(voice)
          voice.onended = () => {
            voice.disconnect()
            voices.delete(voice)
            if (voices.size) return
            level.disconnect()
            if (active?.voices === voices) {
              active = null
              rest()
            }
          }
          voice.start(now + Math.max(0, at - late), index * 1.5 + offset, 1.4 - offset)
        }
        if (!instant) cue(0, 0)
        cue(slot[tier] || slot.common, instant ? 0 : reveal)
      })
      .catch(stop)
  }

  return { prepare, play, stop }
}
