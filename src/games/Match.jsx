import React, { useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Board from './Board'
import { ArcadeFeedback } from './arcadeSounds'
import { createMatchInput, matchPlans, matchSelection } from '../../shared/match-input.mjs'
import { matchFaces } from './faces'
import './match-extras.css'

export default function Match({ g, move, t, catalog = [], pad }) {
  const play = useContext(ArcadeFeedback)
  const [pending, setPending] = useState(null)
  const [input] = useState(() => createMatchInput(setPending))
  const [failed, setFailed] = useState([])
  const [hover, setHover] = useState(null)
  const [focus, setFocus] = useState(null)
  const [miss, setMiss] = useState(null)
  const [picked, setPicked] = useState(null)
  const touch = useRef(null)
  const faces = useMemo(() => matchFaces(catalog, failed, t), [catalog, failed, t])
  const { cells, hint } = useMemo(() => matchPlans(g), [g])
  const active = hover ?? focus
  const highlighted = !g.finishing && cells[matchSelection(g.turn, pending, active)]
  const invalid = !g.finishing && pending === null && miss?.turn === g.turn
  const unavailable = !g.finishing && pending === null && active?.turn === g.turn && !highlighted
  // Keep the gain visible after a refill, even if a new group lands under the cursor.
  const preview = !invalid && highlighted ? highlighted.gain : 0
  const total = g.score + preview
  const join = preview ? highlighted.join : null
  const cleared = picked?.id === g.id && picked?.turn + 1 === g.turn ? picked.plan : null
  const any = t('Все ×2', 'All ×2')
  const remaining = g.goal - g.score
  const last = g.turn + 1 === g.moves
  const feedback = g.finishing
    ? null
    : last
      ? t(`Нужно ${remaining}`, `Need ${remaining}`)
      : g.reset
        ? t('Новое поле', 'New board')
        : g.allBonus && any
  const tactic = g.finishing
    ? t('Победная группа!', 'Winning group!')
    : invalid
      ? t(
          `Группа в рамке даст +${hint.gain}. Ход сохранён.`,
          `The gold group scores +${hint.gain}. No move lost.`,
        )
      : join
        ? t(
            `После хода смайлики в пунктире соберутся в группу из ${join.source.length} или больше.`,
            `The dashed tiles will form a group of ${join.source.length}+.`,
          )
        : last
          ? t(
              `Последний ход. Осталось набрать ${remaining}.`,
              `Last move. Score ${remaining} more to win.`,
            )
          : highlighted?.unlocks
            ? t('Дальше любая группа даст двойные очки.', 'Your next group will score double.')
            : null

  useLayoutEffect(() => {
    input.sync(g, move)
  }, [input, g, move])
  function clearPress() {
    touch.current = null
    setHover(null)
  }
  useLayoutEffect(() => {
    function hide() {
      if (document.hidden) {
        input.suspend()
        clearPress()
        setFocus(null)
      }
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      input.reset(true)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [input])

  function cycleGroup(e) {
    if (e.key !== 'PageDown' && e.key !== 'PageUp') return
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing || e.defaultPrevented) return
    e.preventDefault()
    const from = focus?.turn === g.turn ? g.choices.indexOf(cells[focus.cell]?.group) : -1
    const count = g.choices.length
    if (!count) return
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
        // The winning move includes the old deal without a refill.
        const distance = g.finishing ? 0 : g.reset ? 6 : g.fall?.[i]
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
    [g.board, g.fall, g.reset, g.finishing, faces],
  )
  return (
    <>
      <div className="match-stats" aria-live="polite">
        <span
          className="match-progress"
          key={g.turn}
          data-gain={g.gain || undefined}
          style={{
            '--score': `${Math.min(100, (g.score / g.goal) * 100)}%`,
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
          {g.allBonus && <b key={g.turn}>{any}</b>}
        </span>
        <span>
          {t('Ходы', 'Moves')} <b>{g.moves - g.turn}</b>
        </span>
      </div>
      <Board
        kind={g.kind}
        columns={6}
        phase={g.turn}
        pad={pad}
        t={t}
        className="wg-grid wg-match"
        aria-busy={pending !== null}
        data-odd={g.turn % 2 === 1 || undefined}
        aria-label={t('Смайлики, поле 6 на 6', 'Emotes, 6 by 6 board')}
        aria-keyshortcuts="PageUp PageDown"
        aria-description={t(
          'Стрелки или WASD — по клеткам. Page Up и Page Down — по группам. Enter или пробел — выбрать.',
          'Arrows or WASD move between cells. Page Up and Page Down cycle groups. Enter or Space selects.',
        )}
        onKeyDown={cycleGroup}
        onPointerLeave={() => setHover(null)}
        onPointerCancel={clearPress}
        onPointerMove={(e) => {
          // A finger can inspect the move and slide away without spending it.
          const press = touch.current
          if (!press || e.pointerId !== press.id || press.turn !== g.turn) return
          const inside = Math.hypot(e.clientX - press.x, e.clientY - press.y) <= 22
          if (inside === press.inside) return
          press.inside = inside
          setHover(inside ? { cell: press.cell, turn: press.turn } : null)
        }}
        onPointerUp={(e) => e.pointerType === 'touch' && clearPress()}
        onBlur={() => setFocus(null)}
      >
        {g.board.map((v, i) => {
          const plan = cells[i]
          const selected = plan && plan === highlighted && !invalid
          return (
            <button
              key={i}
              aria-label={
                faces[v].name +
                ', ' +
                (Math.floor(i / 6) + 1) +
                ', ' +
                ((i % 6) + 1) +
                (plan ? ', +' + plan.gain : t(', нужно три рядом', ', find 3 together')) +
                (plan?.win ? t(', победа', ', wins the round') : '') +
                (plan?.unlocks ? t(', следующий ход для всех ×2', ', all emotes ×2 next move') : '') +
                (plan?.join
                  ? t(
                      `, после падения группа от ${plan.join.source.length}`,
                      `, next group of at least ${plan.join.source.length}`,
                    )
                  : '')
              }
              aria-disabled={!plan}
              data-face={v}
              data-pending={(pending !== null && selected) || undefined}
              data-winner={(g.finishing && cleared?.group.includes(i)) || undefined}
              data-unavailable={(unavailable && active.cell === i) || undefined}
              data-hint={(invalid && plan === hint) || undefined}
              data-join={join?.source.includes(i) || undefined}
              data-finish={(selected && plan.win) || undefined}
              className={selected ? 'match-group' : invalid && miss.cell === i ? 'match-miss' : ''}
              onFocus={() => {
                if (miss?.cell !== i) setMiss(null)
                setFocus({ cell: i, turn: g.turn })
                setHover(null)
              }}
              onPointerEnter={(event) => {
                if (event.pointerType === 'touch') return
                if (plan) setMiss(null)
                setHover({ cell: i, turn: g.turn })
              }}
              onPointerDown={(event) => {
                // A refill may have happened under a stationary mouse. This
                // deliberate press belongs to the new turn, unlike a hover.
                setMiss(null)
                setHover({ cell: i, turn: g.turn })
                if (event.pointerType !== 'touch') return
                touch.current = {
                  id: event.pointerId,
                  cell: i,
                  turn: g.turn,
                  x: event.clientX,
                  y: event.clientY,
                  inside: true,
                }
                setFocus(null)
              }}
              onClick={() => {
                if (pending !== null || document.hidden) return
                if (!plan) {
                  play('miss', { volume: 0.55 })
                  return setMiss({ turn: g.turn, cell: i })
                }
                setHover(null)
                if (input.press(i)) setPicked({ id: g.id, turn: g.turn, plan })
              }}
            >
              {sprites[i]}
              {cleared?.group.includes(i) && <i key={g.turn} className="match-pop" aria-hidden="true" />}
              {!g.reset && cleared?.join?.landing.includes(i) && (
                <i key={'join' + g.turn} className="match-linked" aria-hidden="true" />
              )}
            </button>
          )
        })}
      </Board>
      <div className="match-note">
        <div className="match-result" role="status">
          {invalid || unavailable ? (
            t('Нужно три рядом', 'Find 3 together')
          ) : preview ? (
            <span aria-hidden={pending === null}>
              +{preview} →{' '}
              {highlighted.win ? t('Победа', 'Win') : highlighted.unlocks ? any : `${total}/${g.goal}`}
            </span>
          ) : g.turn > 0 ? (
            <b key={g.turn}>
              +{g.gain} {feedback && '· ' + feedback}
            </b>
          ) : (
            t('3+ рядом', 'Match 3+') + ' · ' + g.bonusSize + '+ → ×2'
          )}
        </div>
        <span className="wg-hint match-tactic">
          <span aria-hidden={!!tactic}>
            {t(
              `Зажмите группу из 3+ одинаковых смайликов, чтобы увидеть очки. Группа от ${g.bonusSize} удвоит следующий ход.`,
              `Tap 3+ matching neighbors, no diagonals. Hold to preview. Clear ${g.bonusSize}+ to double your next move.`,
            )}
          </span>
          {tactic && <span>{tactic}</span>}
        </span>
      </div>
    </>
  )
}
