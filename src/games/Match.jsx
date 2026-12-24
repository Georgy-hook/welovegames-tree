import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import Board from './Board'
import { matchFaces } from './faces'
import './match-extras.css'

export default function Match({ g, move, t, catalog = [], pad }) {
  const queued = useRef(null)
  const [failed, setFailed] = useState([])
  const [hover, setHover] = useState(null)
  const [focus, setFocus] = useState(null)
  const [miss, setMiss] = useState(null)
  const faces = matchFaces(catalog, failed, t)
  const groups = useMemo(() => {
    const cells = []
    for (const group of g.choices) for (const i of group) cells[i] = group
    return cells
  }, [g.choices])
  const active = hover ?? focus
  const highlighted = groups[active?.cell]
  const invalid = miss?.turn === g.turn
  const hint = invalid && g.choices.find(([i]) => g.board[i] === g.bonus)
  const points = (group) => group.length * (g.allBonus || g.board[group[0]] === g.bonus ? 2 : 1)
  const unlocks = (group) =>
    group?.length >= g.bonusSize && g.turn + 1 < g.moves && g.score + points(group) < g.goal
  // Keep the gain visible after a refill, even if a new group lands under the cursor.
  const preview = !invalid && active?.turn === g.turn && highlighted ? points(highlighted) : 0
  const total = g.score + preview
  const any = t('Все ×2', 'All ×2')
  const remaining = g.goal - g.score
  const feedback = g.reset
    ? t('Новое поле', 'New board')
    : g.turn + 1 === g.moves
      ? t(`Нужно ${remaining}`, `Need ${remaining}`)
      : g.allBonus && any

  // A tap on the new board while tiles are falling selects the next
  // group. Only one choice belongs to this turn, even on a double tap.
  useLayoutEffect(() => {
    function discard() {
      clearTimeout(queued.current?.timer)
      queued.current = null
    }
    function hide() {
      if (document.hidden) discard()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      discard()
      document.removeEventListener('visibilitychange', hide)
    }
  }, [g.id, g.turn])
  function choose(i) {
    if (document.hidden || queued.current) return
    const input = (queued.current = {})
    function send() {
      if (queued.current !== input || document.hidden) return
      move(i)
      // Allow retry after transport trouble without replaying stale input.
      input.timer = setTimeout(() => {
        queued.current = null
      }, 1200)
    }
    const now = performance.now()
    const wait = g.turn ? Math.min(g.received + 222, g.end - g.latency - 20) - now : 0
    if (wait > 0) input.timer = setTimeout(send, Math.ceil(wait))
    else send()
  }

  function cycleGroup(e) {
    if (e.key !== 'PageDown' && e.key !== 'PageUp') return
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing || e.defaultPrevented) return
    e.preventDefault()
    const from = g.choices.indexOf(groups[focus?.cell])
    const count = g.choices.length
    const next = e.key === 'PageDown' ? (from + 1) % count : from <= 0 ? count - 1 : from - 1
    const cell = g.choices[next][0]
    setHover(null)
    setFocus({ cell, turn: g.turn })
    e.currentTarget.children[cell].focus({ preventScroll: true })
  }

  function face(i) {
    return (
      <img
        src={faces[i].image}
        alt=""
        draggable={false}
        onError={() => setFailed((prev) => (prev.includes(i) ? prev : [...prev, i]))}
      />
    )
  }
  // Moving focus or hovering updates the preview, never the pictures.
  const sprites = useMemo(
    () =>
      g.board.map((v, i) => {
        const distance = g.reset ? 6 : g.fall?.[i]
        return (
          <span
            style={
              distance
                ? {
                    '--column': i % 6,
                    '--drop': `calc(${-distance} * (100% + var(--match-space) + 2px))`,
                  }
                : undefined
            }
            className={distance ? 'match-drop' : ''}
          >
            {face(v)}
          </span>
        )
      }),
    [g, failed],
  )
  return (
    <>
      <div className="match-stats" aria-live="polite">
        <span
          className="match-progress"
          style={{
            '--score': `${(g.score / g.goal) * 100}%`,
            '--projected': `${Math.min(100, (total / g.goal) * 100)}%`,
          }}
        >
          {t('Очки', 'Score')}{' '}
          <b>
            {g.score}/{g.goal}
          </b>
        </span>
        <span
          className="match-request"
          role="img"
          data-all={g.allBonus || undefined}
          aria-label={g.allBonus ? any : t('Бонус за ', 'Bonus for ') + faces[g.bonus].name + ' ×2'}
        >
          <span>
            {t('Бонус', 'Bonus')} {face(g.bonus)} ×2
          </span>
          {g.allBonus && <b>{any}</b>}
        </span>
        <span>
          {t('Ходы', 'Moves')} <b>{g.moves - g.turn}</b>
        </span>
      </div>
      <Board
        columns={6}
        phase={g.turn}
        pad={pad}
        t={t}
        className="wg-grid wg-match"
        data-odd={g.turn % 2 === 1 || undefined}
        aria-label={t('Смайлики, поле 6 на 6', 'Emotes, 6 by 6 board')}
        aria-keyshortcuts="PageUp PageDown"
        aria-description={t(
          'Стрелки или WASD — по клеткам. Page Up и Page Down — по группам. Enter или пробел — выбрать.',
          'Arrows or WASD move between cells. Page Up and Page Down cycle groups. Enter or Space selects.',
        )}
        onKeyDown={cycleGroup}
        onPointerLeave={() => setHover(null)}
        onPointerCancel={() => setHover(null)}
        onBlur={() => setFocus(null)}
      >
        {g.board.map((v, i) => {
          const group = groups[i]
          return (
            <button
              key={i}
              aria-label={
                faces[v].name +
                ', ' +
                (Math.floor(i / 6) + 1) +
                ', ' +
                ((i % 6) + 1) +
                (group ? ', +' + points(group) : '') +
                (unlocks(group) ? t(', следующий ход для всех ×2', ', all emotes ×2 next move') : '')
              }
              aria-disabled={!group}
              data-face={v}
              data-hint={(group && group === hint) || undefined}
              className={
                group && group === highlighted
                  ? 'match-group'
                  : invalid && miss.cell === i
                    ? 'match-miss'
                    : ''
              }
              onFocus={() => {
                if (miss?.cell !== i) setMiss(null)
                setFocus({ cell: i, turn: g.turn })
                setHover(null)
              }}
              onPointerEnter={(event) => {
                if (event.pointerType === 'touch') return
                if (group) setMiss(null)
                setHover({ cell: i, turn: g.turn })
              }}
              onClick={() => {
                if (!group) return setMiss({ turn: g.turn, cell: i })
                setHover(null)
                choose(i)
              }}
            >
              {sprites[i]}
            </button>
          )
        })}
      </Board>
      <div className="match-note">
        <div className="match-result" role="status">
          {invalid ? (
            t('Нужно три рядом', 'Find 3 together')
          ) : preview ? (
            <span aria-hidden="true">
              +{preview} → {unlocks(highlighted) ? any : `${total}/${g.goal}`}
            </span>
          ) : g.turn > 0 ? (
            <b key={g.turn}>
              +{g.gain} {feedback && '· ' + feedback}
            </b>
          ) : (
            t('3+ рядом', 'Match 3+') + ' · ' + g.bonusSize + '+ → ×2'
          )}
        </div>
        <span className="wg-hint">
          {t(
            `Соберите 3+ одинаковых смайлика, касающихся сторонами. Группа из ${g.bonusSize}+ удвоит очки за следующий ход.`,
            `Tap 3+ matching emotes connected along their sides. Clear ${g.bonusSize}+ to double your next move.`,
          )}
        </span>
      </div>
    </>
  )
}
