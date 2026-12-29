import React, { useContext, useLayoutEffect, useRef } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CopyCheck,
  Crosshair,
  Grid2X2Check,
  Power,
} from 'lucide-react'
import { ArcadeFeedback } from './arcadeSounds'
import { createPadFlash, createPadInput, directionOf, ignoreGameKey } from './padInput'
import './controls.css'

export { directionOf, ignoreGameKey }

const directions = [
  [ArrowUp, 'Вверх', 'Up', 'ArrowUp W', '↑ / W'],
  [ArrowRight, 'Вправо', 'Right', 'ArrowRight D', '→ / D'],
  [ArrowDown, 'Вниз', 'Down', 'ArrowDown S', '↓ / S'],
  [ArrowLeft, 'Влево', 'Left', 'ArrowLeft A', '← / A'],
]

const actions = {
  memory: [CopyCheck, 'Открыть карту', 'Turn over card'],
  snow: [Crosshair, 'Бросить снежок', 'Throw snowball'],
  match: [Grid2X2Check, 'Собрать группу', 'Collect group'],
  lights: [Power, 'Переключить лампу', 'Toggle light'],
}
const pick = [Check, 'Выбрать', 'Select']

function slotAt(pad, x, y) {
  const key = document.elementFromPoint(x, y)?.closest('.wg-key')
  if (!key || !pad.contains(key)) return null
  return key.dataset.slot === 'action' ? 'action' : Number(key.dataset.slot)
}

// The art and keyboard legends don't change on each server tick. The
// handler ref still follows the newest turn and its permitted actions.
const PadKey = React.memo(function PadKey({
  icon: Icon,
  label,
  slot,
  shortcut,
  legend,
  input,
  dispatch,
}) {
  return (
    <button
      type="button"
      className="wg-key"
      data-slot={slot}
      aria-label={label}
      aria-keyshortcuts={shortcut}
      title={label + ' (' + legend + ')'}
      onPointerDown={(e) => {
        if (document.hidden || e.button !== 0 || e.defaultPrevented) return
        // Keep keyboard focus on the board when switching between input methods.
        e.preventDefault()
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch (error) {
          // A quick tap can be released before its queued event is dispatched.
          if (error.name !== 'NotFoundError') throw error
          input.current.tap(slot, e.timeStamp)
          return
        }
        input.current.down(e.pointerId, slot, e.timeStamp)
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        const valid = !ignoreGameKey(e) && !e.repeat
        e.preventDefault()
        if (valid) dispatch.current(slot, e.timeStamp)
      }}
      onClick={(e) => {
        // Screen readers and programmatic clicks may not send pointer or key events.
        if (!document.hidden && !e.defaultPrevented && e.detail === 0 && !e.nativeEvent.pointerType)
          input.current.tap(slot, e.timeStamp)
      }}
    >
      <Icon aria-hidden strokeWidth={slot === 'action' ? 2.4 : 2.8} />
    </button>
  )
})

