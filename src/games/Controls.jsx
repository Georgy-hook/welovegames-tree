import React, { useContext } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check } from 'lucide-react'
import { ArcadeFeedback } from './arcadeSounds'
import './controls.css'

const directions = [
  [ArrowUp, 'Вверх', 'Up'],
  [ArrowRight, 'Вправо', 'Right'],
  [ArrowDown, 'Вниз', 'Down'],
  [ArrowLeft, 'Влево', 'Left'],
]

const codes = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'KeyW', 'KeyD', 'KeyS', 'KeyA']
const letters = ['w', 'd', 's', 'a', 'ц', 'в', 'ы', 'ф']

export function directionOf(e) {
  if (
    e.defaultPrevented ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    e.isComposing ||
    e.target?.isContentEditable ||
    e.target?.closest?.('input, textarea, select, [role="textbox"]')
  )
    return -1
  let index = codes.indexOf(e.code)
  if (index < 0) index = codes.indexOf(e.key)
  if (index < 0) index = letters.indexOf(e.key?.toLowerCase())
  return index % 4
}

function PadKey({ icon: Icon, label, slot, activate }) {
  const feedback = useContext(ArcadeFeedback)
  function press(stamp) {
    // Keep an on-screen key distinct from the eventual move on the board.
    activate(stamp)
    feedback('pad', { volume: 0.55, rate: slot === 'action' ? 1.1 : 1 })
  }
  return (
    <button
      type="button"
      className="wg-key"
      data-slot={slot}
      aria-label={label}
      title={label}
      onPointerDown={(e) => {
        if (document.hidden || e.button !== 0 || e.defaultPrevented) return
        // Keep keyboard focus on the board when switching between input methods.
        e.preventDefault()
        press(e.timeStamp)
      }}
      onKeyDown={(e) => {
        if (document.hidden || e.defaultPrevented || (e.key !== 'Enter' && e.key !== ' ')) return
        e.preventDefault()
        if (!e.repeat && !e.isComposing && !e.nativeEvent.isComposing) press(e.timeStamp)
      }}
      onClick={(e) => {
        // Screen readers and programmatic clicks may not send pointer or key events.
        if (!document.hidden && !e.defaultPrevented && e.detail === 0 && !e.nativeEvent.pointerType)
          press(e.timeStamp)
      }}
    >
      <Icon aria-hidden strokeWidth={2.8} />
    </button>
  )
}

export function VirtualPad({ t, onDirection, onAction }) {
  return (
    <div className="wg-pad wg-cross" role="group" aria-label={t('Управление', 'Controls')}>
      {directions.map(([Icon, ru, en], index) => (
        <PadKey
          key={index}
          icon={Icon}
          label={t(ru, en)}
          slot={index}
          activate={() => onDirection(index)}
        />
      ))}
      {onAction && (
        <PadKey icon={Check} label={t('Выбрать', 'Select')} slot="action" activate={onAction} />
      )}
    </div>
  )
}
