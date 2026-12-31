import { rewardChange, swallowTime } from './arcadeProgress'
import { motionAllowed } from '../motion.js'
import SnakePower from './SnakePower'
import { approachSnack, carryFace, swallowPose, swell } from './snakeBite'
import coin from './previews/rule-coin.webp?inline'
import duck from './previews/rule-duck.webp?inline'
import React, { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useMemo } from 'react'
import { ChevronsRight, Sparkles } from 'lucide-react'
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
  edgeCrossing,
  mealStreak,
  size,
  steerAt,
  streakSteps,
  swipeDirection,
} from '../../shared/snake.mjs'
import { delta, makeTrail, sampleTrail, followPhase, streakFuse, unwrap, steps } from './snakePath'
import './snake-extras.css'

function position(cell) {
  return { left: ((col(cell) + 0.5) / size) * 100 + '%', top: ((row(cell) + 0.5) / size) * 100 + '%' }
}

function EdgeGuides({ crossing, hazard }) {
  if (!crossing) return null
  const { dir, exit, entry } = crossing
  // The rink occupies the inner 90% of the ice. Keep both arrows in
  // the margin so even a snack in a corner is visible and reachable.
  const lane = 5 + (((dir % 2 ? row(exit) : col(exit)) + 0.5) * 90) / size + '%'
  return (
    <div className="wg-seam" data-blocked={entry === hazard || undefined} aria-hidden>
      {['2.5%', '97.5%'].map((edge) => (
        <ChevronsRight
          key={edge}
          strokeWidth={3}
          style={{
            left: dir % 2 ? edge : lane,
            top: dir % 2 ? lane : edge,
            rotate: (dir - 1) * 90 + 'deg',
          }}
        />
      ))}
    </div>
  )
}

// Show the reward beside the snake, away from the next snack. Leave room
// at the edges for the label itself and for its short vertical drift.
function scorePosition(cell, next) {
  const x = col(cell)
  const y = row(cell)
  const dx = x < 2 || (x < 10 && x > col(next)) ? 1 : -1
  const dy = y < 3 || (y < 9 && y > row(next)) ? 1 : -1
  return { ...position(cell + dx + dy * size), '--drift': dy * 14 + 'px' }
}

// Keep the same DOM nodes through a bend. Their z-order follows the snake,
// not the order in which the primary and intermediate links were added.
const TrailSprites = React.memo(function TrailSprites({ layout, head, segment, tail }) {
  // A seam can add one copy per axis. The sprite tree only changes when
  // their counts change, not with every move of the original or its copies.
  return Array.from(layout, (count, i) =>
    Array.from({ length: Number(count) }, (_, j) => (
      <span
        key={j}
        className={'wg-piece ' + (i % steps ? 'wg-link' : 'wg-joint') + (j ? ' wg-exit' : '')}
        style={{ zIndex: 64 - i }}
      >
        <img
          className={'wg-part-' + (i === 0 ? 'head' : i === layout.length - 1 ? 'tail' : 'segment')}
          src={i === 0 ? head : i === layout.length - 1 ? tail : segment}
          alt=""
          draggable={false}
        />
      </span>
    )),
  )
})

