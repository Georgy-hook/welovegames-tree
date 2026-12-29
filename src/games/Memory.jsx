import React, { useLayoutEffect, useRef, useState } from 'react'
import { Check, Eye, Sparkles, X } from 'lucide-react'
import { canRequestMemoryHint, createMemoryInput, HINT, MISS_MS } from '../../shared/memory.mjs'
import { motionAllowed } from '../motion'
import { Board } from './Board'
import { replaceMemoryFace } from './memoryFaces'
import './memory.css'
import './memory-motion.css'

// Each flip can finish independently of the next tap. In particular, a
// second pair can start before the first two cards have finished jumping.
function useMemoryFx({ id, silent, memoryFx }) {
  const [playing, setPlaying] = useState([])
  useLayoutEffect(() => {
    function clear() {
      setPlaying([])
    }
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    document.addEventListener('visibilitychange', clear)
    preference.addEventListener('change', clear)
    return () => {
      document.removeEventListener('visibilitychange', clear)
      preference.removeEventListener('change', clear)
    }
  }, [])
  useLayoutEffect(() => {
    if (silent || !motionAllowed()) {
      setPlaying((active) => (active.length ? [] : active))
      return
    }
    if (!memoryFx) return
    const { outcome, flip } = memoryFx
    // Keep a miss through the automatic close. If either card is selected
    // immediately afterwards, the new flip takes precedence over that close.
    const duration = outcome === 'open' ? 175 : outcome === 'miss' ? MISS_MS + 180 : flip ? 620 : 505
    const event = { ...memoryFx, id, until: performance.now() + duration }
    setPlaying((active) => [event, ...active.filter((fx) => fx.id === id && fx.key !== event.key)])
  }, [id, silent, memoryFx])
  useLayoutEffect(() => {
    if (!playing.length) return
    const next = Math.min(...playing.map((fx) => fx.until))
    const timer = setTimeout(
      () => {
        const now = Math.max(next, performance.now())
        setPlaying((active) => active.filter((fx) => fx.until > now))
      },
      Math.ceil(next - performance.now()),
    )
    return () => clearTimeout(timer)
  }, [playing])
  return playing
}

function message(g, t, spareMoves, left, pending, seen) {
  if (g.finishing && g.pairs === 8) return t('Все пары найдены!', 'All pairs matched!')
  if (g.finishing && !g.blocked) return t('Пара найдена!', 'Matched!')
  if (g.blocked && pending.length) return t('Следующая карта — ', 'Next card is ') + (pending[0] + 1)
  if (g.blocked) return t('Не совпали', 'No match')
  if (pending.includes(HINT)) return t('Ищем пару…', 'Finding the match…')
  if (pending.length && (g.hintReady || g.hint != null)) return t('Открываем карты…', 'Turning cards…')
  if (g.hint != null) return t('Выберите подсвеченную карту', 'Select the highlighted card')
  if (g.pairs === 7) return t('Осталась одна пара!', 'One last pair!')
  if (g.hintReady) return t('Подсказка готова! Откройте карту', 'Hint ready! Open a card')
  if (spareMoves < 0)
    return left === 0
      ? t('Соберите как можно больше пар', 'Match as many as you can')
      : t('Ещё можно заработать монеты', 'You can still earn coins')
  if (spareMoves === 0) return t('Нужны пары без промахов', 'Match every remaining pair')
  if (!g.hintUsed && g.streak === 1)
    return t('Ещё пара подряд — и подсказка!', 'One more in a row for a hint!')
  if (g.first != null) return t('Найдите вторую карту', 'Find the other card')
  if (seen && !g.streak)
    return (
      <>
        <Eye size={16} aria-hidden="true" /> {t('Эти карты вы уже видели', 'Cards you’ve seen before')}
      </>
    )
  if (!g.hintUsed) return t('Две пары подряд дают подсказку', 'Two pairs in a row earn a hint')
  return t('Откройте две карты', 'Open two cards')
}

