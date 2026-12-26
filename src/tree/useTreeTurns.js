import { useLayoutEffect, useMemo, useRef } from 'react'
import { turnSession } from './turnSession.js'
import { motionAllowed } from '../motion.js'

// One subscription for the visible tree. Main canvas, detail panel and
// portrait can share it without setting React state during a gesture.
export function createTurns(socket, treeId, failed) {
  const listeners = new Set()
  const displayed = new Map()
  const easing = new Map()
  const returns = new Map()
  let session, frame
  // A local write publishes synchronously. Zero follows the pointer, a
  // positive duration carries a throw. Remote writes use the short ease.
  let localDuration
  function send(changes) {
    if (!changes.length) return
    for (const [id, value] of changes) {
      if (value) displayed.set(id, value)
      else displayed.delete(id)
    }
    for (const update of listeners) update(changes)
  }
  function tick(now) {
    frame = null
    const changes = []
    const animate = motionAllowed()
    for (const [id, row] of easing) {
      const t = animate ? Math.max(0, Math.min(1, (now - row.start) / row.duration)) : 1
      if (t === 1) easing.delete(id)
      const value = t === 1 ? row.to : (row.to - row.arc * (1 - t) ** row.power + 360) % 360
      changes.push([id, value])
    }
    send(changes)
    if (easing.size) frame = requestAnimationFrame(tick)
  }
  function change(rows, snapshot) {
    // Animate the short arc across the rear seam on other people's screens.
    // A held toy must follow the pointer immediately, including a reversal.
    if (snapshot || localDuration === 0 || !motionAllowed()) {
      for (const [id] of rows) easing.delete(id)
      send(rows)
      return
    }
    const start = performance.now()
    const instant = []
    for (const [id, to] of rows) {
      const from = displayed.get(id) ?? 0
      const arc = ((to - from + 540) % 360) - 180
      if (Math.abs(arc) < 1) {
        easing.delete(id)
        instant.push([id, to])
      } else
        easing.set(id, {
          start,
          arc,
          to,
          duration: localDuration ?? 110 + Math.abs(arc) * 0.8,
          power: localDuration ? 4 : 3,
        })
    }
    send(instant)
    if (easing.size && !frame) frame = requestAnimationFrame(tick)
  }
  function stop(id) {
    clearTimeout(returns.get(id))
    returns.delete(id)
  }
  function rotate(id, angle, commit, duration = 0) {
    stop(id)
    localDuration = duration
    try {
      if (commit) session?.commit(id, angle)
      else session?.preview(id, angle)
    } finally {
      localDuration = undefined
    }
    // Taking hold exactly at the previous target is a no-op for the session,
    // yet it must still interrupt an unfinished animation on this device.
    if (!duration && easing.delete(id)) send([[id, session.angle(id)]])
  }
  function cancel(id) {
    stop(id)
    session?.cancel(id)
  }
  return {
    treeId,
    start() {
      session = turnSession(socket, treeId, { change, failed })
      return () => {
        session.dispose()
        session = null
        cancelAnimationFrame(frame)
        frame = null
        for (const timer of returns.values()) clearTimeout(timer)
        returns.clear()
        easing.clear()
        displayed.clear()
      }
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    angle: (id) => displayed.get(id) ?? 0,
    target: (id) => session?.angle(id) ?? 0,
    animating: (id) => easing.has(id),
    preview: (id, angle) => rotate(id, angle, false),
    release(id, angle, owned, spin) {
      const glide = spin && motionAllowed() ? spin : null
      // Pointerup can be the only sample. Start at the actual release pose,
      // then persist the destination once, even if the player leaves immediately.
      if (glide) rotate(id, angle, false)
      const target = Math.round(angle) + (glide?.travel ?? 0)
      rotate(id, target, owned, glide?.duration)
      const moving = glide && easing.has(id) && session.angle(id) === ((target % 360) + 360) % 360
      // Let visitors read the newly exposed side before returning to the
      // author's angle. A new swipe takes over from the current orientation.
      if (!owned)
        returns.set(
          id,
          setTimeout(() => cancel(id), 1200 + (moving ? glide.duration : 0)),
        )
      return moving ? glide.swing : 0
    },
    cancel,
    flush: (id) => session?.flush(id),
    placed: (item) => session?.placed(item.id, item.bagYaw),
  }
}

export function useTreeTurns(socket, treeId, fail) {
  const current = useRef(fail)
  useLayoutEffect(() => {
    current.current = fail
  })
  const turns = useMemo(
    () => (treeId ? createTurns(socket, treeId, (code) => current.current(code)) : null),
    [socket, treeId],
  )
  useLayoutEffect(() => turns?.start(), [turns])
  return turns
}

// Apply the same angle to the fallback, animated emotes and the GL instance.
// A stable element index avoids searching a crowded tree on every move.
export function bindTurnLayer(root, view, turns) {
  const buttons = new Map()
  let alias
  function apply(rows) {
    const changed = []
    for (const [itemId, angle] of rows) {
      const id = itemId === alias ? 'preview' : itemId
      const node = buttons.get(id)
      if (!node) continue
      const value = Math.round(angle) % 360
      if (value) {
        const label = String(value)
        // The GL mesh needs sub-degree precision. The DOM thumbnail is
        // sampled in whole degrees and shouldn't wake on a duplicate.
        if (node.dataset.turn !== label) node.dataset.turn = label
        if (node.dataset.projected == null) node.style.setProperty('--glass-yaw', angle + 'deg')
      } else if (node.dataset.turn != null) {
        delete node.dataset.turn
        node.style.removeProperty('--glass-yaw')
      }
      changed.push([id, angle])
    }
    if (changed.length) view?.turn(changed)
  }
  const dispose = turns.subscribe(apply)
  return {
    dispose,
    collect(preview, bagYaw = 0) {
      const changed = []
      const next = new Set()
      for (const node of root.querySelectorAll('[data-ornament]')) {
        const id = node.dataset.ornament
        next.add(id)
        if (buttons.get(id) !== node || (id === 'preview' && alias !== preview)) {
          buttons.set(id, node)
          const itemId = id === 'preview' ? preview : id
          const angle = id === 'preview' && bagYaw ? bagYaw : turns.angle(itemId)
          if (angle || node.dataset.turn != null || id === 'preview') changed.push([itemId, angle])
        }
      }
      for (const id of buttons.keys()) if (!next.has(id)) buttons.delete(id)
      alias = preview
      apply(changed)
    },
  }
}
