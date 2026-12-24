import React, { useLayoutEffect, useRef, useState } from 'react'
import { createMemoryInput, HINT } from '../../shared/memory.mjs'
import { Board } from './Board'
import './memory.css'

function message(g, t, spareMoves, left, pending) {
  if (g.blocked) return t('Не совпали', 'No match')
  if (pending.includes(HINT)) return t('Ищем пару…', 'Finding the match…')
  if (pending.length && (g.hintReady || g.hint != null)) return t('Открываем карты…', 'Turning cards…')
  if (g.hint != null) return t('Выберите подсвеченную карту', 'Select the highlighted card')
  if (g.hintReady) return t('Подсказка готова! Откройте карту', 'Hint ready! Open a card')
  if (spareMoves < 0)
    return left === 0
      ? t('Соберите как можно больше пар', 'Match as many as you can')
      : t('Собирайте пары за монеты', 'Keep matching for coins')
  if (spareMoves === 0) return t('Нужны пары без промахов', 'Match every remaining pair')
  if (!g.hintUsed) return t('Первая серия из 2 пар даст подсказку', 'First two in a row earn one hint')
  if (g.first != null) return t('Найдите вторую карту', 'Find the other card')
  return t('Откройте две карты', 'Open two cards')
}

export default function Memory({ g, move, t, faces, pad, left, inputRef }) {
  const suggested = useRef(null)
  const [pending, setPending] = useState([])
  const [input] = useState(() => createMemoryInput(setPending))
  const canHint =
    g.hintReady &&
    !pending.includes(HINT) &&
    (g.first == null ? pending.length === 1 : pending.every((i) => i === g.first))
  const hint = g.hint != null
  const spareMoves = (g.moves ?? Infinity) - g.tries - (8 - g.pairs)
  // A match leaves all other cards in place. A miss or hint changes what
  // a held tap would mean, so only those transitions invalidate it.
  const phase = (g.turn - g.pairs) * 4 + 2 * Number(g.blocked) + Number(g.hintUsed)

  useLayoutEffect(() => {
    input.sync(g, move)
  }, [input, g, move])
  useLayoutEffect(() => {
    function hide() {
      if (document.hidden) input.reset()
    }
    inputRef.current = input.press
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      inputRef.current = null
      input.reset(true)
    }
  }, [input, inputRef])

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
        <span className={g.streak > 1 ? 'memory-streak' : undefined}>
          {t('Серия', 'Streak')} <b key={g.streak}>{g.streak}</b>
        </span>
      </p>
      <Board
        columns={4}
        phase={phase}
        t={t}
        pad={pad}
        className="wg-grid wg-memory"
        aria-busy={pending.length > 0}
        data-blocked={g.blocked || undefined}
        aria-label={t('Пары, поле 4 на 4', 'Pairs, 4 by 4 board')}
      >
        {g.cards.map((v, i) => {
          const preview = g.hint === i
          const value = preview ? g.cards[g.first] : v
          const face = value ? faces[value - 1] : null
          const paired = v && g.cards.indexOf(v) !== g.cards.lastIndexOf(v)
          const card = t('Карточка ', 'Card ') + (i + 1)
          let className = v ? 'wg-face' : 'wg-back'
          let description = v ? card : undefined
          if (preview) {
            className = 'wg-face memory-preview'
            description = t('Подсказка. Выберите эту карту', 'Hint. Select this card')
          } else if (paired) {
            className = 'wg-face wg-paired'
            description = t('Пара найдена', 'Matched')
          }
          return (
            <button
              key={i}
              ref={preview ? suggested : undefined}
              type="button"
              className={className}
              aria-disabled={!!v || g.blocked || pending.includes(i) || pending.includes(HINT)}
              data-pending={pending.includes(i) || undefined}
              aria-label={face ? face.name : card}
              aria-description={description}
              onClick={() => input.press(i)}
            >
              <img
                key={v}
                alt=""
                draggable="false"
                src={face?.image || g.pictures.card}
                onError={(e) => {
                  if (face?.fallback && e.currentTarget.getAttribute('src') !== face.fallback)
                    e.currentTarget.src = face.fallback
                }}
              />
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
          <span data-ready={g.hintReady || hint || undefined}>
            {message(g, t, spareMoves, left, pending)}
          </span>
        )}
      </div>
      <small>
        {t('Нажмите на карты или используйте стрелки и Enter.', 'Tap cards or use arrows and Enter.')}
      </small>
    </>
  )
}
