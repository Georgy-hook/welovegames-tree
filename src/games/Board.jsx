import React, { Children, cloneElement, useEffect, useRef, useState } from 'react'
import { VirtualPad, directionOf } from './Controls'
import './match.css'

// All three boards keep the same set of buttons for a whole round, including
// unavailable cells. Only the current cell belongs in the Tab sequence.
export function Board({ children, columns, t, pad, phase, ...rest }) {
  const grid = useRef(null)
  const pressed = useRef(null)
  const position = useRef(0)
  const [cursor, setCursor] = useState(0)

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
      if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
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
              tabIndex: cursor === i ? 0 : -1,
              'data-cursor': cursor === i && pad ? '' : undefined,
              onFocus(e) {
                position.current = i
                setCursor(i)
                child.props.onFocus?.(e)
              },
              onPointerDown(e) {
                if (e.button === 0) pressed.current = { i, phase }
              },
              onPointerCancel() {
                pressed.current = null
              },
              onClick(e) {
                // A pointer held across a turn must not select a newly fallen tile
                // or throw at a new target. Keyboard and assistive clicks have detail 0.
                if (
                  e.detail &&
                  pressed.current &&
                  (pressed.current.phase !== phase || pressed.current.i !== i)
                )
                  return
                // Safari doesn't focus a button on tap.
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
