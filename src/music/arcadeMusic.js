import { prefs } from '../prefs.js'
import { mixMusic } from './mix.js'

export const arcadeTracks = ['memory', 'snow', 'snake', 'match', 'lights', 'catch']
const preference = 'arcade-music'

// One streaming element at a time. Never attach a source before the player
// chooses a game with music enabled. The host owns the separate tree player.
export function createArcadeMusic({
  host = () => {},
  notify = () => {},
  storage = prefs,
  positions = new Map(),
  available = arcadeTracks,
  createAudio = () => new Audio(),
  hidden = () => document.hidden,
} = {}) {
  let enabled = storage.getItem(preference) === 'on'
  let status = enabled ? 'ready' : 'off'
  let kind, name, audio, timer, unmix
  let reserved = false
  let resumeOnShow = false
  let attempt = 0

  function report(next) {
    if (status === next) return
    status = next
    notify(status)
  }

  function invalidate() {
    clearTimeout(timer)
    attempt++
  }

  function detach() {
    invalidate()
    resumeOnShow = false
    if (!audio) return
    unmix?.()
    const old = audio
    audio = null
    if (old.readyState >= 1 && Number.isFinite(old.currentTime)) positions.set(kind, old.currentTime)
    old.onerror = old.onplay = old.onpause = old.onwaiting = old.onplaying = old.onloadedmetadata = null
    old.pause()
    old.removeAttribute('src')
    old.load()
  }

  function release() {
    detach()
    if (reserved) host(null)
    reserved = false
  }

  function fail() {
    release()
    report('error')
  }

  function connect() {
    const player = (audio = createAudio())
    player.loop = true
    player.preload = 'none'
    unmix = mixMusic(player, 0.9)
    player.onloadedmetadata = () => {
      const at = positions.get(kind)
      if (audio !== player || !at || at >= player.duration) return
      try {
        player.currentTime = at
      } catch {
        // A server without range support can still play from the beginning.
      }
    }
    player.onerror = () => {
      if (audio === player && player.error) fail()
    }
    player.onplay = () => {
      if (audio !== player || hidden()) player.pause()
    }
    player.onpause = () => {
      if (audio !== player || hidden() || !player.paused || player.error) return
      // An OS or headset pause should not wake the tree player.
      invalidate()
      report('paused')
    }
    player.onwaiting = () => {
      if (audio !== player || player.paused || hidden() || status === 'loading') return
      report('loading')
      timer = setTimeout(fail, 15000)
    }
    player.onplaying = () => {
      if (audio !== player || player.paused || hidden()) return
      clearTimeout(timer)
      report('playing')
    }
    player.src = '/music/arcade/' + kind + '.mp3'
  }

  async function start() {
    if (!enabled || !kind) return
    if (!available.includes(kind)) {
      release()
      return report('unavailable')
    }
    if (hidden()) {
      resumeOnShow = true
      return report('paused')
    }
    resumeOnShow = false
    invalidate()
    const token = attempt
    try {
      if (!audio) connect()
      reserved = true
      host(name)
      report('loading')
      timer = setTimeout(fail, 15000)
      await audio.play()
    } catch {
      // A late rejection from a replaced source or hidden tab is harmless.
      if (attempt === token) fail()
    }
  }

  function enter(game, label) {
    if (game === kind && (status === 'playing' || status === 'loading')) return
    if (game !== kind) detach()
    kind = game
    name = label || game
    start()
  }

  function toggle() {
    // Failed starts (including autoplay refusal) need a fresh gesture.
    if (status !== 'error') enabled = !enabled
    storage.setItem(preference, enabled ? 'on' : 'off')
    if (!enabled) release()
    report(enabled ? 'ready' : 'off')
    if (enabled && kind) start()
  }

  function visibility() {
    if (hidden()) {
      if (!audio || status === 'paused') return
      resumeOnShow = true
      invalidate()
      audio.pause()
      report('paused')
    } else if (resumeOnShow) start()
  }

  function leave() {
    release()
    kind = name = null
    report(enabled ? 'ready' : 'off')
  }

  return { enter, toggle, visibility, leave, getStatus: () => status }
}
