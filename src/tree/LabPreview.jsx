import { useLayoutEffect, useRef } from 'react'
import { Check, ChevronLeft, ChevronRight, Clock3 } from 'lucide-react'
import { mutationFor } from '../../shared/world-lab.mjs'
import { CloseIcon } from '../FlipIcon'
import { playFx } from '../music/effects.js'
import { Timer } from '../social/Common'
import './lab-preview.css'

export default function LabPreview({ ctx, choice, onChoose, onBack, onClose }) {
  const { lab, me, t, clockOffset = 0 } = ctx
  const panel = useRef(null)
  const swipe = useRef(null)
  const choices = [...lab.options, 'keep']
  const index = choices.indexOf(choice)
  const form = mutationFor(choice)
  const title = form ? t(form.ru, form.en) : t('Текущая ёлка', 'Current tree')
  const ballot = me.ballot?.round === lab.round && me.ballot.key
  const mine = ballot === choice
  const caption = mine ? t('Мой голос', 'My vote') : t('Примерка', 'Preview')
  const back = ballot ? t('К результатам', 'View results') : t('К голосованию', 'Back to vote')
  useLayoutEffect(() => {
    panel.current?.focus({ preventScroll: true })
  }, [])

  // Keep the arrow shortcuts scoped to the controls. Elsewhere the same
  // keys pan the zoomed camera, browse ornaments or move the chat caret.
  function browse(i, sound = false) {
    const key = choices[(i + choices.length) % choices.length]
    if (key === choice) return
    if (sound) playFx('tap', { scope: 'ui', volume: 0.65 })
    onChoose(key)
  }
  function keys(e) {
    if (
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.shiftKey
    )
      return
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault()
    const next = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      Home: 0,
      End: choices.length - 1,
    }[e.key]
    if (!Number.isInteger(next)) return
    e.preventDefault()
    if (!e.repeat) browse(next, true)
  }
  function start(e) {
    swipe.current = null
    if (!e.isPrimary || e.button !== 0 || e.pointerType === 'mouse') return
    e.currentTarget.setPointerCapture(e.pointerId)
    swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
  }
  function finish(e) {
    const point = swipe.current
    swipe.current = null
    if (point?.id !== e.pointerId) return
    const dx = e.clientX - point.x
    if (Math.abs(dx) >= Math.max(28, Math.abs(e.clientY - point.y) * 1.5))
      browse(index + (dx < 0 ? 1 : -1), true)
  }

  return (
    <section
      ref={panel}
      role="group"
      tabIndex={-1}
      className="lab-preview"
      data-lab-preview={choice}
      data-preview-voted={mine || undefined}
      data-tone={form?.genome.color}
      aria-label={t('Примерка мутации. Видна только вам.', 'Mutation preview. Only you can see it.')}
      aria-keyshortcuts="ArrowLeft ArrowRight Home End"
      onKeyDown={keys}
    >
      <div className="lp-picker glass">
        <button
          type="button"
          data-preview-step="prev"
          onClick={() => browse(index - 1)}
          aria-label={t('Предыдущий вариант', 'Previous option')}
        >
          <ChevronLeft size={25} aria-hidden="true" />
        </button>
        <div
          className="lp-label"
          onPointerDown={start}
          onPointerUp={finish}
          onLostPointerCapture={() => {
            swipe.current = null
          }}
        >
          <div className="lp-meta">
            {mine && <Check size={15} strokeWidth={3} aria-hidden="true" />}
            <span className="lp-caption">{caption}</span>
            <span>
              {index + 1}/{choices.length}
            </span>
            <span role="timer" aria-label={t('До конца голосования', 'Voting ends in')}>
              <Clock3 size={13} aria-hidden="true" />
              <Timer until={lab.endsAt} offset={clockOffset} />
            </span>
          </div>
          <div role="status" aria-atomic="true">
            <span className="sr-only">
              {caption} · {index + 1}/{choices.length} ·{' '}
            </span>
            <b key={choice}>{title}</b>
          </div>
        </div>
        <button
          type="button"
          data-preview-step="next"
          onClick={() => browse(index + 1)}
          aria-label={t('Следующий вариант', 'Next option')}
        >
          <ChevronRight size={25} aria-hidden="true" />
        </button>
      </div>
      <button
        type="button"
        data-preview-back
        onClick={() => onBack()}
        aria-haspopup="dialog"
        aria-label={back}
      >
        <span>{back}</span>
        <span>{ballot ? t('Итоги', 'Results') : t('К выбору', 'Ballot')}</span>
      </button>
      <button
        type="button"
        className="close"
        data-preview-close
        onClick={() => onClose()}
        aria-label={t('Закрыть примерку', 'Close preview')}
      >
        <CloseIcon />
      </button>
    </section>
  )
}
