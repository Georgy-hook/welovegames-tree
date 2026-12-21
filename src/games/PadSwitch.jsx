import React, { useCallback, useEffect, useState } from 'react'

const key = 'virtualPad'
const touch = window.matchMedia('(any-pointer: coarse)')
function initialPad() {
  const saved = localStorage.getItem(key)
  if (saved === 'on' || saved === 'off') return saved === 'on'
  return touch.matches || navigator.maxTouchPoints > 0
}

export function useVirtualPad() {
  const [pad, setPad] = useState(initialPad)
  useEffect(() => {
    function update() {
      setPad(initialPad())
    }
    window.addEventListener('storage', update)
    touch.addEventListener('change', update)
    return () => {
      window.removeEventListener('storage', update)
      touch.removeEventListener('change', update)
    }
  }, [])
  const togglePad = useCallback(() => {
    localStorage.setItem(key, pad ? 'off' : 'on')
    setPad(!pad)
  }, [pad])
  return { pad, togglePad }
}

export function PadSwitch({ pad, togglePad, t, compact = false }) {
  const label = t('Виртуальные кнопки', 'On-screen controls')
  const help = pad ? t('Скрыть кнопки', 'Hide controls') : t('Показать кнопки', 'Show controls')
  return (
    <button
      type="button"
      className={'wg-pad-switch' + (compact ? ' compact' : '')}
      aria-label={label}
      aria-pressed={pad}
      title={help + (compact ? ' (G)' : '')}
      aria-keyshortcuts={compact ? 'G' : undefined}
      onClick={togglePad}
    >
      <img alt="" src="/art/joystick.webp" />
      <span>{label}</span>
      <i aria-hidden="true" />
    </button>
  )
}
