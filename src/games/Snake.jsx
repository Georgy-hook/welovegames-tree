import { rewardChange } from './arcadeProgress'
import coin from './previews/rule-coin.webp?inline'
import React, { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { directionOf, VirtualPad } from './Controls'
import { rulesFor } from '../../shared/arcade.mjs'
import {
  ahead,
  col,
  row,
  project,
  leafTrim,
  powerSteps,
  danger,
  steerAt,
  swipeDirection,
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

// A narrower sprite leaves a gap between cell centres. This half-step
// follower uses the same artwork and takes the corner along the grid, so it
// never cuts across the inside of a bend. It has no collision footprint.
function Link({ g, cell, next, dx, dy, wrap }) {
  const x = delta(col(cell), col(next))
  const y = delta(row(cell), row(next))
  function piece(cx, cy, exit) {
    return (
      <span
        className={'wg-piece wg-link' + (exit ? ' wg-exit' : '')}
        data-dx={dx}
        data-dy={dy}
        data-next-x={x}
        data-next-y={y}
        style={{ left: ((cx + 0.5) / 12) * 100 + '%', top: ((cy + 0.5) / 12) * 100 + '%', zIndex: 1 }}
      >
        <img className="wg-part-segment" src={g.pictures['snake-segment']} alt="" draggable={false} />
      </span>
    )
  }
  const exit = Math.abs(col(next) - col(cell)) > 1 || Math.abs(row(next) - row(cell)) > 1
  return (
    <>
      {piece(col(cell), row(cell), false)}
      {wrap && piece(col(cell) + dx * 12, row(cell) + dy * 12, true)}
      {exit && piece(col(next) - x, row(next) - y, true)}
    </>
  )
}

// Each joint glides from its predecessor's old position, one server tick at a time.
// The second copy lets a sprite exit one edge while entering the opposite edge.
function Joint({ g, i, cell, grew, look }) {
  const head = i === 0
  const tail = i === g.body.length - 1
  const from = grew && tail ? cell : (g.body[i + 1] ?? g.previousTail ?? cell)
  const dx = delta(col(from), col(cell))
  const dy = delta(row(from), row(cell))
  const direction = head
    ? g.dir
    : bearing(delta(col(cell), col(g.body[i - 1])), delta(row(cell), row(g.body[i - 1])))
  const bend = g.tick && !grew && tail ? ((bearing(dx, dy) - direction + 6) % 4) - 2 : 0
  // Look into the next corner as soon as the button goes down. Keep angles
  // continuous across north so left -> up never spins through 270 degrees.
  const aim = direction * 90 + (head && look != null ? (((look - direction + 6) % 4) - 2) * 35 : 0)
  const angle = useRef(aim)
  const joint = useRef(null)
  const exit = useRef(null)
  useLayoutEffect(() => {
    if (!head) return
    angle.current += ((((aim - angle.current) % 360) + 540) % 360) - 180
    for (const node of [joint.current, exit.current]) {
      if (node) node.firstElementChild.style.rotate = angle.current + 'deg'
    }
  }, [head, aim, cell])
  const wrap = Math.abs((from % 12) - (cell % 12)) > 1 || Math.abs(row(from) - row(cell)) > 1
  const part = head ? 'head' : tail ? 'tail' : 'segment'
  const shift = { 'data-dx': dx, 'data-dy': dy }
  const sprite = (
    <img
      className={'wg-part-' + part}
      data-turn={!!bend || undefined}
      src={g.pictures['snake-' + part]}
      alt=""
      draggable={false}
      style={{ '--bend': bend * 90 + 'deg', rotate: tail ? direction * 90 + 'deg' : undefined }}
    />
  )
  return (
    <>
      {!head && <Link g={g} cell={cell} next={g.body[i - 1]} dx={dx} dy={dy} wrap={wrap} />}
      <span
        ref={joint}
        className="wg-piece wg-joint"
        {...shift}
        style={{ ...position(cell), zIndex: 20 - i }}
      >
        {sprite}
      </span>
      {wrap && (
        <span
          ref={exit}
          {...shift}
          className="wg-piece wg-joint wg-exit"
          style={{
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

// Use one monotonic phase for every joint, including the edge copies. A late
// packet can change the path but never starts a fresh animation from rest.
// React handles corners and snapshots only, not the per-frame transforms.
function Body({ frame, start, look }) {
  const root = useRef(null)
  const head = useRef(null)
  useLayoutEffect(() => {
    const joints = Array.from(root.current.children, (node) => ({
      node,
      isHead: node.firstElementChild.classList.contains('wg-part-head'),
      link: node.dataset.nextX !== undefined,
      nx: Number(node.dataset.nextX ?? 0),
      ny: Number(node.dataset.nextY ?? 0),
      dx: Number(node.dataset.dx),
      dy: Number(node.dataset.dy),
    }))
    let raf
    // A turn just past the centre reuses the start of the current glide.
    // Carry the small overshoot into the bend instead of snapping backwards.
    const old = head.current
    const bendAt = performance.now()
    const changed = old?.tick === frame.tick && old.dir !== frame.dir && bendAt - start < 90
    const progress = Math.min(1, Math.max(0, (bendAt - start) / frame.interval))
    const dx0 = changed ? old.x - joints[0].dx * progress : 0
    const dy0 = changed ? old.y - joints[0].dy * progress : 0
    function paint() {
      const now = performance.now()
      const offset = frame.tick ? Math.min(0, Math.max(-1, (now - start) / frame.interval - 1)) : 0
      const blend = Math.max(0, 1 - (now - bendAt) / 55)
      for (const { node, dx, dy, isHead, link, nx, ny } of joints) {
        const shift = link ? offset + 0.5 : offset
        const x = (shift > 0 ? nx : dx) * shift + (isHead ? dx0 * blend : 0)
        const y = (shift > 0 ? ny : dy) * shift + (isHead ? dy0 * blend : 0)
        node.style.transform = 'translate(' + x * 100 + '%, ' + y * 100 + '%)'
        if (isHead) head.current = { tick: frame.tick, dir: frame.dir, x: x + dx, y: y + dy }
      }
      if (offset < 0) raf = requestAnimationFrame(paint)
    }
    paint()
    return () => cancelAnimationFrame(raf)
  }, [frame, start])
  return (
    <div ref={root} data-step={frame.tick % 2} className={frame.grew ? 'wg-chomp' : undefined}>
      {frame.body.map((cell, i) => (
        <Joint key={i} g={frame} i={i} cell={cell} grew={frame.grew} look={look} />
      ))}
    </div>
  )
}

function useSteering(g, move) {
  const sequence = useRef(0)
  // Two pointer samples can arrive in the same event, before React commits.
  const pending = useRef([])
  const [sent, setSent] = useState([])
  const [, refresh] = useState(0)
  // Retain one confirmed packet when the server is ahead of the visible
  // head. Otherwise the effect can appear before the head reaches its tile.
  const [packets, setPackets] = useState([g, g])
  if (packets[1].tick !== g.tick) setPackets([packets[1], g])
  const path = project(g, sent, performance.now(), packets[0])
  const { wake } = path
  useLayoutEffect(() => {
    if (wake == null) return
    const timer = setTimeout(
      () => refresh((i) => i + 1),
      Math.max(0, Math.ceil(wake - performance.now())),
    )
    return () => clearTimeout(timer)
  }, [wake])

  function steer(dir) {
    const now = performance.now()
    const active = pending.current.filter((item) => item.seq > g.ack)
    const tick = steerAt(g, active, now, dir)
    if (tick == null) return
    const seq = Math.max(sequence.current, g.ack) + 1
    sequence.current = seq
    pending.current = [...active, { seq, tick, dir }]
    setSent(pending.current)
    move(dir, { seq, tick })
  }
  return { ...path, steer }
}

function PowerStatus({ g, center, t, labels, hazard }) {
  const [notice, setNotice] = useState(null)
  const arrived = center.tick >= g.tick
  useEffect(() => {
    if (!arrived || (!g.saved && !g.picked)) return
    setNotice({ saved: g.saved, picked: g.picked, trimmed: g.trimmed, until: g.tick + 5 })
  }, [g, arrived])
  const message = notice && center.tick < notice.until
  const active = (kind, steps) => (
    <span className="wg-effect" title={labels[kind] + t(' · шагов ', ' · steps ') + steps}>
      <img src={g.pictures[kind]} alt={labels[kind]} />
      {steps}
    </span>
  )
  return (
    <div className="wg-power-status">
      {center.shield > 0 && active('shield', center.shield)}
      {center.slow > 0 && active('snow', center.slow)}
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
        ) : center.power ? (
          <>
            <img src={g.pictures[center.power.kind]} alt="" />
            {labels[center.power.kind]}
          </>
        ) : center.shield || center.slow ? (
          t('шагов', 'steps')
        ) : (
          t('Края соединены', 'Edges wrap around')
        )}
      </span>
    </div>
  )
}

export default function Snake({ g, move, t, faces, ready, pad, left }) {
  const { frame, center, start, steer, turns } = useSteering(g, move)
  const { power, shield, slow } = center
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
    leaf: t('Хвост −', 'Tail −') + leafTrim(center.body),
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
    const samples = e.nativeEvent.getCoalescedEvents?.() || []
    for (const sample of samples) trace(sample)
    trace(e)
  }
  function trace(e) {
    const start = swipe.current
    if (!start || e.pointerId !== start.id) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    // Keep tracking an L-shaped swipe without submitting the straight portions twice.
    const dir = swipeDirection(dx, dy)
    if (dir == null) return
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
            style={{ '--tick': frame.interval + 'ms' }}
            data-shield={shield > 0 || undefined}
            data-slow={slow > 0 || undefined}
          >
            <Body frame={frame} start={start} look={turns[0]} />
            {hazard !== undefined && (
              <span className="wg-turn wg-danger" style={position(hazard)} aria-hidden>
                !
              </span>
            )}
            {turns.map((dir, index) => {
              const from = index ? ahead(frame.body[0], turns[0]) : frame.body[0]
              const cell = ahead(from, dir)
              const occupied = cell === g.food || cell === power?.cell || frame.body.includes(cell)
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
            {power && (
              <span
                className="wg-power"
                data-fading={power.steps <= 5 ? power.steps : undefined}
                style={position(power.cell)}
              >
                <img
                  src={g.pictures[power.kind]}
                  alt={labels[power.kind] + t(' · шагов ', ' · steps ') + power.steps}
                  draggable={false}
                />
                <i style={{ width: (power.steps / powerSteps) * 100 + '%' }} />
              </span>
            )}
            {center.food !== -1 && (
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
            )}
            {frame.grew && g.grew && frame.tick === g.tick && (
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
      <PowerStatus {...{ g, center, t, labels, hazard }} />
      {pad && <VirtualPad t={t} onDirection={steer} />}
      <small>
        <span className="wg-bonus-key">
          <span data-active={shield > 0 || undefined}>
            <img src={g.pictures.shield} alt="" />
            {t('Спасает от укуса', 'Blocks one bite')}
          </span>
          <span data-active={slow > 0 || undefined}>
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
