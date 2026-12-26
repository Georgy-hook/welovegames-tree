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
    // Busy layout callbacks can leave this frame's timestamp well behind
    // delivery. Keep the throw on its original clock, including its endpoint.
    now = Math.max(now, performance.now())
    for (const [id, row] of easing) {
      const t = animate ? Math.max(0, Math.min(1, (now - row.start) / row.duration)) : 1
      if (!t) continue
      if (t === 1) easing.delete(id)
      const value = t === 1 ? row.to : (row.to - row.arc * (1 - t) ** row.power + 360) % 360
      changes.push([id, value])
    }
    send(changes)
    if (easing.size && frame == null) frame = requestAnimationFrame(tick)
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
    if (easing.size && frame == null) frame = requestAnimationFrame(tick)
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
        if (frame != null) cancelAnimationFrame(frame)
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
  let alias, heldYaw, observer
  function apply(rows) {
    if (!rows.length) return
    // Start the worker before updating the DOM for a whole room's turns.
    view?.turn(rows)
    for (const [id, angle] of rows) {
      const node = buttons.get(id)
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
    }
  }
  const unsubscribe = turns.subscribe((rows) => {
    if (alias == null && rows.every(([id]) => buttons.has(id))) return apply(rows)
    const changed = []
    for (const row of rows) {
      const [id, angle] = row
      if (id === alias) {
        if (buttons.has('preview')) changed.push(['preview', angle])
      } else if (buttons.has(id)) changed.push(row)
    }
    apply(changed)
  })

  function attach(node, changed, refresh = false) {
    const id = node.dataset?.ornament
    if (!id || (!refresh && buttons.get(id) === node)) return
    buttons.set(id, node)
    const angle = id === 'preview' ? heldYaw || turns.angle(alias) : turns.angle(id)
    if (angle || node.dataset.turn != null || id === 'preview') changed.push([id, angle])
  }

  // Both the tree and its portrait key buttons by id directly under the
  // root. Growth changes hooks, not buttons. Only inspect new children,
  // including when React replaces a button without changing the layout.
  function reconcile(records, preview) {
    if (!records.length && !preview) return
    const changed = []
    for (const { removedNodes, addedNodes } of records) {
      for (const node of removedNodes) {
        const id = node.dataset?.ornament
        if (node.parentNode !== root && buttons.get(id) === node) buttons.delete(id)
      }
      for (const node of addedNodes) if (node.parentNode === root) attach(node, changed)
    }
    if (preview && buttons.get('preview') === preview) attach(preview, changed, true)
    apply(changed)
  }
  return {
    dispose() {
      observer?.disconnect()
      buttons.clear()
      unsubscribe?.()
    },
    collect(preview, bagYaw = 0) {
      const refresh = alias !== preview || heldYaw !== bagYaw
      alias = preview
      heldYaw = bagYaw
      if (observer) {
        // Layout effects run before the mutation callback in this task.
        reconcile(observer.takeRecords(), refresh && buttons.get('preview'))
        return
      }
      const changed = []
      const next = new Set()
      let direct = root.nodeType === 1
      for (const node of root.querySelectorAll('[data-ornament]')) {
        const id = node.dataset.ornament
        next.add(id)
        direct &&= node.parentNode === root
        attach(node, changed, refresh && id === 'preview')
      }
      for (const id of buttons.keys()) if (!next.has(id)) buttons.delete(id)
      if (direct && globalThis.MutationObserver?.prototype?.takeRecords) {
        observer = new MutationObserver((records) => reconcile(records))
        observer.observe(root, { childList: true })
      }
      apply(changed)
    },
  }
}
