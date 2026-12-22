import TapButton from '../TapButton'
import { FlipIcon } from '../FlipIcon'
import { prefs } from '../prefs'
import React, { useCallback, useEffect, useState } from 'react'

const key = 'virtualPad'
const touch = window.matchMedia('(any-pointer: coarse)')
function initialPad() {
  const saved = prefs.getItem(key)
  if (saved === 'on' || saved === 'off') return saved === 'on'
  return touch.matches || navigator.maxTouchPoints > 0
}

export function useVirtualPad() {
  const [pad, setPad] = useState(initialPad)
  useEffect(() => {
    function update() {
      setPad(initialPad())
    }
    function storage(e) {
      if (!e.key || e.key === key) update()
    }
    window.addEventListener('storage', storage)
    touch.addEventListener?.('change', update)
    return () => {
      window.removeEventListener('storage', storage)
      touch.removeEventListener?.('change', update)
    }
  }, [])
  const togglePad = useCallback(() => {
    prefs.setItem(key, pad ? 'off' : 'on')
    setPad(!pad)
  }, [pad])
  return { pad, togglePad }
}

export function PadSwitch({ pad, togglePad, t, compact = false }) {
  const label = t('Виртуальные кнопки', 'On-screen controls')
  const help = pad ? t('Скрыть кнопки', 'Hide controls') : t('Показать кнопки', 'Show controls')
  return (
    <TapButton
      className={'wg-pad-switch' + (compact ? ' compact' : '')}
      aria-label={label}
      aria-pressed={pad}
      title={help + (compact ? ' (G)' : '')}
      aria-keyshortcuts={compact ? 'G' : undefined}
      onClick={togglePad}
    >
      <FlipIcon name="joystick" src="/art/joystick.webp" />
      <span>{label}</span>
      <i aria-hidden="true" />
    </TapButton>
  )
}
