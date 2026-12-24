import { openChimes } from '../music/rewardAudio.js'
import { arcadeCue } from './arcadeCues.js'

export function createArcadeSounds() {
  let session, expiry

  // Touch steering can begin with pointermove while the OS still requires
  // a gesture. A pointer release or key can unblock the same context.
  function retry(event) {
    const context = session?.context
    if (!context || session.finished || document.hidden || event.repeat || context.state === 'running')
      return
    context.resume().catch(() => {})
  }

  function stop() {
    const audio = session
    if (!audio) return
    session = null
    window.removeEventListener?.('pointerup', retry)
    window.removeEventListener?.('keydown', retry)
    clearTimeout(expiry)
    try {
      audio.fade?.()
    } catch {
      // The OS may have interrupted the output.
    }
    audio.release()
  }

  // Only a gesture may open the output. Drop events while loading instead
  // of replaying them out of time when the browser finally unlocks audio.
  function prepare() {
    stop()
    if (typeof window === 'undefined') return
    const audio = openChimes()
    if (!audio) return
    session = audio
    audio.next = 0
    window.addEventListener?.('pointerup', retry)
    window.addEventListener?.('keydown', retry)
    // Covers loading plus the longest round, even if no result ever arrives.
    expiry = setTimeout(stop, 125000)
    audio.ready.then((buffer) => {
      if (session !== audio) return
      if (!buffer || document.hidden || audio.context.state === 'closed') return stop()
      audio.buffer = buffer
    })
  }

  function play(audio, cue, final) {
    const { context } = audio
    const now = context.currentTime
    if (!final && now < audio.next) return
    // The result takes priority, with a tiny fade to retire the previous note.
    const start = now + (audio.fade ? 0.02 : 0)
    audio.fade?.()
    const end = start + cue.length
    audio.next = end + 0.06
    const source = context.createBufferSource()
    const level = context.createGain()
    const gain = level.gain
    source.buffer = audio.buffer
    source.playbackRate.value = cue.rate
    gain.value = 0
    gain.setTargetAtTime(cue.volume, start, 0.001)
    const tail = Math.min(0.13, cue.length * 0.55)
    gain.setTargetAtTime(0, end - tail, tail / 7)
    source.connect(level)
    level.connect(context.destination)

    function fade() {
      if (context.state !== 'running') {
        level.disconnect()
        source.stop()
        return
      }
      const t = context.currentTime
      gain.cancelScheduledValues(t)
      gain.setTargetAtTime(0, t, 0.003)
      source.stop(t + 0.02)
    }
    audio.fade = fade
    source.onended = () => {
      source.disconnect()
      level.disconnect()
      if (audio.fade !== fade) return
      audio.fade = null
      if (final && session === audio) stop()
    }
    source.start(start, cue.offset)
    source.stop(end)
  }

  function update(previous, g) {
    const audio = session
    if (!audio || audio.finished) return
    if (document.hidden) return stop()
    const cue = arcadeCue(previous, g)
    if (!cue || !audio.buffer || audio.context.state !== 'running') {
      if (g.result) stop()
      return
    }
    if (g.result) {
      audio.finished = true
      clearTimeout(expiry)
      expiry = setTimeout(stop, 2000) // also release if "ended" stalls on interruption
    }
    try {
      play(audio, cue, audio.finished)
    } catch {
      stop()
    }
  }

  return { prepare, update, stop }
}
