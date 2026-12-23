import React, { useEffect, useRef } from 'react'
import { Sparkles } from 'lucide-react'
import { directionOf, VirtualPad } from './Controls'

const col = (cell) => cell % 12
const row = (cell) => Math.floor(cell / 12)
const delta = (a, b) => ((b - a + 18) % 12) - 6
const bearing = (dx, dy) => (dx > 0 ? 1 : dx < 0 ? 3 : dy > 0 ? 2 : 0)
function position(cell) {
  return { left: ((col(cell) + 0.5) / 12) * 100 + '%', top: ((row(cell) + 0.5) / 12) * 100 + '%' }
}

// Show the reward beside the snake, away from the next snack. Leave room
// at the edges for the label itself and for its short vertical drift.
function scorePosition(cell, next) {
  const x = col(cell)
  const y = row(cell)
  const dx = x < 2 || (x < 10 && x > col(next)) ? 1 : -1
  const dy = y < 3 || (y < 9 && y > row(next)) ? 1 : -1
  return { ...position(cell + dx + dy * 12), '--drift': dy * 14 + 'px' }
}

// Each joint glides from its predecessor's old position, one server tick at a time.
// The second copy lets a sprite exit one edge while entering the opposite edge.
function Joint({ g, i, cell, grew }) {
  const head = i === 0
  const tail = i === g.body.length - 1
  const from = grew && tail ? cell : (g.body[i + 1] ?? g.previousTail ?? cell)
  const dx = delta(col(from), col(cell))
  const dy = delta(row(from), row(cell))
  const direction = head
    ? g.dir
    : bearing(delta(col(cell), col(g.body[i - 1])), delta(row(cell), row(g.body[i - 1])))
  const previous = head
    ? bearing(delta(col(g.body[2]), col(g.body[1])), delta(row(g.body[2]), row(g.body[1])))
    : bearing(dx, dy)
  const bend = g.tick && (head || (!grew && tail)) ? ((previous - direction + 6) % 4) - 2 : 0
  const wrap = Math.abs((from % 12) - (cell % 12)) > 1 || Math.abs(row(from) - row(cell)) > 1
  const part = head ? 'head' : tail ? 'tail' : 'segment'
  const shift = g.tick ? { '--dx': -dx * 100 + '%', '--dy': -dy * 100 + '%' } : {}
  const sprite = (
    <img
      className={'wg-part-' + part}
      data-turn={!!bend || undefined}
      src={'/art/snake-' + part + '.webp'}
      alt=""
      draggable={false}
      style={{ '--bend': bend * 90 + 'deg', rotate: (part === 'segment' ? 0 : direction * 90) + 'deg' }}
    />
  )
  return (
    <>
      <span className="wg-joint" style={{ ...position(cell), ...shift, zIndex: 20 - i }}>
        {sprite}
      </span>
      {wrap && (
        <span
          className="wg-joint wg-exit"
          style={{
            ...shift,
            left: ((col(from) + dx + 0.5) / 12) * 100 + '%',
            top: ((row(from) + dy + 0.5) / 12) * 100 + '%',
            zIndex: 20 - i,
          }}
        >
          {sprite}
        </span>
      )}
    </>
  )
}

export default function Snake({ g, move, t, faces, ready, pad }) {
  const swipe = useRef(null)
  const snack = faces[g.count]
  const bonus = g.value === 5
  useEffect(() => {
    function key(e) {
      const dir = directionOf(e)
      if (dir < 0) return
      e.preventDefault()
      if (!e.repeat) move(dir)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [move])
  useEffect(() => {
    const cancel = () => {
      swipe.current = null
    }
    window.addEventListener('blur', cancel)
    window.addEventListener('resize', cancel)
    return () => {
      window.removeEventListener('blur', cancel)
      window.removeEventListener('resize', cancel)
    }
  }, [])
  function turn(e) {
    const start = swipe.current
    if (!start || e.pointerId !== start.id) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    const major = Math.max(Math.abs(dx), Math.abs(dy))
    const minor = Math.min(Math.abs(dx), Math.abs(dy))
    if (major < 13 || (major < 27 && major < minor * 1.2)) return
    // Keep tracking an L-shaped swipe without submitting the straight portions twice.
    const dir = bearing(Math.abs(dx) > Math.abs(dy) ? dx : 0, dy)
    if (dir !== start.last) move(dir)
    swipe.current = { id: start.id, x: e.clientX, y: e.clientY, last: dir }
  }
  function release(e) {
    if (swipe.current?.id === e.pointerId) swipe.current = null
  }
  return (
    <>
      <div className="wg-track" aria-live="polite">
        <span>
          {t('Уровень', 'Level')} {g.level}/3
        </span>
        <span>{g.count}/10</span>
        <span className="wg-gold">
          <img key={g.count} data-earned={g.count > 0 || undefined} alt="" src="/art/coin.webp" /> +
          {g.earned}
        </span>
      </div>
      <div className="wg-playfield">
        <div
          className="wg-snake"
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0 || swipe.current) return
            e.currentTarget.setPointerCapture(e.pointerId)
            swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
          }}
          onPointerMove={turn}
          onPointerCancel={release}
          onLostPointerCapture={release}
          onPointerUp={(e) => {
            turn(e)
            release(e)
          }}
        >
          <div className="wg-rink" style={{ '--tick': g.interval + 'ms' }}>
            <div data-step={g.tick % 2} className={g.grew ? 'wg-chomp' : undefined}>
              {g.body.map((cell, i) => (
                <Joint key={i} {...{ g, i, cell }} grew={g.grew} />
              ))}
            </div>
            <span
              key={'food' + g.count}
              className={'wg-food' + (bonus ? ' bonus' : '')}
              style={position(g.food)}
            >
              <img
                alt={snack.name}
                src={snack.image}
                draggable="false"
                onError={(e) => {
                  if (snack.fallback && e.currentTarget.getAttribute('src') !== snack.fallback)
                    e.currentTarget.src = snack.fallback
                }}
              />
              {bonus && <Sparkles size={16} aria-hidden />}
            </span>
            {g.grew && (
              <span className="wg-food wg-bite" style={position(g.lastFood)}>
                <img alt="" src={faces[g.count - 1].image} draggable="false" />
              </span>
            )}
            {g.count > 0 && (
              <span
                className="wg-score-float"
                key={'earn' + g.count}
                style={scorePosition(g.lastFood, g.food)}
              >
                +{g.count % 3 === 0 ? 5 : 3}
              </span>
            )}
          </div>
          {ready > 0 && (
            <strong key={ready} className="wg-countdown">
              {t('Старт через ', 'Starting in ')}
              {ready}
            </strong>
          )}
        </div>
      </div>
      {pad && <VirtualPad t={t} onDirection={move} />}
      <small>
        {t(
          'Свайпы, стрелки или WASD. Можно пройти сквозь край.',
          'Swipe or use arrows or WASD. Cross an edge to wrap around.',
        )}
      </small>
    </>
  )
}
