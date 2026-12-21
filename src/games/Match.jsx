import React, { useMemo, useState } from 'react'
import Board from './Board'
import { winter } from './faces'

const toys = [1, 4, 3, 7]

export default function Match({ g, move, t, catalog = [], pad }) {
  const [failed, setFailed] = useState([])
  const [hover, setHover] = useState(null)
  const [focus, setFocus] = useState(null)
  const [miss, setMiss] = useState(null)
  const faces = winter.map((name, i) => {
    const emote = catalog.find((item) => item.name === name && !item.animated)
    if (emote?.image && !failed.includes(i)) return emote
    return (
      catalog.find((item) => item.key === 'toy' + toys[i]) || {
        name: t('Игрушка ', 'Ornament ') + toys[i],
        image: '/art/toy' + toys[i] + '.webp',
      }
    )
  })
  const groups = useMemo(() => {
    const cells = []
    for (const group of g.choices) for (const i of group) cells[i] = group
    return cells
  }, [g.choices])
  const highlighted = groups[hover ?? focus]
  const invalid = miss?.turn === g.turn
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
  return (
    <>
      <div className="match-stats" aria-live="polite">
        <span>
          {t('Очки', 'Score')}{' '}
          <b>
            {g.score}/{g.goal}
          </b>
        </span>
        <span
          className="match-request"
          aria-label={t('Бонус за ', 'Bonus for ') + faces[g.bonus].name + ' ×2'}
        >
          {t('Бонус', 'Bonus')} {face(g.bonus)} ×2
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
        aria-label={t('Смайлики, поле 6 на 6', 'Emotes, 6 by 6 board')}
        onMouseLeave={() => setHover(null)}
        onBlur={() => setFocus(null)}
      >
        {g.board.map((v, i) => {
          const group = groups[i]
          const distance = g.reset ? 6 : g.fall?.[i]
          return (
            <button
              key={i}
              aria-label={
                faces[v].name +
                ', ' +
                (Math.floor(i / 6) + 1) +
                ', ' +
                ((i % 6) + 1) +
                (group ? ', +' + group.length * (v === g.bonus ? 2 : 1) : '')
              }
              aria-disabled={!group}
              data-face={v}
              className={
                group && group === highlighted
                  ? 'match-group'
                  : invalid && miss.cell === i
                    ? 'match-miss'
                    : ''
              }
              onFocus={() => {
                if (miss?.cell !== i) setMiss(null)
                setFocus(i)
                setHover(null)
              }}
              onMouseEnter={() => setHover(i)}
              onClick={() => {
                if (!group) return setMiss({ turn: g.turn, cell: i })
                setHover(null)
                move(i)
              }}
            >
              <span
                key={distance ? g.turn : 'still'}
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
            </button>
          )
        })}
      </Board>
      <div className="match-note">
        <div className="match-result" role="status">
          {invalid
            ? t('Нужно три рядом', 'Find 3 together')
            : g.turn > 0 && (
                <b key={g.turn}>
                  +{g.gain} {g.reset && t('· Новое поле', '· New board')}
                </b>
              )}
        </div>
        <span className="wg-hint">
          {t(
            'Нажмите на группу из трёх и более одинаковых картинок. Они должны касаться сторонами.',
            'Tap a group of 3 or more matching icons. They must touch along the sides.',
          )}
        </span>
      </div>
    </>
  )
}
