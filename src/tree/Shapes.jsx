import { useEffect, useRef, useState } from 'react'
import { finishNames } from '../../shared/baubles.mjs'
import { Choices, FinishChip } from './OrnamentChoices'
import { Bauble, shapeNames } from './Bauble'
import { ChevronUp, Check, X } from 'lucide-react'

export default function Shapes({
  shape,
  setShape,
  finish,
  setFinish,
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
  const shapeButton = useRef(null)
  const finishButton = useRef(null)
  const colors = expanded === 'finish'
  useEffect(() => {
    if (!expanded) return
    const toggle = colors ? finishButton : shapeButton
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
  }, [expanded, colors])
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
        ref={shapeButton}
        type="button"
        className="shape-toggle"
        disabled={busy}
        aria-expanded={expanded === 'shape'}
        aria-label={label + ' · ' + t(...shapeNames[shape])}
        onClick={() => show(expanded === 'shape' ? false : 'shape')}
      >
        <Bauble entry={entry} shape={shape} finish={finish} size={34} />
        <span>{label}</span>
        <ChevronUp size={15} />
      </button>
      <button
        type="button"
        ref={finishButton}
        className="finish-toggle"
        disabled={busy}
        aria-expanded={colors}
        aria-label={t('Цвет стекла', 'Glass colour') + ' · ' + t(...finishNames[finish])}
        title={t('Цвет стекла', 'Glass colour') + ' · ' + t(...finishNames[finish])}
        onClick={() => show(colors ? false : 'finish')}
      >
        <FinishChip finish={finish} />
        <span>{t('Цвет', 'Colour')}</span>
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
        <div
          className="shape-picker"
          role="group"
          data-finish-picker={colors || undefined}
          aria-label={colors ? t('Цвет стекла', 'Glass colour') : t('Форма игрушки', 'Ornament shape')}
        >
          <Choices
            {...{ colors, entry, shape, finish, busy, t }}
            onSelect={(value) => {
              if (colors) setFinish(value)
              else setShape(value)
              show(false)
              back()
            }}
          />
        </div>
      )}
    </div>
  )
}
