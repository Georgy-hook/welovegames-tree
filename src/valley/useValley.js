import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { prefs } from '../prefs.js'
import { usePreference } from '../navigation.js'
import { useClock } from '../Clock.jsx'
import { localMinute, manualMinute, skyState, weathers } from './solar.js'

const savedMinute = () => manualMinute(prefs.getItem('valley-time'))

export function useValley() {
  const [manual, setManual] = useState(savedMinute)
  const [weather, onWeather] = usePreference('valley-weather', weathers)
  // One civil clock for the date, dial and village. It also wakes up after
  // a suspended tab, clock adjustment or a trip through the back-forward cache.
  const now = useClock()
  const automatic = manual === null
  const clockMinute = localMinute(new Date(now))
  const minute = manual ?? clockMinute
  const sky = useMemo(() => skyState(minute, weather), [minute, weather])
  const scene = useMemo(() => ({ ...sky, clockMinute }), [sky, clockMinute])
  const last = useRef(0)
  const timer = useRef()
  const restore = useCallback(() => {
    clearTimeout(timer.current)
    setManual(savedMinute())
  }, [])
  useEffect(() => {
    function sync(event) {
      if (event.key === null || event.key === 'valley-time') restore()
    }
    function resume(event) {
      if (event.persisted) restore()
    }
    window.addEventListener('storage', sync)
    window.addEventListener('pageshow', resume)
    return () => {
      clearTimeout(timer.current)
      window.removeEventListener('storage', sync)
      window.removeEventListener('pageshow', resume)
    }
  }, [restore])

  // While dragging, preview the light at up to 15 Hz. Only the exact
  // release value is saved and shared with other tabs. Cancellation rolls back.
  const onTime = useCallback((value, commit = false) => {
    clearTimeout(timer.current)
    const apply = () => {
      last.current = performance.now()
      setManual(value)
    }
    const delay = 66 - (performance.now() - last.current)
    if (commit) prefs.setItem('valley-time', value === null ? 'auto' : 'manual:' + value)
    if (commit || delay <= 0) apply()
    else timer.current = setTimeout(apply, delay)
  }, [])
  useLayoutEffect(() => {
    window.valleyLight = sky.light
    window.dispatchEvent(new CustomEvent('valley-light', { detail: sky.light }))
  }, [sky])
  return {
    scene,
    theme: (v) => onTime(v ? 720 : 0, true),
    controls: {
      now,
      minute,
      automatic,
      weather,
      onWeather,
      onTime,
      onCancel: restore,
      onAuto: () => onTime(null, true),
    },
  }
}