// The corner prediction and the server's acknowledgement usually describe
// the same path. Do not restart a glide just because an input was echoed.
function Body({ frame, start, look, current, face, food }) {
  const root = useRef(null)
  const layer = useRef(null)
  const [bite, setBite] = useState(null)
  const motion = useRef({ angles: 0, samples: [] })
  const { tick, dir, grew, body, previousTail, interval, pictures } = frame
  const turning = body.length > 2 && ahead(body[2], dir) !== body[1]
  const cells = body.join(',')
  const path = useMemo(() => makeTrail(frame), [tick, dir, grew, cells, previousTail])
  const layout = useMemo(() => path.pieces.map((piece) => piece.copies.length).join(''), [path])
  const aim = dir * 90 + (look == null ? 0 : (((look - dir + 6) % 4) - 2) * 35)
  const approaching = grew && current.food === body[0] && current.tick < tick
  // frame may predict the next two moves. Only a confirmed meal at the
  // visible centre can start a swallow, once per face even on a late ack.
  useLayoutEffect(() => {
    const state = motion.current
    const { count, tick, grew, silent, body, dir } = current
    if (silent) setBite(null)
    if (!grew || !count || count <= (state.eaten ?? 0)) return
    state.eaten = count
    if (silent || !motionAllowed()) return
    setBite({
      count,
      tick,
      face,
      gold: count % 3 === 0,
      dx: [0, 1, 0, -1][dir],
      dy: [-1, 0, 1, 0][dir],
      last: (body.length - 1) * steps,
      at: performance.now(),
      duration: swallowTime(current),
    })
  }, [current, face])
  useLayoutEffect(() => {
    const state = motion.current
    state.angles = unwrap(state.angles, aim)
    for (const node of root.current.querySelectorAll('.wg-part-head'))
      node.style.rotate = state.angles + 'deg'
  }, [layout, aim])
  useLayoutEffect(() => {
    const state = motion.current
    const carriage = root.current
    let node = carriage.firstElementChild
    const parts = path.pieces.map(({ i, part, copies }) => ({
      part,
      i,
      nodes: copies.map(([x, y]) => {
        const entry = { node, x, y }
        node = node.nextElementSibling
        return entry
      }),
      sample: state.samples[i] ?? {},
    }))
    const changed = path !== state.path
    state.path = path
    state.samples = parts.map((part) => part.sample)
    const { stride } = path
    const snack = approaching && motionAllowed() && food.current
    if (snack) snack.classList.add('wg-approach')
    let rideFrom = null,
      distance = 0,
      first = changed,
      settled = false,
      wave,
      raf
    function advance(now, moving) {
      if (bite) {
        const pose =
          !document.hidden &&
          document.documentElement.dataset.motion !== 'off' &&
          swallowPose(
            bite,
            now - bite.at,
            state.samples,
            distance * (stride?.dx ?? 0),
            distance * (stride?.dy ?? 0),
          )
        if (!pose) {
          // A slow frame can finish the previous wave in the same commit
          // that accepts the next one. Only retire our own face.
          setBite((active) => (active === bite ? null : active))
          return
        }
        carryFace(layer.current, pose)
        if (!pose.intake) {
          swell(parts, pose.index, wave ?? pose.index)
          wave = pose.index
        }
      }
      if (moving || bite) raf = requestAnimationFrame(paint)
    }
    function paint() {
      const now = performance.now()
      if (settled) return advance(now, false)
      const phase = followPhase(state, path, start, interval, now)
      if (snack) approachSnack(snack, phase, path.trail)
      let moving = phase < 1
      if (rideFrom != null) {
        distance = phase - rideFrom
        const shift = (distance * 100) / size
        carriage.style.transform = 'translate(' + shift * stride.dx + '%, ' + shift * stride.dy + '%)'
        settled = !moving
        return advance(now, moving)
      }
      let correcting = false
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
            sample.duration = Math.min(100, 45 + Math.sqrt(gap) * 45)
            sample.until = now + sample.duration
          } else sample.until = 0
        }
        if (sample.until > now) {
          const mix = (sample.until - now) / sample.duration
          sample.x += sample.dx * mix
          sample.y += sample.dy * mix
          correcting = true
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
      if (stride && !state.hold && !correcting) rideFrom = phase
      first = false
      settled = !moving
      advance(now, moving)
    }
    paint()
    return () => {
      cancelAnimationFrame(raf)
      if (wave != null) swell(parts, null, wave)
      if (snack) {
        snack.classList.remove('wg-approach')
        snack.style.transform = ''
      }
      if (rideFrom == null) return
      // Rebase samples at the last displayed position, not at an estimated
      // time. A late turn can then use exactly the same corner interpolation.
      for (const sample of state.samples) {
        sample.x += distance * stride.dx
        sample.y += distance * stride.dy
      }
      carriage.style.transform = ''
    }
  }, [path, start, interval, bite, approaching, food])
  return (
    <div className={'wg-trail' + (bite ? ' wg-chomp' : '')} data-turn={turning || undefined}>
      <div className="wg-carriage" ref={root}>
        <TrailSprites
          layout={layout}
          head={pictures['snake-head']}
          segment={pictures['snake-segment']}
          tail={pictures['snake-tail']}
        />
        {bite && (
          <span
            key={bite.tick}
            ref={layer}
            className="wg-swallow"
            aria-hidden
            data-meal={bite.count}
            data-tick={bite.tick}
            data-gold={bite.gold || undefined}
          >
            {[0, 1, 2, 3].map((i) => (
              <span className="wg-morsel" key={i}>
                <img alt="" draggable={false} src={bite.face} />
              </span>
            ))}
          </span>
        )}
      </div>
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

  function steer(dir, stamp) {
    const now = performance.now()
    const active = pending.current.filter((item) => item.seq > g.ack)
    const tick = steerAt(g, active, now, dir, stamp)
    if (tick == null || g.finishing) return
    const seq = Math.max(sequence.current, g.ack) + 1
    sequence.current = seq
    pending.current = [...active, { seq, tick, dir }]
    setSent(pending.current)
    move(dir, { seq, tick })
  }
  return { ...path, steer }
}

function StreakMeter({ streak, fuse, t }) {
  const { remaining, target, duration } = fuse
  const degree = 360 / streakSteps
  const label = t('Шагов до конца серии', 'Steps left in the streak')
  return (
    <span
      className="wg-streak"
      role="meter"
      title={label + ' · ' + remaining}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={streakSteps}
      aria-valuenow={remaining}
    >
      {/* Only a new meal relights the fuse. Don't sweep backwards on a refill. */}
      <span
        key={streak.tick}
        className="wg-streak-meter"
        data-low={remaining <= 3 || undefined}
        aria-hidden
        style={{
          '--fuse-start': remaining * degree + 'deg',
          '--fuse-end': target * degree + 'deg',
          '--fuse-time': duration + 'ms',
        }}
      >
        <b>{remaining}</b>
        <span className="wg-fuse-tip" />
      </span>
    </span>
  )
}

