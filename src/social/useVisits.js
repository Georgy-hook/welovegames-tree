import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { readVisits, recentVisits, trackVisit, visitKey } from './visits.js'

export function useVisits(owner, guest, players) {
  const [version, reload] = useReducer((n) => n + 1, 0)
  // Live refreshes advance the stored snapshot without re-rendering the app.
  // Re-read it when leaving, before comparing the now inactive guest.
  const rows = useMemo(() => readVisits(owner), [owner, version, guest?.id])
  const current = useRef(null)
  const [shown, show] = useState(null)
  useEffect(() => {
    if (!owner) return
    function sync(event) {
      if (!event.key || event.key === visitKey(owner)) reload()
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [owner])
  useLayoutEffect(() => {
    const last = current.current
    const next = trackVisit(last, owner, guest)
    current.current = next
    if (last?.active !== next?.active) show(next?.active ? { owner, active: next.active } : null)
    if (next?.saved && next.id !== last?.id) reload()
  }, [guest, owner])
  const active = shown && shown.owner === owner && shown.active.id === guest?.id ? shown.active : null
  return useMemo(
    () => ({ ...recentVisits(rows, players, guest?.id), active }),
    [rows, players, guest?.id, active],
  )
}
