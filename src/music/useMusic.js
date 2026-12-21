import { useEffect, useRef, useState } from 'react'

const silent = { on: false, loading: false, error: false }

// One player for the lifetime of the screen. Neither the file nor an audio
// device is requested until the player explicitly switches the music on.
export function useMusic() {
  const [state, setState] = useState(silent)
  const controls = useRef(null)

  useEffect(() => {
    let audio
    let requested = false
    let attempt = 0

    function stop() {
      ++attempt
      requested = false
      audio?.pause()
      setState(silent)
    }

    function release() {
      if (!audio) return
      audio.onerror = audio.onpause = audio.onplaying = null
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      audio = null
    }

    function failed(id) {
      if (id !== attempt || !requested) return
      stop()
      release()
      setState({ ...silent, error: true })
    }

    async function play() {
      if (document.hidden || !requested) return
      const id = ++attempt
      setState({ on: true, loading: true, error: false })
      try {
        // A request cancelled with pause() may still fail while we are off.
        if (audio?.error) release()
        if (!audio) {
          audio = new Audio()
          audio.loop = true
          audio.onerror = () => failed(attempt)
          // Keep the control in sync with OS media keys and headset interruptions.
          audio.onpause = () => {
            if (requested && !document.hidden && audio.paused && !audio.error) stop()
          }
          audio.onplaying = () => {
            if (document.hidden) audio.pause()
            else if (!requested && !audio.paused) {
              requested = true
              setState({ on: true, loading: false, error: false })
            }
          }
          audio.src = '/music/first-snow.mp3'
        }
        await audio.play()
        // A previous play promise can finish after a pause or a newer tap.
        if (id === attempt) setState({ on: true, loading: false, error: false })
      } catch {
        failed(id)
      }
    }

    function visibility() {
      if (!requested) return
      if (document.hidden) {
        ++attempt
        audio?.pause()
      } else play()
    }

    controls.current = () => {
      if (requested) stop()
      else {
        requested = true
        play()
      }
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', stop)
    return () => {
      ++attempt
      requested = false
      controls.current = null
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', stop)
      release()
    }
  }, [])

  return { ...state, toggle: () => controls.current?.() }
}
