import { rewardChange } from './arcadeProgress'
import coin from './previews/rule-coin.webp?inline'
import React, { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { directionOf, VirtualPad } from './Controls'
import { rulesFor } from '../../shared/arcade.mjs'
import {
  ahead,
  col,
  row,
  glide,
  leafTrim,
  powerSteps,
  danger,
  stepTiming,
  turnPlan,
} from '../../shared/snake.mjs'
import './snake-extras.css'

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
      src={g.pictures['snake-' + part]}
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

// A keypress or a matching confirmation should not re-render every segment.
const Body = React.memo(function Body({ frame }) {
  return (
    <div data-step={frame.tick % 2} className={frame.grew ? 'wg-chomp' : undefined}>
      {frame.body.map((cell, i) => (
        <Joint key={i} g={frame} i={i} cell={cell} grew={frame.grew} />
      ))}
    </div>
  )
})

function useSteering(g, move) {
  const sequence = useRef(0)
  const [reducedMotion] = useState(() => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)'))
  const [sent, setSent] = useState([])
  const [prediction, predict] = useState(null)
  const { due, cutoff, catchUp } = stepTiming(g)
  const plan = turnPlan(g, sent, cutoff)
  const predictStep = useEffectEvent((source) => {
    const now = performance.now()
    if (source !== g || document.hidden || now >= g.end || now - due >= g.interval / 2) return
    if (plan.dir == null || document.documentElement.dataset.motion === 'off') return
    if (reducedMotion?.matches) return
    const frame = glide(g, plan.dir)
    if (frame !== g) predict({ source: g, frame })
  })

  useEffect(() => {
    if (due >= g.end || due <= g.received || document.hidden) return
    const timer = setTimeout(() => predictStep(g), Math.max(0, Math.ceil(due - performance.now())))
    return () => clearTimeout(timer)
  }, [g, due])

  function steer(dir) {
    const seq = ++sequence.current
    const intent = { seq, dir, at: performance.now() }
    setSent((prev) => [...prev.filter((item) => item.seq > g.ack), intent].slice(0, 8))
    move(dir, seq)
  }
  const aheadOfServer = prediction?.source === g
  const predicted = prediction?.frame
  // Keep the CSS step and duration intact when the server confirms the glide.
  // Rewards, food, power timers and score always come from the actual packet.
  const sameTick = predicted?.tick === g.tick
  const confirmed =
    sameTick &&
    predicted.dir === g.dir &&
    predicted.body.length === g.body.length &&
    predicted.body.every((cell, i) => cell === g.body[i])
  const frame = aheadOfServer || confirmed ? predicted : g
  const duration = aheadOfServer || sameTick ? g.interval : catchUp
  return { frame, duration, steer, turns: aheadOfServer ? plan.after : plan.before }
}

function PowerStatus({ g, t, labels, hazard }) {
  const [notice, setNotice] = useState(null)
  useEffect(() => {
    if (!g.saved && !g.picked) return
    setNotice({ saved: g.saved, picked: g.picked, trimmed: g.trimmed, until: g.tick + 5 })
  }, [g])
  const message = notice && g.tick < notice.until
  const active = (kind, steps) => (
    <span className="wg-effect" title={labels[kind] + t(' · шагов ', ' · steps ') + steps}>
      <img src={g.pictures[kind]} alt={labels[kind]} />
      {steps}
    </span>
  )
  return (
    <div className="wg-power-status">
      {g.shield > 0 && active('shield', g.shield)}
      {g.slow > 0 && active('snow', g.slow)}
      <span role="status">
        {hazard !== undefined ? (
          <strong className="wg-danger">{t('Поверните!', 'Turn!')}</strong>
        ) : message ? (
          notice.saved ? (
            t('Щит спас!', 'Saved!')
          ) : notice.trimmed ? (
            t('Хвост −', 'Tail −') + notice.trimmed
          ) : (
            labels[notice.picked]
          )
        ) : g.power ? (
          <>
            <img src={g.pictures[g.power.kind]} alt="" />
            {labels[g.power.kind]}
          </>
        ) : g.shield || g.slow ? (
          t('шагов', 'steps')
        ) : g.latency >= 95 && !g.count ? (
          t('Жмите на шаг раньше', 'Turn one tile early')
        ) : (
          t('Края соединены', 'Edges wrap around')
        )}
      </span>
    </div>
  )
}

export default function Snake({ g, move, t, faces, ready, pad, left }) {
  const { frame, duration, steer, turns } = useSteering(g, move)
  const hazard = danger(frame, turns)
  const swipe = useRef(null)
  const snack = faces[g.count]
  const { goal } = rulesFor('snake', g.medal)
  const bonus = g.value === 5
  const room = Math.max(0, left - g.earned)
  const gain = g.count ? rewardChange(g.earned, g.count % 3 === 0 ? 5 : 3, left) : 0
  const labels = {
    shield: t('Щит', 'Shield'),
    snow: t('Медленнее', 'Slow down'),
    leaf: t('Хвост −', 'Tail −') + leafTrim(g.body),
  }
  const key = useEffectEvent((e) => {
    const dir = directionOf(e)
    if (dir < 0) return
    e.preventDefault()
    if (!e.repeat) steer(dir)
  })
  useEffect(() => {
    const cancel = () => {
      swipe.current = null
    }
    window.addEventListener('keydown', key)
    window.addEventListener('blur', cancel)
    window.addEventListener('resize', cancel)
    return () => {
      window.removeEventListener('keydown', key)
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
    if (dir !== start.last) steer(dir)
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
        <span>
          {g.count}/{goal}
        </span>
        <span className="wg-gold">
          {left ? (
            <>
              <img
                key={g.count}
                data-earned={gain > 0 || undefined}
                alt={t('Монеты', 'Coins')}
                src={coin}
              />{' '}
              +{Math.min(g.earned, left)}
            </>
          ) : g.medal ? (
            t('Медаль', 'Medal')
          ) : (
            t('Рекорд', 'Record')
          )}
        </span>
      </div>
      <div className="wg-playfield">
        <div
          className="wg-snake"
          style={{ backgroundImage: 'url(' + g.pictures.ice + ')' }}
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
          <div
            className="wg-rink"
            style={{ '--tick': duration + 'ms' }}
            data-shield={g.shield > 0 || undefined}
            data-slow={g.slow > 0 || undefined}
          >
            <Body frame={frame} />
            {hazard !== undefined && (
              <span className="wg-turn wg-danger" style={position(hazard)} aria-hidden>
                !
              </span>
            )}
            {turns.map((dir, index) => {
              const from = index ? ahead(frame.body[0], turns[0]) : frame.body[0]
              const cell = ahead(from, dir)
              const occupied = cell === g.food || cell === g.power?.cell || frame.body.includes(cell)
              return (
                <span
                  key={index}
                  className="wg-turn"
                  aria-hidden
                  data-occupied={occupied || undefined}
                  style={position(cell)}
                >
                  {!occupied && ['↑', '→', '↓', '←'][dir]}
                </span>
              )
            })}
            {g.power && (
              <span
                className="wg-power"
                data-fading={g.power.steps <= 5 ? g.power.steps : undefined}
                style={position(g.power.cell)}
              >
                <img
                  src={g.pictures[g.power.kind]}
                  alt={labels[g.power.kind] + t(' · шагов ', ' · steps ') + g.power.steps}
                  draggable={false}
                />
                <i style={{ width: (g.power.steps / powerSteps) * 100 + '%' }} />
              </span>
            )}
            <span
              key={'food' + g.count}
              className={'wg-food' + (bonus ? ' bonus' : '')}
              style={position(g.food)}
            >
              <img
                alt={snack.name + (room ? ' +' + Math.min(g.value, room) : '')}
                src={snack.image}
                draggable="false"
                onError={(e) => {
                  if (snack.fallback && e.currentTarget.getAttribute('src') !== snack.fallback)
                    e.currentTarget.src = snack.fallback
                }}
              />
              {bonus && <Sparkles size={16} aria-hidden />}
            </span>
            {frame.grew && (
              <span className="wg-food wg-bite" style={position(g.lastFood)}>
                <img alt="" src={faces[g.count - 1].image} draggable="false" />
              </span>
            )}
            {gain > 0 && (
              <span
                className="wg-score-float"
                key={'earn' + g.count}
                style={scorePosition(g.lastFood, g.food)}
              >
                +{gain}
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
      <PowerStatus {...{ g, t, labels, hazard }} />
      {pad && <VirtualPad t={t} onDirection={steer} />}
      <small>
        <span className="wg-bonus-key">
          <span data-active={g.shield > 0 || undefined}>
            <img src={g.pictures.shield} alt="" />
            {t('Спасает от укуса', 'Blocks one bite')}
          </span>
          <span data-active={g.slow > 0 || undefined}>
            <img src={g.pictures.snow} alt="" />
            {t('Замедляет на 16 шагов', 'Slows for 16 steps')}
          </span>
          <span>
            <img src={g.pictures.leaf} alt="" />
            {t('Укорачивает хвост', 'Trims your tail')}
          </span>
        </span>
        {t('Свайпы, стрелки или WASD', 'Swipe, arrows or WASD')}
        {!!room && (
          <>
            {' · '}
            <span className="wg-spark-value">
              <Sparkles size={14} aria-label={t('Золотая цель', 'Golden target')} /> +{Math.min(5, room)}
            </span>
          </>
        )}
      </small>
    </>
  )
}