function PowerStatus({ g, current, center, t, labels, hazard, streak, fuse, last }) {
  const [notice, setNotice] = useState(null)
  useEffect(() => {
    const { saved, picked, trimmed, silent, tick } = current
    if (silent) setNotice(null)
    else if (saved || picked) setNotice({ saved, picked, trimmed, until: tick + 5 })
  }, [current])
  // Shield and ice already have counters. Leave room for the chain when
  // both are active. A warning must never hide the remaining fuse.
  const message = notice && center.tick < notice.until && (!fuse || notice.saved || notice.trimmed)
  const active = (kind, steps) => (
    <span className="wg-effect" title={labels[kind] + t(' · шагов ', ' · steps ') + steps}>
      <img src={g.pictures[kind]} alt={labels[kind]} />
      <span>{steps}</span>
    </span>
  )
  return (
    <div className="wg-power-status">
      {(center.shield > 0 || center.slow > 0) && (
        <span className="wg-effects">
          {center.shield > 0 && active('shield', center.shield)}
          {center.slow > 0 && active('snow', center.slow)}
        </span>
      )}
      {fuse && <StreakMeter {...{ streak, fuse, t }} />}
      <span role="status">
        {hazard !== undefined ? (
          <strong className="wg-danger">{t('Поворот!', 'Turn!')}</strong>
        ) : message ? (
          notice.saved ? (
            t('Щит спас!', 'Saved!')
          ) : notice.trimmed ? (
            t('Хвост −', 'Tail −') + notice.trimmed
          ) : (
            labels[notice.picked]
          )
        ) : fuse ? (
          <span className="wg-streak-label">
            <span>{t('Серия ', 'Streak ')}</span>×{streak.chain}
          </span>
        ) : last ? (
          t('Последний!', 'Last one!')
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
  const crossing = edgeCrossing(frame, turns, center, hazard)
  const swipe = useRef(null)
  const food = useRef(null)
  // Do not display two snacks while a packet is ahead of the visible head.
  // Never predict a coin amount if the network is behind the animation.
  const current = center.tick < g.tick ? center : g
  const [lastMeal, setLastMeal] = useState(null)
  const streak = mealStreak(lastMeal, current)
  if (streak !== lastMeal) setLastMeal(streak)
  const fuse = streakFuse(streak, current, center, frame, start, performance.now())
  // If a decoded image fails later, the same built-in face follows the
  // snake through the swallow. No second network request during the round.
  const [failed, setFailed] = useState({})
  const faceAt = (index) => (failed[index] ? duck : faces[index]?.image || duck)
  const snack = faceAt(current.count)
  const snackName = snack === duck ? t('Утя', 'Duck') : faces[current.count].name
  const { goal } = rulesFor('snake', g.medal)
  const last = current.count === goal - 1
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
    if (!e.repeat) steer(dir, e.timeStamp)
  })
  useEffect(() => {
    const cancel = () => {
      swipe.current = null
    }
    window.addEventListener('keydown', key)
    window.addEventListener('blur', cancel)
    window.addEventListener('resize', cancel)
    document.addEventListener('visibilitychange', cancel)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('resize', cancel)
      document.removeEventListener('visibilitychange', cancel)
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
    if (dir !== start.last) steer(dir, e.timeStamp)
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
          data-tick={g.tick}
          data-head={g.body[0]}
          data-ack={g.ack}
          style={{ backgroundImage: 'url(' + g.pictures.ice + ')' }}
          onContextMenu={(e) => e.preventDefault()}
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
          <EdgeGuides crossing={crossing} hazard={hazard} />
          <div
            className="wg-rink"
            data-shield={shield > 0 || undefined}
            data-slow={slow > 0 || undefined}
          >
            <Body
              frame={frame}
              start={start}
              look={turns[0]}
              current={current}
              face={faceAt(current.count - 1)}
              food={food}
            />
            <SnakePower current={current} pictures={g.pictures} />
            {hazard !== undefined && (
              <span className="wg-turn wg-danger" style={position(hazard)} aria-hidden>
                !
              </span>
            )}
            {turns.map((dir, index) => {
              const from = index ? ahead(frame.body[0], turns[0]) : frame.body[0]
              const cell = ahead(from, dir)
              if (cell === hazard) return null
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
            {center.food !== -1 && current.food >= 0 && (
              <span
                key={'food' + current.count}
                ref={food}
                className={'wg-food' + (bonus ? ' bonus' : '')}
                data-last={last || undefined}
                style={position(current.food)}
              >
                <img
                  alt={snackName + (room ? ' +' + Math.min(current.value, room) : '')}
                  src={snack}
                  draggable="false"
                  onError={() => {
                    if (snack !== duck) setFailed((prev) => ({ ...prev, [current.count]: true }))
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
      <PowerStatus {...{ g, current, center, t, labels, hazard, streak, fuse, last }} />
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
