import React, { useState } from 'react'
import './match.css'

const winter = ['wlgNygift', 'wlgNydeer', 'wlgNyduck', 'wlgNyfire']
const toys = [1, 4, 3, 7]

export default function Match({ g, move, t, catalog = [] }) {
  const [failed, setFailed] = useState([])
  const [hover, setHover] = useState(null)
  const [miss, setMiss] = useState(null)
  const [cursor, setCursor] = useState(0)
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
  const highlighted = g.choices.find((group) => group.includes(hover))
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
  function navigate(e, i) {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: -6, ArrowDown: 6 }[e.key]
    if (!step || e.altKey || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    if (Math.abs(step) === 1 && Math.floor(i / 6) !== Math.floor((i + step) / 6)) return
    e.currentTarget.parentElement.children[i + step]?.focus()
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
      <div
        className="wg-grid wg-match"
        role="group"
        aria-label={t('Смайлики, поле 6 на 6', 'Emotes, 6 by 6 board')}
        onMouseLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
      >
        {g.board.map((v, i) => {
          const group = g.choices.find((cells) => cells.includes(i))
          const distance = g.reset ? 6 : g.fall?.[i]
          return (
            <button
              key={i}
              tabIndex={cursor === i ? 0 : -1}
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
                highlighted?.includes(i) ? 'match-group' : invalid && miss.cell === i ? 'match-miss' : ''
              }
              onFocus={() => {
                setCursor(i)
                setHover(i)
              }}
              onMouseEnter={() => setHover(i)}
              onKeyDown={(e) => navigate(e, i)}
              onClick={() => {
                if (!group) return setMiss({ turn: g.turn, cell: i })
                setHover(null)
                move(i)
              }}
            >
              <span
                key={distance ? g.turn : 'still'}
                style={distance ? { '--drop': -distance * 100 + '%' } : undefined}
                className={distance ? 'match-drop' : ''}
              >
                {face(v)}
              </span>
            </button>
          )
        })}
      </div>
      <div className="match-note" role="status">
        {invalid
          ? t('Нужно хотя бы три рядом. Ход сохранился.', 'Find at least three together. No move spent.')
          : g.turn > 0 && (
              <b key={g.turn}>
                +{g.gain} {g.reset && t('· Новое поле', '· New board')}
              </b>
            )}
        {!invalid &&
          t(
            'Собирайте группы от трёх одинаковых смайликов. Диагонали не считаются. Бонусный смайлик даёт двойные очки.',
            'Tap 3 or more matching emotes that touch along the sides. The bonus emote scores double.',
          )}
      </div>
    </>
  )
}
