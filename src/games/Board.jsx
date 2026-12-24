import React, { Children, cloneElement, useEffect, useLayoutEffect, useRef } from 'react'
import { VirtualPad, directionOf } from './Controls'
import './match.css'

// Only the current cell belongs in the Tab sequence. Disabled cells are
// still focusable so the layout is consistent when navigating with arrows.
export function Board({ children, columns, t, pad, phase, ...rest }) {
  const grid = useRef(null)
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
    if (current.tabIndex !== 0) current.tabIndex = 0
    current.toggleAttribute('data-cursor', !!pad)
    position.current = index
  }

  useLayoutEffect(() => {
    rove(grid.current.children[position.current] ? position.current : 0)
  })

  function focusCell(index) {
    grid.current?.children[index]?.focus({ preventScroll: true })
  }

  function step(direction) {
    const delta = [-columns, 1, columns, -1][direction]
    const cursor = position.current
    const next = cursor + delta
    const crossedRow =
      Math.abs(delta) === 1 && Math.floor(cursor / columns) !== Math.floor(next / columns)
    focusCell(crossedRow || !grid.current.children[next] ? cursor : next)
  }

  function activate() {
    const cursor = position.current
    focusCell(cursor)
    grid.current.children[cursor].click()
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
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        !grid.current ||
        grid.current.closest('[inert]') ||
        e.target?.isContentEditable ||
        e.target?.closest?.('input,textarea,select,[role="textbox"]')
      )
        return
      const direction = directionOf(e)
      if (direction >= 0) {
        e.preventDefault()
        step(direction)
        return
      }
      if (e.key !== 'Enter' && e.key !== ' ') return
      if (e.target !== document.body && !grid.current.contains(e.target)) return
      e.preventDefault()
      if (!e.repeat) {
        const cell = e.target.closest?.('button')
        if (cell && grid.current.contains(cell)) cell.click()
        else activate()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [columns])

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
        >
          {Children.map(children, (child, i) =>
            cloneElement(child, {
              tabIndex: -1,
              onFocus(e) {
                rove(i)
                child.props.onFocus?.(e)
              },
              onPointerDown(e) {
                if (e.button !== 0) return
                const press = { i, phase, x: e.clientX, y: e.clientY }
                if (e.pointerType === 'touch') {
                  presses.current.set(e.pointerId, press)
                  clickPress.current = null
                } else clickPress.current = press
                child.props.onPointerDown?.(e)
              },
              onPointerCancel(e) {
                presses.current.delete(e.pointerId)
                if (e.pointerType !== 'touch') clickPress.current = null
              },
              onPointerUp(e) {
                if (e.pointerType !== 'touch') return
                // The OS may suppress click for a second thumb. Resolve
                // each contact independently, including simultaneous taps.
                const press = presses.current.get(e.pointerId)
                presses.current.delete(e.pointerId)
                if (!press || press.i !== i || press.phase !== phase) return
                if (
                  Math.hypot(e.clientX - press.x, e.clientY - press.y) > 22 ||
                  !e.currentTarget.contains(document.elementFromPoint(e.clientX, e.clientY))
                )
                  return
                focusCell(i)
                child.props.onClick?.(e)
              },
              onClick(e) {
                // Touch was handled on release. A held click across a turn
                // must not select a newly fallen tile or a new target.
                const press = clickPress.current
                if (e.detail) {
                  if (e.nativeEvent.pointerType === 'touch') return
                  clickPress.current = null
                  if (!press || press.phase !== phase || press.i !== i) return
                }
                focusCell(i)
                child.props.onClick?.(e)
              },
            }),
          )}
        </div>
      </div>
      {pad && <VirtualPad t={t} onDirection={step} onAction={activate} />}
    </>
  )
}

export default Board
