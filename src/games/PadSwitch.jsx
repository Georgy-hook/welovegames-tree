import TapButton from '../TapButton'
import SettingToggle from '../SettingToggle'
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
    // G may be pressed with focus on a key that is about to disappear.
    // Return to the current cell, or the switch for a game without cells.
    const controls = pad && document.activeElement?.closest('.wg-pad')
    if (controls) {
      const round = controls.closest('.wg-round')
      const next =
        round?.querySelector('.wg-grid [tabindex="0"]') ?? round?.querySelector('.wg-pad-switch')
      next?.focus({ preventScroll: true })
    }
    prefs.setItem(key, pad ? 'off' : 'on')
    setPad(!pad)
  }, [pad])
  return { pad, togglePad }
}

export function PadSwitch({ pad, togglePad, t, compact = false }) {
  const label = t('Виртуальные кнопки', 'On-screen controls')
  const help = pad ? t('Скрыть кнопки', 'Hide controls') : t('Показать кнопки', 'Show controls')
  return (
    <SettingToggle
      as={TapButton}
      className={'wg-pad-switch' + (compact ? ' compact' : '')}
      icon={<FlipIcon name="joystick" src="/art/joystick.webp" />}
      aria-label={label}
      aria-pressed={pad}
      title={help + (compact ? ' (G)' : '')}
      aria-keyshortcuts={compact ? 'G' : undefined}
      onClick={togglePad}
    >
      {label}
    </SettingToggle>
  )
}
