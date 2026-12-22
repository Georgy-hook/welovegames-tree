import { useEffect, useRef, useState } from 'react'
import { prefs } from './prefs'

export function usePreference(key, allowed) {
  const read = () => {
    const saved = prefs.getItem(key)
    return allowed.includes(saved) ? saved : allowed[0]
  }
  const [value, set] = useState(read)
  useEffect(() => {
    function sync(event) {
      if (!event.key || event.key === key) set(read())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key])
  return [
    value,
    (next) => {
      prefs.setItem(key, next)
      set(next)
    },
  ]
}

export function useReducedMotion() {
  const [media] = useState(() => matchMedia('(prefers-reduced-motion: reduce)'))
  const [reduced, set] = useState(media.matches)
  useEffect(() => {
    const sync = () => set(media.matches)
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [media])
  return reduced
}

async function fetchTree(id, signal) {
  const response = await fetch('/api/tree/' + encodeURIComponent(id), { signal })
  if (!response.ok) throw Error('TREE')
  const json = await response.json()
  if (json.id !== id || !Array.isArray(json.items)) throw Error('TREE')
  return json
}

// A visit belongs to its originating screen. Never let a delayed response
// replace a different tree or close the next dialog.
export function useGuestTree(data, status, onVisit, onFailure) {
  const [guest, view] = useState(null)
  const [visiting, setVisiting] = useState(null)
  const flight = useRef(null)
  const id = guest?.id
  const revision = id ? data.players.find((p) => p.id === id)?.treeRevision : undefined
  function cancel() {
    if (!flight.current) return false
    flight.current.abort()
    flight.current = null
    setVisiting(null)
    return true
  }
  function home() {
    cancel()
    view(null)
  }
  async function visit(id) {
    if (!id || flight.current?.player === id) return
    cancel()
    const request = new AbortController()
    request.player = id
    flight.current = request
    setVisiting(id)
    const timeout = setTimeout(() => request.abort(), 8500)
    try {
      const tree = await fetchTree(id, request.signal)
      if (request.signal.aborted || flight.current !== request) return
      view(tree)
      onVisit()
    } catch {
      if (flight.current === request) onFailure()
    } finally {
      clearTimeout(timeout)
      if (flight.current === request) cancel()
    }
  }
  useEffect(
    () => () => {
      flight.current?.abort()
      flight.current = null
    },
    [],
  )
  useEffect(() => {
    if (!id || status !== 'online' || (revision != null && revision <= guest.treeRevision)) return
    let disposed = false,
      retry,
      request,
      timeout
    async function refresh() {
      if (disposed || request || document.hidden) return
      clearTimeout(retry)
      request = new AbortController()
      timeout = setTimeout(() => request?.abort(), 8000)
      try {
        const next = await fetchTree(id, request.signal)
        if (disposed || request.signal.aborted) return
        view((current) =>
          current?.id === id && !(next.treeRevision < current.treeRevision) ? next : current,
        )
        if (revision == null || next.treeRevision < revision) retry = setTimeout(refresh, 4000)
      } catch {
        if (!disposed) retry = setTimeout(refresh, 4000)
      } finally {
        clearTimeout(timeout)
        request = null
      }
    }
    const start = setTimeout(refresh, 120)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      disposed = true
      request?.abort()
      clearTimeout(start)
      clearTimeout(timeout)
      clearTimeout(retry)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [id, revision, guest?.treeRevision, status])
  return { guest, visit, cancel, home, visiting }
}

// Recompute once at the next expiry instead of on every timer tick.
export function useIncoming(me, offset = 0) {
  const [, tick] = useState(0)
  const now = Date.now() + offset
  const incoming = me?.offers.filter((o) => o.to === me.id && o.expires > now) || []
  const next = Math.min(...incoming.map((o) => o.expires))
  useEffect(() => {
    if (!Number.isFinite(next)) return
    const id = setTimeout(() => tick((n) => n + 1), Math.max(1, next - Date.now() - offset + 1))
    return () => clearTimeout(id)
  }, [next, offset])
  return incoming.length
}

// Keep one history entry for the current overlay, even as the player
// moves between dialogs. Back can cancel an inner crop or review first.
export function usePanelHistory(active, placing, onCancel) {
  const latest = useRef(null)
  latest.current = { active, placing, onCancel }
  const leaving = useRef(false)
  const marker = 'wlgOverlay'
  function push() {
    if (!history.state?.[marker])
      history.pushState({ ...history.state, [marker]: true }, '', location.href)
  }
  useEffect(() => {
    function popped() {
      const screen = latest.current
      if (leaving.current) {
        leaving.current = false
        if (screen.active) push()
        return
      }
      if (!screen.active) return
      if (screen.placing) screen.onCancel()
      else document.dispatchEvent(new Event('wlg:back'))
      // React may have kept the same panel, for example after Cancel at checkout.
      requestAnimationFrame(() => {
        if (latest.current.active && !leaving.current) push()
      })
    }
    window.addEventListener('popstate', popped)
    return () => window.removeEventListener('popstate', popped)
  }, [])
  useEffect(() => {
    if (active) {
      if (!leaving.current) push()
    } else if (history.state?.[marker] && !leaving.current) {
      leaving.current = true
      history.back()
    }
  }, [active])
}
