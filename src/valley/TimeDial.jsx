import React, { useEffect, useRef, useState, useId } from 'react'
import { Check, ChevronUp, X } from 'lucide-react'
import { LocalTime } from '../Clock.jsx'
import './time-dial.css'

const modes = {
  clear: ['Ясно', 'Clear'],
  snow: ['Снег', 'Snow'],
  blizzard: ['Метель', 'Blizzard'],
  fog: ['Туман', 'Fog'],
}

const format = (n) =>
  Math.floor(n / 60)
    .toString()
    .padStart(2, '0') +
  ':' +
  String(n % 60).padStart(2, '0')
const limit = (n) => Math.max(0, Math.min(1439, Math.round(n)))

function Emblem({ mode, night }) {
  const name = mode === 'clear' ? (night ? 'moon' : 'sun') : mode
  return <img alt="" draggable={false} src={'/hud/weather/' + name + '.webp'} width="28" height="28" />
}

const compactScreen = '(max-width:999px), (max-height:455px)'

// Only convert the pointer to minutes once per animation frame and at release.
// The HUD can resize or rotate while a finger is still on the same thumb.
function Track({ minute, onTime, onCancel, preview, t, label, onToggle, expanded, popup }) {
  const drag = useRef(null)
  const pending = useRef(0)
  const track = useRef(null)

  function stop(e) {
    if (!drag.current || (e && drag.current.id !== e.pointerId)) return
    const rollback = drag.current.sent !== undefined
    drag.current = null
    cancelAnimationFrame(pending.current)
    pending.current = 0
    preview(null)
    if (rollback) onCancel()
  }
  useEffect(() => {
    function cancel() {
      stop()
    }
    function interrupt(e) {
      if (e.type === 'storage' ? e.key === null || e.key === 'valley-time' : document.hidden) cancel()
    }
    function escape(e) {
      if (e.key === 'Escape' && drag.current) {
        e.preventDefault()
        cancel()
      }
    }
    window.addEventListener('blur', cancel)
    window.addEventListener('storage', interrupt)
    window.addEventListener('keydown', escape, true)
    document.addEventListener('visibilitychange', interrupt)
    return () => {
      window.removeEventListener('blur', cancel)
      window.removeEventListener('storage', interrupt)
      window.removeEventListener('keydown', escape, true)
      document.removeEventListener('visibilitychange', interrupt)
      cancelAnimationFrame(pending.current)
    }
  }, [onCancel])
  function position(p) {
    const { left, width } = track.current.getBoundingClientRect()
    if (!width) return null
    return limit((1439 * (p.clientX - left - p.offset)) / width)
  }
  function send() {
    pending.current = 0
    const p = drag.current
    if (!p) return
    const next = position(p)
    if (next === null) return stop()
    if (next !== p.sent) {
      p.sent = next
      preview(next)
      onTime(next)
    }
  }
  function advance(e) {
    const p = drag.current
    if (!p || e.pointerId !== p.id) return
    p.clientX = e.clientX
    if (!p.moved && Math.abs(e.clientX - p.x) > 4) p.moved = true
    if (p.thumb && !p.moved) return
    if (!pending.current) pending.current = requestAnimationFrame(send)
  }
  function down(e) {
    if (e.button !== 0 || !e.isPrimary || drag.current) return
    const target = e.currentTarget
    const { left, width } = track.current.getBoundingClientRect()
    const offset = e.clientX - left - (minute / 1439) * width
    const thumb = Math.abs(offset) <= (e.pointerType === 'touch' ? 22 : 17)
    target.setPointerCapture(e.pointerId)
    target.focus({ preventScroll: true })
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, thumb, offset: thumb ? offset : 0 }
    advance(e)
  }
  function up(e) {
    const p = drag.current
    if (!p || p.id !== e.pointerId) return
    advance(e)
    if (p.thumb && !p.moved) {
      if (Math.abs(e.clientY - p.y) < 9) onToggle()
    } else {
      const next = position(p)
      if (next !== null) {
        onTime(next, true)
        p.sent = undefined
      }
    }
    stop()
  }
  function key(e) {
    const change = {
      ArrowUp: 15,
      ArrowRight: 15,
      ArrowDown: -15,
      ArrowLeft: -15,
      PageDown: -60,
      PageUp: 60,
      Home: -1440,
      End: 1440,
    }[e.key]
    if (e.key === ' ' || e.key === 'Enter') {
      if (!e.repeat) onToggle()
    } else if (Number.isFinite(change)) onTime(limit(minute + change), true)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <div
      data-time-track=""
      role="slider"
      aria-keyshortcuts="Enter Space"
      tabIndex={0}
      aria-label={t('Время на поляне', 'Clearing time')}
      aria-valuenow={minute}
      aria-valuetext={format(minute)}
      aria-valuemin={0}
      aria-valuemax={1439}
      aria-description={t(
        'Стрелки меняют время, Enter открывает погоду',
        'Arrows change time, Enter opens weather',
      )}
      aria-controls={expanded ? popup : undefined}
      title={t(
        'Перетащите для смены времени. Нажмите на кружок для выбора погоды.',
        'Drag to change time. Press the knob to choose weather.',
      )}
      onKeyDown={key}
      onPointerDown={down}
      onPointerMove={advance}
      onPointerUp={up}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onClick={(e) => {
        if (e.detail === 0) onToggle()
      }}
    >
      <span className="time-rail" ref={track}>
        {[0, 720, 1439].map((n) => (
          <span
            key={n}
            className="time-mark"
            aria-hidden="true"
            data-covered={Math.abs(minute - n) < 270 || undefined}
          >
            <Emblem mode={n === 720 ? 'sun' : 'moon'} />
          </span>
        ))}
        <span className="time-thumb" style={{ left: (minute / 1439) * 100 + '%' }}>
          {label}
        </span>
      </span>
    </div>
  )
}

