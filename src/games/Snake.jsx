import React, { useEffect, useRef } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Sparkles } from 'lucide-react'

const arrows = [ArrowUp, ArrowRight, ArrowDown, ArrowLeft]
const keys = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'KeyW', 'KeyD', 'KeyS', 'KeyA']
const col = (cell) => cell % 12
const row = (cell) => Math.floor(cell / 12)
const delta = (a, b) => ((b - a + 18) % 12) - 6
const bearing = (dx, dy) => (dx > 0 ? 1 : dx < 0 ? 3 : dy > 0 ? 2 : 0)
function position(cell) {
  return { left: ((col(cell) + 0.5) / 12) * 100 + '%', top: ((row(cell) + 0.5) / 12) * 100 + '%' }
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
  const bend = g.tick && !grew && (head || tail) ? ((previous - direction + 6) % 4) - 2 : 0
  const wrap = Math.abs((from % 12) - (cell % 12)) > 1 || Math.abs(row(from) - row(cell)) > 1
  const part = head ? 'head' : tail ? 'tail' : 'segment'
  const shift = g.tick ? { '--dx': -dx * 100 + '%', '--dy': -dy * 100 + '%' } : {}
  const sprite = (
    <img
      className={'wg-part-' + part}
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
          className="wg-joint"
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

export default function Snake({ g, move, t, faces, ready }) {
  const swipe = useRef(null)
  const snack = faces[g.count]
  const bonus = g.value === 5
  useEffect(() => {
    function key(e) {
      const dir = keys.indexOf(e.code)
      if (dir < 0 || e.altKey || e.ctrlKey || e.metaKey) return
      e.preventDefault()
      if (!e.repeat) move(dir % 4)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [move])
  function turn(e) {
    if (!swipe.current) return
    const dx = e.clientX - swipe.current.x,
      dy = e.clientY - swipe.current.y
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 14) return
    move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0)
    swipe.current = null
  }
  return (
    <>
      <div className="wg-track">
        <span>
          {t('Уровень', 'Level')} {g.level}/3
        </span>
        <span>{g.count}/10</span>
        <span className="wg-gold">
          <img alt="" src="/art/coin.webp" /> +{g.earned}
        </span>
      </div>
      <div
        className="wg-snake"
        onPointerDown={(e) => {
          if (!e.isPrimary) return
          e.currentTarget.setPointerCapture(e.pointerId)
          swipe.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerMove={turn}
        onPointerCancel={() => (swipe.current = null)}
        onPointerUp={() => (swipe.current = null)}
      >
        <div className="wg-rink" style={{ '--tick': g.interval + 'ms' }}>
          <div key={g.tick % 2}>
            {g.body.map((cell, i) => (
              <Joint key={i} {...{ g, i, cell }} grew={g.grew} />
            ))}
          </div>
          <span
            key={'food' + g.count}
            className={'wg-food' + (bonus ? ' bonus' : '')}
            style={position(g.food)}
          >
            <img alt={snack.name} src={snack.image} draggable="false" />
            {bonus && <Sparkles size={16} aria-hidden />}
          </span>
          {g.grew && (
            <span className="wg-food wg-bite" style={position(g.lastFood)}>
              <img alt="" src={faces[g.count - 1].image} draggable="false" />
            </span>
          )}
          {g.count > 0 && (
            <span className="wg-score-float" key={'earn' + g.count} style={position(g.lastFood)}>
              +{g.count % 3 === 0 ? 5 : 3}
            </span>
          )}
        </div>
        {ready > 0 && (
          <strong className="wg-countdown">
            {t('Старт через ', 'Starting in ')}
            {ready}
          </strong>
        )}
      </div>
      <div className="wg-pad">
        {[3, 0, 2, 1].map((i) => {
          const Icon = arrows[i]
          return (
            <button
              key={i}
              className="btn soft"
              aria-label={t(['Вверх', 'Вправо', 'Вниз', 'Влево'], ['Up', 'Right', 'Down', 'Left'])[i]}
              onPointerDown={(e) => {
                if (e.isPrimary && e.button === 0) move(i)
              }}
              onClick={(e) => {
                if (e.detail === 0) move(i)
              }}
            >
              <Icon />
            </button>
          )
        })}
      </div>
      <small>
        {t(
          'Смахивайте по льду или жмите стрелки. Можно пройти сквозь край. За каждый третий смайлик дают 5 монет.',
          'Swipe on the ice or use arrow keys. You can cross the edges. Every third snack earns 5 coins.',
        )}
      </small>
    </>
  )
}
