import { rewardChange } from './arcadeProgress'
import coin from './previews/rule-coin.webp?inline'
import React, { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useMemo } from 'react'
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
import { delta, makeTrail, sampleTrail, followPhase, unwrap, steps } from './snakePath'
import './snake-extras.css'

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

// Keep the same DOM nodes through a bend. Their z-order follows the snake,
// not the order in which the primary and intermediate links were added.
const TrailSprites = React.memo(function TrailSprites({ path, pictures }) {
  return path.pieces.map(({ i, part, copies }) =>
    copies.map(([x, y], j) => (
      <span
        key={j}
        className={'wg-piece ' + (i % steps ? 'wg-link' : 'wg-joint') + (j ? ' wg-exit' : '')}
        style={{ zIndex: 64 - i }}
        data-index={i}
        data-x={x}
        data-y={y}
      >
        <img className={'wg-part-' + part} src={pictures['snake-' + part]} alt="" draggable={false} />
      </span>
    )),
  )
})

// The corner prediction and the server's acknowledgement usually describe
// the same path. Do not restart a glide just because an input was echoed.
function Body({ frame, start, look }) {
  const root = useRef(null)
  const motion = useRef({ angles: 0, samples: [] })
  const { tick, dir, grew, body, previousTail, interval, pictures } = frame
  const turning = body.length > 2 && ahead(body[2], dir) !== body[1]
  const cells = body.join(',')
  const path = useMemo(() => makeTrail(frame), [tick, dir, grew, cells, previousTail])
  const aim = dir * 90 + (look == null ? 0 : (((look - dir + 6) % 4) - 2) * 35)
  useLayoutEffect(() => {
    const state = motion.current
    state.angles = unwrap(state.angles, aim)
    for (const node of root.current.querySelectorAll('.wg-part-head'))
      node.style.rotate = state.angles + 'deg'
  }, [path, aim])
  useLayoutEffect(() => {
    const state = motion.current
    const parts = path.pieces.map(({ i, part }) => ({
      part,
      i,
      nodes: [],
      sample: state.samples[i] ?? {},
    }))
    for (const node of root.current.children) {
      parts[node.dataset.index].nodes.push({
        node,
        x: Number(node.dataset.x),
        y: Number(node.dataset.y),
      })
    }
    const changed = path !== state.path
    state.path = path
    state.samples = parts.map((part) => part.sample)
    let first = changed,
      raf
    function paint() {
      const now = performance.now()
      const phase = followPhase(state, path, start, interval, now)
      let moving = phase < 1
      for (const { part, i, nodes, sample } of parts) {
        const x = sample.x,
          y = sample.y
        const hidden = sample.hidden
        sampleTrail(path, i, phase, sample, state.hold)
        if (first && !hidden && x != null) {
          // Blend a corrected late corner over a few frames. Keep the
          // correction on each affected link even when another key arrives.
          const dx = delta(sample.x, x),
            dy = delta(sample.y, y)
          const gap = dx * dx + dy * dy
          if (gap > 0.0064 && gap < 2.25) {
            sample.dx = dx
            sample.dy = dy
            sample.until = now + Math.min(100, 45 + Math.sqrt(gap) * 45)
          } else sample.until = 0
        }
        if (sample.until > now) {
          const mix = (sample.until - now) / Math.min(100, 45 + Math.hypot(sample.dx, sample.dy) * 45)
          sample.x += sample.dx * mix
          sample.y += sample.dy * mix
          moving = true
        }
        for (const record of nodes) {
          const { node } = record
          if (record.hidden !== sample.hidden) node.hidden = record.hidden = sample.hidden
          if (sample.hidden) continue
          const x = (sample.x + 0.5 + record.x) * 100
          const y = (sample.y + 0.5 + record.y) * 100
          node.style.transform = 'translate(' + x + '%, ' + y + '%)'
          if (part !== 'head' && record.angle !== sample.angle) {
            node.firstElementChild.style.rotate = sample.angle + 'deg'
            record.angle = sample.angle
          }
        }
      }
      first = false
      if (moving) raf = requestAnimationFrame(paint)
    }
    paint()
    return () => cancelAnimationFrame(raf)
  }, [path, start, interval])
  return (
    <div ref={root} className={'wg-trail' + (grew ? ' wg-chomp' : '')} data-turn={turning || undefined}>
      <TrailSprites path={path} pictures={pictures} />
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
    if (tick == null || g.finishing) return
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
  // Do not display two snacks while a packet is ahead of the visible head.
  // Never predict a coin amount if the network is behind the animation.
  const current = center.tick < g.tick ? center : g
  const snack = faces[current.count]
  const { goal } = rulesFor('snake', g.medal)
  const bonus = current.value === 5
  const room = Math.max(0, left - current.earned)
  const gain = current.count ? rewardChange(current.earned, current.count % 3 === 0 ? 5 : 3, left) : 0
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
          {t('Уровень', 'Level')} {current.level}/3
        </span>
        <span>
          {current.count}/{goal}
        </span>
        <span className="wg-gold">
          {left ? (
            <>
              <img
                key={current.count}
                data-earned={gain > 0 || undefined}
                alt={t('Монеты', 'Coins')}
                src={coin}
              />{' '}
              +{Math.min(current.earned, left)}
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
              const occupied = cell === current.food || cell === power?.cell || frame.body.includes(cell)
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
                key={'food' + current.count}
                className={'wg-food' + (bonus ? ' bonus' : '')}
                style={position(current.food)}
              >
                <img
                  alt={snack.name + (room ? ' +' + Math.min(current.value, room) : '')}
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
            {gain > 0 && (
              <span
                className="wg-score-float"
                key={'earn' + current.count}
                style={scorePosition(current.lastFood, current.food)}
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
