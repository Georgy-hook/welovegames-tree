import { rewardChange } from './arcadeProgress'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { directionOf } from './Controls'
import { rulesFor } from '../../shared/arcade.mjs'
import { catchLead, createSledHold } from '../../shared/catch.mjs'
import './catch.css'

const lanes = [0, 1, 2, 3, 4]
const left = (lane) => 10 + lane * 20 + '%'

function Countdown({ start, t }) {
  const [seconds, setSeconds] = useState(3)
  useEffect(() => {
    let timer
    function tick() {
      const ms = start - performance.now()
      const left = Math.ceil(ms / 1000)
      setSeconds(left)
      if (left > 0) timer = setTimeout(tick, ms - (left - 1) * 1000 + 1)
    }
    tick()
    return () => clearTimeout(timer)
  }, [start])
  return (
    seconds > 0 && (
      <strong className="wg-countdown">
        {t('Старт через ', 'Starting in ')}
        {seconds}
      </strong>
    )
  )
}

// One compositor animation per wave, even when four lanes are occupied.
// Keep the original clock across renders. Only resync a noticeably late
// wave, e.g. after coming back from a background tab.
function Drop({ row, start, inputLead, safe, risk, bonus, pictures }) {
  const node = useRef(null)
  const flight = useRef(null)
  const { at, fall, kind, lane, snow } = row
  useLayoutEffect(() => {
    const delay = start + at - fall - performance.now()
    // The animation delay is relative to mount, not the last render.
    // Avoid reading layout or restarting in-flight animations on movement.
    if (!flight.current || Math.abs(flight.current.start - start) > 90) {
      flight.current?.animation.cancel()
      const travel = fall - inputLead
      const duration = travel + 100
      flight.current = {
        start,
        animation: node.current.animate(
          // The rim sits 6% of the field width above the runners. The gift
          // extends another half sprite below its center. After contact let
          // it sink out of sight instead of hovering until the server replies.
          [
            { transform: 'translateY(-110%)', opacity: 1 },
            {
              offset: travel / duration,
              transform: 'translateY(calc(-1% - 6cqw - min(7cqw,7.5cqh)))',
              opacity: 1,
            },
            { transform: 'translateY(calc(-1% - 6cqw))', opacity: 0 },
          ],
          { delay, duration, fill: 'both' },
        ),
      }
    }
  }, [at, fall, start, inputLead])
  useLayoutEffect(
    () => () => {
      flight.current?.animation.cancel()
      flight.current = null
    },
    [],
  )
  return (
    <div className="catch-drop" aria-hidden ref={node}>
      <img data-bonus={bonus || undefined} style={{ left: left(lane) }} alt="" src={pictures[kind]} />
      {bonus && <img className="catch-extra" style={{ left: left(lane) }} alt="" src={pictures.coin} />}
      {snow.map((x) => (
        <span className="catch-snow" data-safe={safe || undefined} key={x} style={{ left: left(x) }}>
          <img alt="" src={pictures.snowball} />
          <b>{safe ? '✓' : risk ? '−1' : '!'}</b>
        </span>
      ))}
    </div>
  )
}