export function TimeDial({
  lang,
  now,
  minute,
  automatic,
  weather = 'snow',
  onTime,
  onWeather,
  onAuto,
  onCancel,
}) {
  const root = useRef(null)
  const popup = useId()
  const panel = useId()
  const [compact, show] = useState(false)
  const [open, expand] = useState(false)
  const [scrub, preview] = useState(null)
  const display = scrub ?? minute
  const auto = automatic && scrub === null
  const t = (ru, en) => (lang === 'ru' ? ru : en)
  const night = display < 420 || display >= 1020
  const emblem = <Emblem mode={weather} night={night} />
  const title = t('Время и погода на поляне', 'Clearing time and weather')
  const sync = t('По местному времени', 'Use local time')
  function close(focus = false) {
    if (focus)
      root.current
        .querySelector(matchMedia(compactScreen).matches ? '.time-open' : '[data-time-track]')
        ?.focus({ preventScroll: true })
    show(false)
    expand(false)
  }
  useEffect(() => {
    const screen = matchMedia(compactScreen)
    // Keep the focused rail visible during a drag across the breakpoint.
    // In the other direction the launcher disappears, so focus the rail.
    function resize() {
      const inside = root.current.contains(document.activeElement)
      if (screen.matches && inside) show(true)
      else close(inside)
    }
    screen.addEventListener('change', resize)
    return () => screen.removeEventListener('change', resize)
  }, [])
  useEffect(() => {
    if (!open && !compact) return
    function leave(e) {
      if (!root.current?.contains(e.target)) close()
    }
    function escape(e) {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        close(true)
      }
    }
    document.addEventListener('pointerdown', leave, true)
    document.addEventListener('focusin', leave, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', leave, true)
      document.removeEventListener('focusin', leave, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open, compact])
  const toggle = () => expand((v) => !v)
  return (
    <div
      ref={root}
      className="time-dial"
      data-panel={compact || undefined}
      data-expanded={open || undefined}
      data-auto={auto || undefined}
      role="group"
      aria-label={title}
    >
      <button
        type="button"
        className="time-open"
        aria-label={compact ? t('Закрыть панель погоды', 'Close weather panel') : title}
        aria-expanded={compact}
        aria-controls={panel}
        title={title}
        onClick={() => (compact ? close() : show(true))}
      >
        {compact ? (
          <X size={25} aria-hidden />
        ) : (
          <>
            {emblem}
            <Emblem mode="clock" />
          </>
        )}
      </button>
      <div className="time-case" id={panel}>
        <div className="time-face">
          <div className="time-readout">
            <LocalTime lang={lang} now={now} selected={auto ? null : format(display)} />
            <button
              type="button"
              className="time-sync"
              title={auto ? t('Остановить время на поляне', 'Freeze clearing time') : sync}
              aria-label={t('Синхронизация времени', 'Time sync')}
              aria-pressed={auto}
              onClick={() => {
                if (!auto) onAuto()
                else onTime(minute, true)
              }}
            >
              <Emblem mode="clock" />
              {t('Авто', 'Auto')}
            </button>
            <button
              type="button"
              className="time-caption"
              aria-expanded={open}
              aria-controls={open ? popup : undefined}
              aria-label={t('Выбрать погоду', 'Choose weather') + ' · ' + t(...modes[weather])}
              onClick={toggle}
            >
              {t(...modes[weather])}
              <ChevronUp size={13} strokeWidth={3} aria-hidden />
            </button>
          </div>
          <Track
            {...{ onTime, onCancel, t, popup, preview }}
            minute={display}
            expanded={open}
            onToggle={toggle}
            label={emblem}
          />
        </div>
        {open && (
          <div className="time-skies" id={popup} role="group" aria-label={t('Погода', 'Weather')}>
            {Object.keys(modes).map((mode) => (
              <button
                type="button"
                key={mode}
                data-weather-choice={mode}
                aria-pressed={mode === weather}
                onClick={() => {
                  onWeather(mode)
                  close(true)
                }}
              >
                <Emblem mode={mode} night={night} />
                {t(...modes[mode])}
                {mode === weather && <Check size={12} strokeWidth={4} aria-hidden />}
              </button>
            ))}
            <button
              type="button"
              data-local-time=""
              aria-pressed={automatic}
              onClick={() => {
                onAuto()
                close(true)
              }}
            >
              <Emblem mode="clock" />
              <span>{sync}</span>
              {automatic && <Check size={14} strokeWidth={3} aria-hidden />}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
