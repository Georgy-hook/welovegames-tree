import React, { useEffect, useRef, useState, useId } from 'react'
import { Check, ChevronDown, Clock3, CloudFog, CloudSnow } from 'lucide-react'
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
  if (mode === 'fog') return <CloudFog aria-hidden size={23} />
  if (mode === 'blizzard') return <CloudSnow aria-hidden size={23} />
  return (
    <img
      alt=""
      width="24"
      height="24"
      src={'/hud/' + (mode === 'clear' ? (night ? 'moon' : 'sun') : 'snow') + '.webp'}
    />
  )
}

// Capturing the whole track lets a thumb continue beyond either edge, even
// as its own target moves. Remember every crossing of the drag threshold.
function Track({ minute, onTime, preview, t, label, onToggle, expanded, popup }) {
  const drag = useRef(null)
  const pending = useRef(0)
  const track = useRef(null)
  function stop(e) {
    if (e && drag.current?.id !== e.pointerId) return
    if (drag.current) preview(null)
    drag.current = null
    cancelAnimationFrame(pending.current)
    pending.current = 0
  }
  useEffect(() => {
    const cancel = () => stop()
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('blur', cancel)
      stop()
    }
  }, [])
  function send() {
    pending.current = 0
    const p = drag.current
    if (p && p.next !== p.sent) {
      p.sent = p.next
      preview(p.next)
      onTime(p.next)
    }
  }
  function advance(e) {
    const p = drag.current
    if (!p || p.id !== e.pointerId) return
    if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5) p.moved = true
    if (p.thumb && !p.moved) return
    p.next = limit((1439 * (e.clientX - p.left - p.offset)) / p.width)
    if (!pending.current) pending.current = requestAnimationFrame(send)
  }
  function down(e) {
    if (e.button !== 0 || !e.isPrimary || drag.current) return
    const target = e.currentTarget
    const { left, width } = track.current.getBoundingClientRect()
    const offset = e.clientX - left - (minute / 1439) * width
    const thumb = Math.abs(offset) <= 20
    target.setPointerCapture(e.pointerId)
    target.focus({ preventScroll: true })
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      thumb,
      width,
      left,
      offset: thumb ? offset : 0,
    }
    advance(e)
  }
  function up(e) {
    const p = drag.current
    if (!p || p.id !== e.pointerId) return
    advance(e)
    if (p.thumb && !p.moved) onToggle()
    else {
      // Commit the exact final value even if lighting was frame-limited.
      onTime(p.next, true)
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
        <span className="time-thumb" style={{ left: (minute / 1439) * 100 + '%' }}>
          {label}
        </span>
      </span>
    </div>
  )
}

export function TimeDial({ lang, minute, automatic, weather = 'snow', onTime, onWeather, onAuto }) {
  const root = useRef(null)
  const popup = useId()
  const [compact, show] = useState(false)
  const [open, expand] = useState(false)
  // Move at pointer cadence while the valley limits expensive lighting updates.
  const [scrub, preview] = useState(null)
  const display = scrub ?? minute
  const t = (ru, en) => (lang === 'ru' ? ru : en)
  const night = display < 420 || display >= 1020
  const emblem = <Emblem mode={weather} night={night} />
  const title = t('Время и погода на поляне', 'Clearing time and weather')
  function close(focus = false) {
    if (focus)
      root.current
        .querySelector(compact ? '.time-open' : '[data-time-track]')
        ?.focus({ preventScroll: true })
    show(false)
    expand(false)
  }
  useEffect(() => {
    if (!open && !compact) return
    function leave(e) {
      if (!root.current?.contains(e.target)) close()
    }
    function escape(e) {
      if (e.key === 'Escape') {
        e.preventDefault()
        close(true)
      }
    }
    const screen = matchMedia('(max-width:999px), (max-height:455px)')
    const resize = () => close()
    screen.addEventListener('change', resize)
    document.addEventListener('pointerdown', leave, true)
    document.addEventListener('focusin', leave, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      screen.removeEventListener('change', resize)
      document.removeEventListener('pointerdown', leave, true)
      document.removeEventListener('focusin', leave, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open, compact])
  const toggle = () => expand((v) => !v)
  return (
    <>
      <LocalTime lang={lang} />
      <div
        ref={root}
        className="time-dial"
        data-panel={compact || undefined}
        data-expanded={open || undefined}
        data-auto={automatic || undefined}
        role="group"
        aria-label={title}
      >
        <button
          type="button"
          className="time-open"
          aria-label={title}
          aria-expanded={compact}
          title={title}
          onClick={() => (compact ? close() : show(true))}
        >
          {emblem}
          <Clock3 size={15} aria-hidden />
        </button>
        <div className="time-case">
          <button
            className="time-caption"
            type="button"
            aria-expanded={open}
            aria-controls={open ? popup : undefined}
            aria-label={t('Выбрать погоду', 'Choose weather') + ' · ' + t(...modes[weather])}
            onClick={toggle}
          >
            <span
              title={
                automatic
                  ? t('По местному времени', 'Local time')
                  : t('Время на поляне', 'Clearing time')
              }
            >
              {automatic && scrub === null ? (
                <>
                  <Clock3 size={13} aria-hidden />
                  {t('Авто', 'Auto')} <span className="local-dial-readout">{format(minute)}</span>
                </>
              ) : (
                format(display)
              )}
            </span>
            {t(...modes[weather])}
            <ChevronDown size={14} aria-hidden />
          </button>
          <Track
            {...{ onTime, t, popup, preview }}
            minute={display}
            expanded={open}
            onToggle={toggle}
            label={emblem}
          />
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
                  {mode === weather && <Check size={14} aria-hidden />}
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
                <Clock3 size={17} aria-hidden />
                {t('По местному времени', 'Use local time')}
                {automatic && <Check size={15} aria-hidden />}
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