// The sled responds locally. Coalesce only fast drag samples, preserving
// the last lane, and always send absolute positions instead of deltas.
function useSled(g, move, pad, start, inputLead) {
  const [lane, setLane] = useState(g.lane)
  const target = useRef(g.lane)
  const seq = useRef(g.ack)
  // The starting lane is visible before the player has selected any lane.
  const packet = useRef({ sent: g.ack ? g.lane : null, due: 0 })
  const [held] = useState(createSledHold)
  const drag = useRef(null)
  const send = useRef(move)
  useLayoutEffect(() => {
    send.current = move
    packet.current.contact = g.rows.length ? start + g.rows[0].at - inputLead : 0
  }, [move, start, g.rows, inputLead])

  function go(x) {
    const p = packet.current
    if ((x === target.current && p.sent !== null) || !lanes.includes(x)) return
    target.current = x
    setLane(x)
    clearTimeout(p.timer)
    if (x === p.sent) return
    function flush() {
      p.sent = x
      p.due = performance.now() + 55
      send.current(x, ++seq.current)
    }
    // Never hold the trailing drag sample past the visible catch.
    const now = performance.now()
    const wait = (p.contact >= now ? Math.min(p.due, p.contact) : p.due) - now
    if (wait > 0) p.timer = setTimeout(flush, wait)
    else flush()
  }

  function hold(delta, id) {
    drag.current = null
    held.hold(id, () => {
      const x = target.current + delta
      if (!lanes.includes(x)) return false
      go(x)
      return true
    })
  }

  useEffect(() => {
    const cancel = () => {
      held.stop()
      drag.current = null
    }
    function key(e) {
      const dir = directionOf(e)
      if (dir !== 1 && dir !== 3) return
      e.preventDefault()
      if (!e.repeat) hold(dir === 1 ? 1 : -1, e.code || e.key)
    }
    const release = (e) => held.stop(e.code || e.key)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', cancel)
    window.addEventListener('resize', cancel)
    return () => {
      cancel()
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('resize', cancel)
    }
  }, [pad, held])
  useEffect(() => () => clearTimeout(packet.current.timer), [])

  function steer(e) {
    const d = drag.current
    if (d?.id !== e.pointerId) return
    go(Math.max(0, Math.min(4, Math.floor((e.clientX - d.x) / d.width))))
  }
  function release(e) {
    if (drag.current?.id === e.pointerId) drag.current = null
  }
  const board = {
    onPointerDown(e) {
      if (e.button !== 0 || (!e.isPrimary && e.pointerType !== 'touch') || drag.current) return
      held.stop()
      e.currentTarget.setPointerCapture(e.pointerId)
      const rect = e.currentTarget.getBoundingClientRect()
      drag.current = { id: e.pointerId, x: rect.left, width: rect.width / 5 }
      steer(e)
    },
    onPointerMove: steer,
    onPointerUp(e) {
      steer(e)
      release(e)
    },
    onPointerCancel: release,
    onLostPointerCapture: release,
  }
  function button(delta) {
    return {
      onPointerDown(e) {
        if (e.button !== 0 || (!e.isPrimary && e.pointerType !== 'touch')) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        hold(delta, e.pointerId)
      },
      onPointerUp: (e) => held.stop(e.pointerId),
      onPointerCancel: (e) => held.stop(e.pointerId),
      onLostPointerCapture: (e) => held.stop(e.pointerId),
      onClick(e) {
        if (!e.detail) go(target.current + delta)
      },
    }
  }
  return { lane, board, button, go }
}