export default function Memory({ g, move, t, faces, pad, left, inputRef }) {
  const suggested = useRef(null)
  const playing = useMemoryFx(g)
  const reward = playing.find((fx) => fx.outcome === 'pair' && fx.streak === g.streak)
  const [pictures, setPictures] = useState(faces)
  const [{ pending, buffering, buffered, seen }, setInput] = useState({
    pending: [],
    buffered: false,
    seen: 0,
  })
  const [input] = useState(() =>
    createMemoryInput((pending, buffering, buffered, seen) =>
      setInput({ pending, buffering, buffered, seen }),
    ),
  )
  const canHint = !g.finishing && canRequestMemoryHint(g, pending)
  const hint = g.hint != null
  const spareMoves = (g.moves ?? Infinity) - g.tries - (8 - g.pairs)
  // Only a press on a closed card in the grace window can span unlock.
  // Once one finger has queued a card, invalidate other held contacts.
  const phase = (g.turn - g.pairs) * 8 + 2 * Number(buffered) + Number(g.hintUsed)
  const full = pending.length + Number(g.first != null) >= 4

  useLayoutEffect(() => {
    if (!g.finishing) input.sync(g, move)
  }, [input, g, move])
  useLayoutEffect(() => {
    if (g.finishing) {
      input.reset()
      return
    }
    function hide() {
      if (document.hidden) input.suspend()
    }
    inputRef.current = input.press
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      inputRef.current = null
      input.reset(true)
    }
  }, [input, inputRef, g.finishing])

  useLayoutEffect(() => {
    const target = suggested.current
    if (!target) return
    const active = document.activeElement
    if (
      active === document.body ||
      target.closest('.wg-stage')?.contains(active) ||
      active?.closest('.wg-pad-switch')
    )
      target.focus({ preventScroll: true })
  }, [g.hint])

  return (
    <>
      <p className="wg-stats memory-stats" aria-live="polite" aria-atomic="true">
        <span>
          {t('Пары', 'Pairs')} <b>{g.pairs}/8</b>
        </span>
        <span className={spareMoves <= 0 ? 'memory-tight' : undefined}>
          {t('Ходы', 'Moves')} <b>{g.moves ? g.tries + '/' + g.moves : g.tries}</b>
        </span>
        <span
          className={g.streak > 1 ? 'memory-streak' : undefined}
          data-streak={g.streak}
          data-tier={reward?.tier}
          data-instant={reward?.flip === false || undefined}
        >
          {t('Серия', 'Streak')}{' '}
          <b key={g.streak}>
            {g.streak > 1 && <span aria-hidden="true">×</span>}
            {g.streak}
          </b>
        </span>
      </p>
      <Board
        kind={g.kind}
        columns={4}
        phase={g.blocked ? phase + 4 : phase}
        t={t}
        pad={pad}
        className="wg-grid wg-memory"
        aria-busy={pending.length > 0}
        data-blocked={g.blocked || undefined}
        data-buffering={buffering || undefined}
        data-final={g.pairs === 7 || undefined}
        style={{ '--memory-cover': 'url(' + JSON.stringify(g.pictures.card) + ')' }}
        aria-label={t('Пары, поле 4 на 4', 'Pairs, 4 by 4 board')}
      >
        {g.cards.map((v, i) => {
          const preview = g.hint === i
          const value = preview ? g.cards[g.first] : v
          const face = value ? pictures[value - 1] : null
          const paired = v && g.cards.indexOf(v) !== g.cards.lastIndexOf(v)
          const card = t('Карточка ', 'Card ') + (i + 1)
          const waiting = pending.includes(i)
          const hit = playing.find((fx) => fx.card === i || fx.first === i)
          const fx = face && (hit?.outcome !== 'miss' || g.blocked) ? hit : null
          const partner = fx?.card === i ? fx.first : fx?.card
          const leftCard =
            fx?.first != null && (i % 4 < partner % 4 || (i % 4 === partner % 4 && i === fx.first))
          const opening =
            fx &&
            ((fx.flip && fx.card === i) || playing.some((a) => a.outcome === 'open' && a.card === i))
          let className = v ? 'wg-face' : 'wg-back'
          let description = v ? card : undefined
          let Mark
          if (preview) {
            Mark = Sparkles
            className = 'wg-face memory-preview'
            description = t('Подсказка. Выберите эту карту', 'Hint. Select this card')
          } else if (paired) {
            Mark = Check
            className = 'wg-face wg-paired'
            description = t('Пара найдена', 'Matched')
          } else if (g.blocked && v) {
            Mark = X
            description = card + t('. Не совпали', '. No match')
          } else if (!v && !waiting && seen & (1 << i)) {
            Mark = Eye
            description = t('Уже открывали', 'Previously opened')
          }
          if (waiting)
            description = g.blocked ? t('Следующая карта', 'Next card') : t('Открывается', 'Turning')
          const disabled =
            g.finishing || !!v || (g.blocked && !buffering) || waiting || pending.includes(HINT) || full
          return (
            <button
              key={i}
              ref={preview ? suggested : undefined}
              type="button"
              className={className}
              aria-disabled={disabled}
              data-phase={buffering && !v ? phase : undefined}
              data-pending={waiting || undefined}
              data-memory-fx={fx?.outcome}
              data-opening={opening || undefined}
              data-closing={(!face && !waiting && hit?.outcome === 'miss') || undefined}
              data-instant={fx?.flip === false || undefined}
              data-left-card={leftCard || undefined}
              data-tier={fx?.tier || undefined}
              aria-label={face ? face.name : card}
              aria-description={description}
              onClick={() => !g.finishing && input.press(i)}
            >
              <span className="memory-tile" aria-hidden="true">
                <span className="memory-face">
                  {face?.letter ? (
                    <b
                      aria-hidden="true"
                      style={{ color: '#112745', fontSize: 'clamp(18px, 5cqw, 30px)' }}
                    >
                      {face.letter}
                    </b>
                  ) : (
                    <img
                      key={face?.image || g.pictures.card}
                      alt=""
                      draggable="false"
                      src={face?.image || g.pictures.card}
                      onError={() => {
                        if (face) setPictures((prev) => replaceMemoryFace(prev, value, face, t))
                      }}
                    />
                  )}
                  {Mark && <Mark aria-hidden="true" className="memory-mark" strokeWidth={2.6} />}
                </span>
              </span>
              {fx?.tier > 0 && (
                <span
                  className="memory-sparks"
                  aria-hidden="true"
                  style={{ '--frost': Math.max(0, fx.streak - 4) }}
                >
                  <i />
                  {fx.tier >= 2 && <i />}
                  {fx.tier >= 3 && <i />}
                  {fx.tier >= 4 && <i />}
                </span>
              )}
            </button>
          )
        })}
      </Board>
      <div className="memory-note" role="status">
        {canHint ? (
          <button type="button" aria-keyshortcuts="H" onClick={() => input.press(HINT)}>
            {t('Показать пару', 'Show match')} <kbd>H</kbd>
          </button>
        ) : (
          <span data-ready={(!g.blocked && (g.hintReady || hint || g.pairs === 7)) || undefined}>
            {message(g, t, spareMoves, left, pending, seen)}
          </span>
        )}
      </div>
      <small>
        {t('Нажмите на карты или используйте стрелки и Enter.', 'Tap cards or use arrows and Enter.')}
      </small>
    </>
  )
}