export function VirtualPad({ kind, t, onDirection, onAction }) {
  const [actionIcon, actionRu, actionEn] = actions[kind] ?? pick
  const feedback = useContext(ArcadeFeedback)
  const pad = useRef(null)
  const input = useRef(null)
  const dispatch = useRef(null)
  const repeat = !!onAction
  function press(slot, stamp, held) {
    if (document.hidden || !pad.current || pad.current.closest('[inert]')) return false
    const result = slot === 'action' ? onAction(stamp) : onDirection(slot, stamp)
    if (!held) feedback('pad', { volume: 0.55, rate: slot === 'action' ? 1.1 : 1 })
    return result
  }
  useLayoutEffect(() => {
    dispatch.current = press
  })
  useLayoutEffect(() => {
    const element = pad.current
    const keyAt = (slot) => element.querySelector('[data-slot="' + slot + '"]')
    const flash = createPadFlash((slot, active) => keyAt(slot)?.toggleAttribute('data-strike', active))
    const controller = createPadInput({
      repeat,
      press(slot, stamp, held) {
        if (!held) flash.show(slot)
        return dispatch.current(slot, stamp, held)
      },
      mark: (slot, active) => keyAt(slot)?.toggleAttribute('data-held', active),
    })
    input.current = controller
    let active
    function release(e) {
      if (!active || (e && active.code !== (e.code || e.key))) return
      active.button.removeAttribute('data-keyboard')
      active = null
    }
    function reset() {
      controller.reset()
      flash.reset()
      release()
    }
    function changeInput(e) {
      // An arrow moves focus within the grid itself. A tap on a cell, or
      // moving to any other control, should immediately end a directional hold.
      if (element.contains(e.target)) {
        if (e.type === 'pointerdown') release()
        return
      }
      if (e.type === 'focusin' && e.target.closest?.('.wg-grid')) return
      reset()
    }
    // Mirror keyboard input before the game's window listener handles it.
    // This listener never sends another command.
    function highlight(e) {
      if (e.key === 'Tab' || e.key === 'Home' || e.key === 'End') return reset()
      if (e.repeat || (repeat && e.shiftKey) || element.closest('[inert]')) return
      let slot = directionOf(e)
      if (slot === -1) {
        if (ignoreGameKey(e) || (e.key !== 'Enter' && e.key !== ' ')) return
        if (element.contains(e.target)) slot = e.target.dataset.slot
        else if (repeat && (e.target === document.body || e.target.closest?.('.wg-grid')))
          slot = 'action'
      }
      const button = keyAt(slot)
      if (!button) return
      reset()
      active = { code: e.code || e.key, button }
      button.setAttribute('data-keyboard', '')
      flash.show(slot)
    }
    document.addEventListener('keydown', highlight, true)
    document.addEventListener('keyup', release, true)
    document.addEventListener('pointerdown', changeInput, true)
    document.addEventListener('focusin', changeInput, true)
    document.addEventListener('visibilitychange', reset)
    window.addEventListener('blur', reset)
    window.addEventListener('pagehide', reset)
    window.addEventListener('resize', reset)
    return () => {
      reset()
      document.removeEventListener('keydown', highlight, true)
      document.removeEventListener('keyup', release, true)
      document.removeEventListener('pointerdown', changeInput, true)
      document.removeEventListener('focusin', changeInput, true)
      document.removeEventListener('visibilitychange', reset)
      window.removeEventListener('blur', reset)
      window.removeEventListener('pagehide', reset)
      window.removeEventListener('resize', reset)
    }
  }, [repeat])
  return (
    <div
      ref={pad}
      className="wg-pad wg-cross"
      role="group"
      aria-label={t('Управление', 'Controls')}
      onContextMenu={(e) => e.preventDefault()}
      onPointerMove={(e) => {
        if (!(e.buttons & 1)) return input.current.up(e.pointerId)
        input.current.slide(e.pointerId, slotAt(e.currentTarget, e.clientX, e.clientY), e.timeStamp)
      }}
      onPointerUp={(e) => input.current.up(e.pointerId)}
      onPointerCancel={(e) => input.current.up(e.pointerId)}
      onLostPointerCapture={(e) => input.current.up(e.pointerId)}
    >
      {directions.map(([Icon, ru, en, shortcut, legend], index) => (
        <PadKey
          key={index}
          icon={Icon}
          label={t(ru, en)}
          slot={index}
          shortcut={shortcut}
          legend={legend}
          input={input}
          dispatch={dispatch}
        />
      ))}
      {onAction && (
        <PadKey
          icon={actionIcon}
          label={t(actionRu, actionEn)}
          slot="action"
          shortcut="Enter Space"
          legend={t('Enter / пробел', 'Enter / Space')}
          input={input}
          dispatch={dispatch}
        />
      )}
    </div>
  )
}
