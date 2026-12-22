// scripts/parcel_audio.py packs five 1.5 s slots into a single stereo file.
// Keep 100 ms of silence between cues, even on decoders with MP3 padding.
const slot = { common: 1, rare: 2, epic: 3, legendary: 4 }
const reveal = 1.11

async function load(context) {
  const response = await fetch('/sounds/gifts.mp3', { signal: AbortSignal.timeout?.(10000) })
  if (!response.ok) throw new Error('Gift sounds unavailable')
  return context.decodeAudioData(await response.arrayBuffer())
}

// Unlock audio on the original user gesture. Only a confirmed prize starts
// playback, on the very same clock as its 3D or fallback animation.
export function createGiftSounds() {
  let context, buffer, pending, active, idle

  function rest() {
    clearTimeout(idle)
    if (context?.state === 'running') context.suspend().catch(() => {})
  }

  function stop() {
    // Close, visibility and unmount can all arrive in the same frame.
    // Leave the short fade running, and retire the previous watchdog.
    if (!active && !pending) return
    clearTimeout(idle)
    pending = null
    if (!active) return rest()
    const { level, voices } = active
    active = null
    const now = context.currentTime
    level.gain.cancelScheduledValues(now)
    level.gain.setTargetAtTime(0, now, 0.003)
    for (const voice of voices) voice.stop(now + 0.016)
    idle = setTimeout(rest, 50)
  }

  function prepare() {
    const Audio = window.AudioContext || window.webkitAudioContext
    if (!Audio || document.hidden) return
    if (active) stop()
    clearTimeout(idle)
    try {
      if (!context || context.state === 'closed') context = new Audio({ latencyHint: 'interactive' })
      buffer ??= load(context).catch(() => {
        buffer = null
        return null
      })
      pending = Promise.all([buffer, context.resume()]).then(
        ([sound]) => sound,
        () => null,
      )
      // There may be no reveal at all (network error or leaving the shop).
      idle = setTimeout(stop, 15000)
    } catch {
      stop()
    }
  }

  function play(tier, start, instant = false) {
    if (!pending || document.hidden) return stop()
    const request = pending
    request
      .then((sound) => {
        if (request !== pending) return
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
        level.connect(context.destination)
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
