import { useEffect, useRef, useState } from 'react'
import { shuffleQueue } from './shuffle.js'
import { tracks } from './tracks.js'

const silent = { on: false, loading: false, error: false, track: null }

// Reuse the element unlocked by the first gesture, including across retries.
// A new source or a pause invalidates any older outstanding play() promise.
export function useMusic(t) {
  const [state, setState] = useState(silent)
  const controls = useRef(null)
  const audioRef = useRef(null)
  const current = state.error ? null : state.track
  const title = current && (t ? t(current.ru, current.en) : current.ru + ' / ' + current.en)
  useEffect(() => {
    if (!title || !navigator.mediaSession || typeof MediaMetadata === 'undefined') return
    const metadata = new MediaMetadata({ title, artist: 'WELOVEYOLKI', album: 'WELOVEGAMES' })
    navigator.mediaSession.metadata = metadata
    return () => {
      if (navigator.mediaSession.metadata === metadata) navigator.mediaSession.metadata = null
    }
  }, [title])

  useEffect(() => {
    const take = shuffleQueue(tracks)
    const failed = new Set()
    let audio,
      track = null,
      requested = false,
      attempt = 0,
      timer
    let mediaSession

    function invalidate() {
      clearTimeout(timer)
      ++attempt
    }
    function stop(error = false) {
      invalidate()
      requested = false
      audio?.pause()
      setState({ ...silent, track, error })
    }
    function skipFailed() {
      if (!requested) return
      failed.add(track)
      if (failed.size === tracks.length) {
        stop(true)
        return
      }
      play(true)
    }
    function waiting() {
      if (!requested || document.hidden) return
      clearTimeout(timer)
      timer = setTimeout(skipFailed, 15000)
    }
    function playing() {
      if (audio.paused) return
      if (document.hidden) return audio.pause()
      clearTimeout(timer)
      requested = true
      setState({ on: true, loading: false, error: false, track })
    }
    function next() {
      if (requested) play(true)
    }
    function connect() {
      audio = new Audio()
      audioRef.current = audio
      audio.onerror = () => {
        if (audio.error) skipFailed()
      }
      audio.onpause = () => {
        // At natural completion the browser queues pause before ended.
        if (requested && !document.hidden && audio.paused && !audio.error && !audio.ended) stop()
      }
      audio.onended = () => {
        if (audio.ended) next()
      }
      audio.onplaying = playing
      audio.onwaiting = waiting
      audio.ontimeupdate = () => {
        // A corrupt file can fire playing just before a decode error.
        if (audio.currentTime > 0.25 && !audio.error) failed.clear()
      }
      // Native play/pause events also cover headset and operating-system controls.
      try {
        navigator.mediaSession?.setActionHandler('nexttrack', next)
        mediaSession = navigator.mediaSession
      } catch {
        // The browser may expose Media Session without supporting nexttrack.
      }
    }
    async function play(advance = false) {
      invalidate()
      const id = attempt
      const retry = failed.size === tracks.length
      if (retry) failed.clear()
      if (advance || !track) track = take(failed)
      if (!track) return stop(true)
      setState({ on: true, loading: true, error: false, track })
      if (document.hidden) return
      try {
        if (!audio) connect()
        const src = '/music/' + track.id + '.mp3'
        if (retry || audio.getAttribute('src') !== src || audio.error || audio.ended) audio.src = src
        waiting()
        await audio.play()
      } catch (error) {
        if (id !== attempt) return
        if (!audio || error?.name === 'NotAllowedError') stop(true)
        else if (error?.name === 'AbortError') stop()
        else skipFailed()
      }
    }

    function visibility() {
      if (!requested) return
      if (document.hidden) {
        invalidate()
        audio?.pause()
      } else if (!audio || audio.paused) play()
    }
    function leave() {
      stop()
    }
    function toggle() {
      if (requested) return stop()
      requested = true
      play()
    }
    function select(song) {
      if (!song) return
      if (song === track) return toggle()
      const chosen = take.select(song)
      if (!chosen) return
      track = chosen
      requested = true
      play()
    }
    controls.current = {
      toggle,
      select,
      next() {
        requested = true
        play(true)
      },
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', leave)
    return () => {
      invalidate()
      requested = false
      controls.current = null
      audioRef.current = null
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', leave)
      mediaSession?.setActionHandler('nexttrack', null)
      if (!audio) return
      audio.onerror = audio.onpause = audio.onplaying = audio.onended = null
      audio.onwaiting = audio.ontimeupdate = null
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
  }, [])

  return {
    ...state,
    audioRef,
    toggle: () => controls.current?.toggle(),
    next: () => controls.current?.next(),
    select: (track) => controls.current?.select(track),
  }
}
