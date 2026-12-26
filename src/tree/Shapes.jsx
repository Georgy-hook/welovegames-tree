import { useEffect, useRef, useState } from 'react'
import { shapes } from '../../shared/baubles.mjs'
import { Bauble, shapeNames } from './Bauble'
import { ChevronUp, Check, X } from 'lucide-react'

export default function Shapes({
  shape,
  setShape,
  entry,
  t,
  back,
  confirm,
  cancel,
  busy,
  offered,
  guided,
}) {
  const [expanded, show] = useState(false)
  const host = useRef(null)
  const toggle = useRef(null)
  useEffect(() => {
    if (!expanded) return
    const focused = host.current.querySelector('.shape-picker [aria-pressed=true]')
    focused?.focus({ preventScroll: true })
    function outside(e) {
      if (host.current?.contains(e.target)) return
      if (e.target.closest('.place')) {
        e.preventDefault()
        e.stopPropagation()
        back()
      }
      show(false)
    }
    function keys(e) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        show(false)
        requestAnimationFrame(() => toggle.current?.focus({ preventScroll: true }))
        return
      }
      const buttons = [...host.current.querySelectorAll('.shape-picker button')]
      const index = buttons.indexOf(document.activeElement)
      if (index === -1) return
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (step) {
        e.preventDefault()
        buttons[(index + step + buttons.length) % buttons.length]?.focus()
      }
    }
    document.addEventListener('keydown', keys, true)
    document.addEventListener('click', outside, true)
    return () => {
      document.removeEventListener('click', outside, true)
      document.removeEventListener('keydown', keys, true)
    }
  }, [expanded])
  const label = t('Форма', 'Shape')
  return (
    <div
      ref={host}
      className="place-help glass"
      data-expanded={expanded || undefined}
      data-offered={(offered && !expanded) || undefined}
    >
      {guided ? null : offered && !expanded ? (
        <span className="branch-hint glass" role="status">
          {t(
            'Здесь тесно. Свободная ветка подсвечена.',
            'Too crowded here. Try the highlighted branch.',
          )}
        </span>
      ) : (
        <span className="hang-instruction">{t('Нажмите на ветку', 'Tap a branch')}</span>
      )}
      <button
        ref={toggle}
        type="button"
        className="shape-toggle"
        disabled={busy}
        aria-expanded={expanded}
        aria-label={label + ' · ' + t(...shapeNames[shape])}
        onClick={() => show(!expanded)}
      >
        <Bauble entry={entry} shape={shape} size={34} />
        <span>{label}</span>
        <ChevronUp size={15} />
      </button>
      <button
        type="button"
        className="hang-yes"
        disabled={busy}
        onClick={confirm}
        aria-label={
          offered
            ? t('Повесить на подсвеченную ветку', 'Place on highlighted branch')
            : t('Повесить', 'Place')
        }
      >
        <Check size={offered ? 18 : 24} />
        {offered && t('Сюда', 'Here')}
      </button>
      <button type="button" disabled={busy} onClick={cancel} aria-label={t('Отмена', 'Cancel')}>
        <X />
      </button>
      {expanded && (
        <div className="shape-picker" role="group" aria-label={t('Форма игрушки', 'Ornament shape')}>
          {shapes.map((type) => (
            <button
              type="button"
              disabled={busy}
              key={type}
              title={t(...shapeNames[type])}
              aria-label={t(...shapeNames[type])}
              data-shape={type}
              aria-pressed={type === shape}
              onClick={() => {
                setShape(type)
                show(false)
                back()
              }}
            >
              <Bauble entry={entry} shape={type} size={type === 'classic' ? 34 : 42} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