export default function Catch({ g, move, t, pad, left: limit }) {
  const { seconds, goal, max, gifts } = rulesFor('catch', g.medal)
  const start = g.end - seconds * 1000
  const [inputLead] = useState(() => catchLead(g))
  const { lane, board, button, go } = useSled(g, move, pad, start, inputLead)
  const labels = {
    gift: t('Подарок', 'Gift'),
    shield: t('Щит', 'Shield'),
  }
  const next = g.rows[0]
  const bonus =
    next?.kind === 'gift' && g.streak % 4 === 3 && g.earned + (1 - (g.caught % 2)) < Math.min(max, limit)
  const target =
    next &&
    (bonus ? t('Подарок с бонусом', 'Bonus gift') : labels[next.kind]) +
      ' · ' +
      t('полоса ', 'lane ') +
      (next.lane + 1)
  const missed = gifts - g.caught - g.giftsLeft
  const needed = goal - g.caught
  const delta = rewardChange(g.earned, g.delta, limit)
  const feedback = {
    gift: delta ? t('Подарок +1', 'Gift +1') : t('Пойман!', 'Caught!'),
    miss: t('Мимо', 'Missed'),
    bonus: t('Серия', 'Streak') + (delta ? ' +' + delta : '!'),
    snow: delta ? t('Снежок −1', 'Snow −1') : t('Снежок!', 'Snowball!'),
    shield: t('Щит ×3', 'Shield ×3'),
  }
  return (
    <>
      <div className="catch-stats">
        <span>
          <img src={g.pictures['gift']} alt={labels.gift} />{' '}
          {g.caught >= goal ? g.caught + ' ✓' : g.caught + '/' + goal}
        </span>
        <span className="catch-streak" data-earned={g.event === 'bonus' || undefined}>
          {t('Серия', 'Streak')} {g.streak}
          <i aria-hidden="true" style={{ '--progress': g.streak ? (g.streak % 4 || 4) / 4 : 0 }} />
        </span>
        <span className="wg-gold">
          {limit ? (
            <>
              <img src={g.pictures.coin} alt={t('Монеты', 'Coins')} /> +{Math.min(g.earned, limit)}
            </>
          ) : (
            t('Мимо ', 'Missed ') + missed
          )}
        </span>
      </div>
      <div className="wg-playfield">
        <div
          className="wg-catch catch-field"
          style={{ backgroundImage: 'url(' + g.pictures['arc-valley'] + ')' }}
          {...board}
          role="group"
          aria-label={t('Выберите полосу', 'Choose a lane')}
        >
          {lanes.map((x) => (
            <button
              type="button"
              className="catch-lane"
              key={x}
              aria-pressed={x === lane}
              aria-label={t('Полоса ', 'Lane ') + (x + 1)}
              data-protected={(g.shield > 0 && Math.abs(x - lane) <= 1) || undefined}
              onClick={(e) => {
                if (!e.detail) go(x)
              }}
            />
          ))}
          {g.rows.map((row, i) => (
            <Drop
              key={row.at}
              row={row}
              pictures={g.pictures}
              start={start}
              inputLead={inputLead}
              safe={i < g.shield}
              risk={i === 0 && g.risk && g.earned <= limit}
              bonus={i === 0 && bonus}
            />
          ))}
          <div className="catch-sled" style={{ transform: 'translateX(' + lane * 100 + '%)' }}>
            <img
              src={g.pictures['arc-sled']}
              alt=""
              data-impact={g.event && g.event !== 'miss' ? g.wave % 2 : undefined}
            />
            {g.shield > 0 && <img className="catch-guard" src={g.pictures['shield']} alt="" />}
          </div>
          {g.event && (
            <b
              key={g.wave}
              className="catch-pop"
              data-event={g.event}
              style={{ left: Math.max(19, Math.min(81, 10 + g.landed * 20)) + '%' }}
            >
              {feedback[g.event]}
            </b>
          )}
          {!g.wave && <Countdown {...{ start, t }} />}
        </div>
      </div>
      <p className="catch-notice" role="status">
        {target && <span className="catch-a11y">{target}. </span>}
        {g.shield > 0 ? (
          <>
            <img src={g.pictures['shield']} alt={labels.shield} /> {t('Ловим рядом', 'Wider catch')} ·{' '}
            {g.shield}
          </>
        ) : next?.kind === 'shield' ? (
          t('Щит на 3 волны', 'Shield for 3 waves')
        ) : !g.giftsLeft ? (
          !missed ? (
            t('Все подарки ваши!', 'Every gift caught!')
          ) : (
            t('Финиш!', 'Finish!')
          )
        ) : needed === g.giftsLeft ? (
          t('Ловите каждый!', 'Catch every gift left!')
        ) : g.event === 'snow' ? (
          t('Серия сбита!', 'Streak lost!')
        ) : bonus ? (
          t('Поймайте бонус +1', 'Catch the +1 bonus')
        ) : needed <= 0 || needed > g.giftsLeft ? (
          t('До финиша · ', 'Gifts left · ') + g.giftsLeft
        ) : g.earned >= limit || needed <= 4 ? (
          t('До цели · ', 'Still needed · ') + needed
        ) : !g.wave && g.latency >= 80 ? (
          t('Касание → меняйте полосу', 'Switch lanes on contact')
        ) : g.wave < 4 ? (
          t('Монета за 1-й, 3-й, 5-й…', 'A coin for #1, #3, #5…')
        ) : (
          t('4 подряд → +1', '4 in a row → +1')
        )}
      </p>
      {pad && (
        <div className="wg-pad wg-cross catch-pad" role="group" aria-label={t('Управление', 'Controls')}>
          <button
            type="button"
            className="wg-key"
            data-slot="3"
            aria-label={t('Влево', 'Left')}
            {...button(-1)}
          >
            <ArrowLeft aria-hidden strokeWidth={2.8} />
          </button>
          <button
            type="button"
            className="wg-key"
            data-slot="1"
            aria-label={t('Вправо', 'Right')}
            {...button(1)}
          >
            <ArrowRight aria-hidden strokeWidth={2.8} />
          </button>
        </div>
      )}
      <small>
        {t(
          'Нажимайте на полосу или ведите пальцем. На клавиатуре используйте ←\u00a0→ или A/D.',
          'Tap a lane, drag or use ← → or A/D.',
        )}
      </small>
    </>
  )
}
