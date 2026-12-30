import { Check, ChevronRight, Dices, Palette } from 'lucide-react'
import { finishColors, finishNames, finishes, shapes } from '../../shared/baubles.mjs'
import { Bauble, shapeNames } from './Bauble'
import './ornament-choices.css'

export function FinishChip({ finish, checked }) {
  return (
    <span
      className="glass-chip"
      style={finishColors[finish] ? { '--chip': finishColors[finish] } : undefined}
      aria-hidden="true"
    >
      {finish === 'original' ? <Palette size={19} /> : checked && <Check size={17} strokeWidth={3.5} />}
    </span>
  )
}

// The shelf and the branch picker use the same seven forms, swatches and labels.
export function Choices({ colors, entry, shape, finish, busy, onSelect, t }) {
  return (colors ? finishes : shapes).map((value) => {
    const active = value === (colors ? finish : shape)
    const label = t(...(colors ? finishNames : shapeNames)[value])
    return (
      <button
        key={value}
        type="button"
        disabled={busy}
        title={label}
        aria-label={label}
        data-shape={colors ? undefined : value}
        data-finish={colors ? value : undefined}
        aria-pressed={active}
        onClick={() => onSelect(value)}
      >
        {colors ? (
          <FinishChip finish={value} checked={active} />
        ) : (
          <Bauble entry={entry} shape={value} finish={finish} size={value === 'classic' ? 34 : 42} />
        )}
      </button>
    )
  })
}

export function StyleButton({ t, onClick, busy, buttonRef }) {
  return (
    <button type="button" className="shape-hint" ref={buttonRef} disabled={busy} onClick={onClick}>
      <span className="glass-samples" aria-hidden="true">
        <FinishChip finish="ruby" />
        <FinishChip finish="amber" />
        <FinishChip finish="ice" />
      </span>
      {t('Форма и цвет', 'Shape & colour')}
      <ChevronRight size={17} aria-hidden="true" />
    </button>
  )
}

function different(options, current) {
  const values = options.slice(1).filter((value) => value !== current)
  return values[Math.floor(Math.random() * values.length)]
}

export function OrnamentEditor({ entry, draft, change, apply, undo, busy, dirty, shared, t }) {
  const { shape, finish } = draft
  const options = { entry, shape, finish, busy, t }
  const shuffle = t('Случайная форма и цвет', 'Random shape and colour')
  return (
    <section className="ornament-editor" aria-label={t('Форма и цвет', 'Shape & colour')}>
      <div className="style-caption">
        <span>
          {t('Форма', 'Shape')} <strong>{t(...shapeNames[shape])}</strong>
        </span>
        <button
          type="button"
          className="mix-glass"
          title={shuffle}
          aria-label={shuffle}
          disabled={busy}
          onClick={() =>
            change({ shape: different(shapes, shape), finish: different(finishes, finish) })
          }
        >
          <Dices size={20} aria-hidden="true" />
        </button>
      </div>
      <div className="style-forms" role="group" aria-label={t('Форма', 'Shape')}>
        <Choices {...options} onSelect={(shape) => change({ shape })} />
      </div>
      <div className="style-caption">
        <span>
          {t('Стекло', 'Glass')} <strong>{t(...finishNames[finish])}</strong>
        </span>
      </div>
      <div className="style-colors" role="group" aria-label={t('Цвет стекла', 'Glass colour')}>
        <Choices {...options} colors onSelect={(finish) => change({ finish })} />
      </div>
      {shared && (
        <small className="copy-hint">
          {t('Копия на общей ёлке останется прежней.', 'The copy on the shared tree stays as it is.')}
        </small>
      )}
      <div className="style-actions">
        <button type="button" className="btn soft" disabled={busy} onClick={undo}>
          {t('Отмена', 'Cancel')}
        </button>
        <button type="button" className="btn" disabled={busy || !dirty} onClick={apply}>
          <Check size={18} aria-hidden="true" />
          {t('Сохранить', 'Save')}
        </button>
      </div>
    </section>
  )
}
