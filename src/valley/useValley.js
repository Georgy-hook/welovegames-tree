import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { prefs } from '../prefs.js'
import { usePreference } from '../navigation.js'
import { localMinute, readMinute, skyState, weathers } from './solar.js'

const savedMinute = () => {
  const saved = prefs.getItem('valley-time')
  if (saved != null) return readMinute(saved)
  // Respect deliberate day/night choices in existing accounts.
  const legacy = prefs.getItem('theme')
  return legacy === 'day' ? 720 : legacy === 'night' ? 0 : null
}

export function useValley() {
  const [manual, setManual] = useState(savedMinute)
  const [current, tick] = useState(() => localMinute())
  const [weather, onWeather] = usePreference('valley-weather', weathers)
  const automatic = manual === null
  useEffect(() => {
    function sync(e) {
      if (e.key === 'valley-time' || e.key === null || e.key === 'theme') setManual(savedMinute())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  useEffect(() => {
    if (!automatic) return
    let timer
    function sync() {
      clearTimeout(timer)
      if (document.hidden) return
      const now = new Date()
      tick(localMinute(now))
      timer = setTimeout(sync, 60010 - (now.getTime() % 60000))
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('focus', sync)
    window.addEventListener('pageshow', sync)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('focus', sync)
      window.removeEventListener('pageshow', sync)
    }
  }, [automatic])
  const minute = manual ?? current
  const scene = useMemo(() => skyState(minute, weather), [minute, weather])
  const last = useRef(0)
  const timer = useRef()
  const pending = useRef()
  const flush = useCallback(() => {
    clearTimeout(timer.current)
    if (pending.current === undefined) return
    const n = pending.current
    pending.current = undefined
    last.current = performance.now()
    prefs.setItem('valley-time', n ?? 'auto')
    setManual(n)
    if (n === null) tick(localMinute())
  }, [])
  useEffect(() => {
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      clearTimeout(timer.current)
    }
  }, [flush])
  const onTime = useCallback(
    (value, immediate = false) => {
      pending.current = value
      const delay = 66 - (performance.now() - last.current)
      if (immediate || delay <= 0) flush()
      else {
        clearTimeout(timer.current)
        timer.current = setTimeout(flush, delay)
      }
    },
    [flush],
  )
  useLayoutEffect(() => {
    window.valleyLight = scene.light
    window.dispatchEvent(new CustomEvent('valley-light', { detail: scene.light }))
  }, [scene])
  useEffect(() => {
    const theme = scene.day ? 'day' : 'night'
    if (prefs.getItem('theme') !== theme) prefs.setItem('theme', theme)
    if (prefs.getItem('valley-time') === null) prefs.setItem('valley-time', manual ?? 'auto')
  }, [scene.day, manual])
  return {
    scene,
    theme: (v) => onTime(v ? 720 : 0, true),
    controls: { minute, automatic, weather, onWeather, onTime, onAuto: () => onTime(null, true) },
  }
}
