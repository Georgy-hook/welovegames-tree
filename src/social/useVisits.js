import { useEffect, useMemo, useReducer, useRef } from 'react'
import { readVisits, recentVisits, rememberVisit, visitKey } from './visits.js'

export function useVisits(owner, guest, players) {
  const [version, reload] = useReducer((n) => n + 1, 0)
  // Live refreshes advance the stored snapshot without re-rendering the app.
  // Re-read it when leaving, before comparing the now inactive guest.
  const rows = useMemo(() => readVisits(owner), [owner, version, guest?.id])
  const current = useRef(null)
  useEffect(() => {
    if (!owner) return
    function sync(event) {
      if (!event.key || event.key === visitKey(owner)) reload()
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [owner])
  useEffect(() => {
    if (!guest?.id) {
      current.current = null
      return
    }
    const refresh = guest.id === current.current?.id
    if (!refresh) current.current = { owner, id: guest.id }
    if (current.current.owner === owner && rememberVisit(owner, guest, refresh) && !refresh) reload()
  }, [guest, owner])
  return useMemo(() => recentVisits(rows, players, guest?.id), [rows, players, guest?.id])
}
