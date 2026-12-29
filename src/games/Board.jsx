import React, { Children, cloneElement, useEffect, useLayoutEffect, useRef } from 'react'
import { VirtualPad, directionOf, ignoreGameKey } from './Controls'
import { boardEdge } from './padInput'
import './match.css'

// Small slips can cross the gutter and just enter a neighbour. Credit the
// original tile within 8 px for touch or 4 px for mouse, never a full drag.
function releasedNear(e, press, touch) {
  const d = Math.hypot(e.clientX - press.x, e.clientY - press.y)
  if (touch && d > 22) return false
  const target = e.currentTarget
  const over = document.elementFromPoint(e.clientX, e.clientY)
  if (target.contains(over)) return true
  if (!over || !target.parentElement.contains(over) || d > (touch ? 22 : 10)) return false
  const { left, right, top, bottom, width, height } = target.getBoundingClientRect()
  const tolerance = Math.min(touch ? 8 : 4, Math.min(width, height) * 0.22)
  return (
    Math.hypot(
      Math.max(0, left - e.clientX, e.clientX - right),
      Math.max(0, top - e.clientY, e.clientY - bottom),
    ) <= tolerance
  )
}

// Only the current cell belongs in the Tab sequence. Disabled cells are
// still focusable so the layout is consistent when navigating with arrows.
export function Board({ children, columns, t, pad, phase, kind, onActivate, ...rest }) {
  const grid = useRef(null)
  const action = useRef(onActivate)
  const clearPreview = useRef(rest.onPointerCancel)
  const presses = useRef(new Map())
  const clickPress = useRef(null)
  const position = useRef(0)
  // Rove between the two affected DOM buttons. Re-rendering a full board
  // on focus alone competes with the next pointer event on small phones.
  function rove(index) {
    const cells = grid.current.children
    const old = cells[position.current]
    if (old && old !== cells[index]) {
      old.tabIndex = -1
      old.removeAttribute('data-cursor')
    }
    const current = cells[index]
    if (!current) return
    if (current.tabIndex !== 0) current.tabIndex = 0
    current.toggleAttribute('data-cursor', !!pad)
    position.current = index
  }

  useLayoutEffect(() => {
    action.current = onActivate
    clearPreview.current = rest.onPointerCancel
    rove(grid.current.children[position.current] ? position.current : 0)
  })

  function focusCell(index) {
    const button = grid.current?.children[index]
    if (button && document.activeElement !== button) button.focus({ preventScroll: true })
  }

  function step(direction) {
    const delta = [-columns, 1, columns, -1][direction]
    const cursor = position.current
    const next = cursor + delta
    const crossedRow = direction % 2 === 1 && Math.floor(cursor / columns) !== Math.floor(next / columns)
    if (crossedRow || !grid.current.children[next]) {
      focusCell(cursor)
      return false
    }
    focusCell(next)
    return true
  }

  function activate(stamp) {
    if (document.hidden || !grid.current || grid.current.closest('[inert]')) return
    const cursor = position.current
    focusCell(cursor)
    // A timed action needs the original key or pad event. Generating a
    // click would replace its timestamp with the time of dispatch.
    if (action.current) action.current(cursor, stamp)
    else grid.current.children[cursor].click()
  }

  function cancel(e) {
    clickPress.current = null
    presses.current.clear()
    clearPreview.current?.(e)
  }

  useEffect(() => {
    // Don't steal focus if the player tabbed to Close during matchmaking.
    if (
      document.activeElement === document.body ||
      document.activeElement === grid.current.closest('[role="dialog"]')
    )
      focusCell(0)
  }, [])

  useEffect(() => {
    function key(e) {
      const board = grid.current
      if (e.shiftKey || !board || board.closest('[inert]')) return
      const jump = e.key === 'Home' || e.key === 'End'
      if (jump || e.key === 'Enter' || e.key === ' ') {
        if (ignoreGameKey(e, jump) || (e.target !== document.body && !board.contains(e.target))) return
        e.preventDefault()
        if (jump)
          focusCell(
            boardEdge(
              position.current,
              columns,
              board.children.length,
              e.key === 'End',
              e.ctrlKey || e.metaKey,
            ),
          )
        else if (!e.repeat) activate(e.timeStamp)
        return
      }
      const direction = directionOf(e)
      if (direction === -1) return
      e.preventDefault()
      step(direction)
    }
    window.addEventListener('keydown', key)
    window.addEventListener('blur', cancel)
    window.addEventListener('pagehide', cancel)
    window.addEventListener('resize', cancel)
    document.addEventListener('visibilitychange', cancel)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('pagehide', cancel)
      window.removeEventListener('resize', cancel)
      document.removeEventListener('visibilitychange', cancel)
    }
  }, [columns])

  useLayoutEffect(() => {
    // Reflow can put a different cell under a stationary finger.
    if (clickPress.current || presses.current.size) cancel()
  }, [columns, pad])

  return (
    <>
      <div className="wg-playfield">
        <div
          role="group"
          ref={grid}
          aria-description={t(
            'Стрелки или WASD для перемещения. Enter или пробел для выбора.',
            'Move with the arrow keys or WASD. Press Enter or Space to select.',
          )}
          {...rest}
          onBlur={(e) => {
            rest.onBlur?.(e)
            // Moving focus between cells must not drop a second thumb.
            if (e.currentTarget.contains(e.relatedTarget)) return
            // Some browsers blur to the document during pointerdown. Keep
            // that in-progress press until it releases or the window blurs.
            if (!e.relatedTarget && (clickPress.current || presses.current.size)) return
            cancel(e)
          }}
        >
          {Children.map(children, (child, i) =>
            cloneElement(child, {
              tabIndex: -1,
              onFocus(e) {
                rove(i)
                child.props.onFocus?.(e)
              },
              onPointerDown(e) {
                if (document.hidden || e.defaultPrevented || e.button !== 0) return
                const press = {
                  i,
                  phase: child.props['data-phase'] ?? phase,
                  x: e.clientX,
                  y: e.clientY,
                }
                if (e.pointerType === 'touch') {
                  presses.current.set(e.pointerId, press)
                  clickPress.current = null
                } else {
                  clickPress.current = press
                  if (
                    e.currentTarget.hasPointerCapture?.(e.pointerId) === false &&
                    e.nativeEvent.isTrusted
                  ) {
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId)
                    } catch (error) {
                      // A queued press may already be released. Its click
                      // still has to pass the same phase and distance checks.
                      if (error.name !== 'NotFoundError') throw error
                    }
                  }
                }
                child.props.onPointerDown?.(e)
              },
              onPointerMove(e) {
                const press = presses.current.get(e.pointerId)
                // Some games use drag to preview moves and handle cancellation
                // themselves. On simple tap boards, a long swipe cancels a tap.
                if (
                  !rest.onPointerMove &&
                  press &&
                  Math.hypot(e.clientX - press.x, e.clientY - press.y) > 22
                ) {
                  presses.current.delete(e.pointerId)
                  if (!presses.current.size) clearPreview.current?.(e)
                }
                child.props.onPointerMove?.(e)
              },
              onLostPointerCapture(e) {
                // Mouse capture is normally released just before click.
                // Keep its pending validation but cancel interrupted touches.
                if (presses.current.delete(e.pointerId) && !presses.current.size)
                  clearPreview.current?.(e)
                if (e.pointerType !== 'touch' && e.buttons) clickPress.current = null
                child.props.onLostPointerCapture?.(e)
              },
              onPointerCancel(e) {
                presses.current.delete(e.pointerId)
                if (e.pointerType !== 'touch') clickPress.current = null
                child.props.onPointerCancel?.(e)
              },
              onPointerUp(e) {
                if (document.hidden || e.pointerType !== 'touch') return
                // The OS may suppress click for a second thumb. Resolve
                // each contact independently, including simultaneous taps.
                const press = presses.current.get(e.pointerId)
                presses.current.delete(e.pointerId)
                if (!press || press.i !== i || press.phase !== (child.props['data-phase'] ?? phase))
                  return
                if (!releasedNear(e, press, true)) return
                focusCell(i)
                child.props.onClick?.(e)
              },
              onClick(e) {
                if (document.hidden) return
                // Touch was handled on release. A held click across a turn
                // must not select a newly fallen tile or a new target.
                const press = clickPress.current
                if (e.detail) {
                  if (e.nativeEvent.pointerType === 'touch') return
                  clickPress.current = null
                  if (
                    !press ||
                    press.phase !== (child.props['data-phase'] ?? phase) ||
                    press.i !== i ||
                    !releasedNear(e, press, false)
                  )
                    return
                }
                focusCell(i)
                child.props.onClick?.(e)
              },
            }),
          )}
        </div>
      </div>
      {pad && <VirtualPad kind={kind} t={t} onDirection={step} onAction={activate} />}
    </>
  )
}

export default Board
