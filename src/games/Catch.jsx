import { rewardChange } from './arcadeProgress'
import React, { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { ArcadeFeedback } from './arcadeSounds'
import { directionOf, ignoreGameKey } from './Controls'
import { rulesFor } from '../../shared/arcade.mjs'
import {
  catchLead,
  catchPreview,
  catchWindow,
  createSledSender,
  steerSled,
} from '../../shared/catch.mjs'
import {
  catchCameos,
  catchFlavor,
  catchGuide,
  catchPopupDuration,
  catchPresent,
  catchRunway,
  catchShortcut,
  createCatchArrows,
  fallingGift,
  landedGift,
  scheduleLanding,
} from './catchGifts'
import { giftParade, replaceFailedGift, streakName } from './giftParade'
import './catch.css'

const lanes = [0, 1, 2, 3, 4]
const left = (lane) => 10 + lane * 20 + '%'

function coinHint(caught, t) {
  if (!caught) return t('Монета за первый подарок', 'A coin for your first gift')
  return caught % 2
    ? t('Ещё 2 подарка до монеты', '2 more gifts for a coin')
    : t('Ещё 1 подарок до монеты', '1 more gift for a coin')
}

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

// Use the very same rim and contact clock as the drop. The target stays
// still while the fill closes in, even if a different lane is selected.
// Never restart the fill on every pointermove or network acknowledgement.
function LandingGuide({ cue, contact, ready }) {
  const meter = useRef(null)
  const mounted = useRef(null)
  useLayoutEffect(() => {
    mounted.current ??= performance.now()
    const duration = 550
    meter.current.style.setProperty('--ready-in', contact - mounted.current - duration + 'ms')
    meter.current.style.setProperty('--approach', duration + 'ms')
  }, [contact])
  return (
    <span
      ref={meter}
      className="catch-guide"
      aria-hidden="true"
      data-kind={cue.kind}
      data-ready={ready || undefined}
      style={{ left: left(cue.lane) }}
    />
  )
}

// One compositor animation per wave, even when four lanes are occupied.
// Keep the original clock across renders. Only resync a noticeably late
// wave, e.g. after coming back from a background tab.
function Drop({ row, current, start, inputLead, safe, risk, bonus, pictures, present, onFailure }) {
  const play = useContext(ArcadeFeedback)
  const node = useRef(null)
  const flight = useRef(null)
  const { at, fall, kind, lane, snow } = row
  useLayoutEffect(() => {
    const delay = start + at - fall - performance.now()
    // The animation delay is relative to mount, not the last render.
    // Avoid reading layout or restarting in-flight animations on movement.
    if (
      !flight.current ||
      flight.current.animation.playState === 'idle' ||
      Math.abs(flight.current.start - start) > 90
    ) {
      flight.current?.animation.cancel()
      flight.current?.cancelLanding?.()
      delete node.current.dataset.landed
      const travel = fall - inputLead
      const duration = travel + catchWindow
      flight.current = {
        start,
        // A soft impact belongs to the moving parcel. Its score, miss or
        // bonus arrives separately when the server closes this wave.
        cancelLanding:
          kind === 'gift'
            ? scheduleLanding(start + at - inputLead, () => {
                node.current.dataset.landed = ''
                play('land', { pan: (lane - 2) * 0.18 })
              })
            : undefined,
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
  }, [at, fall, start, inputLead, kind, lane, play, current])
  useLayoutEffect(
    () => () => {
      flight.current?.animation.cancel()
      flight.current?.cancelLanding?.()
      flight.current = null
    },
    [],
  )
  return (
    <div
      className="catch-drop"
      aria-hidden
      ref={node}
      data-current={current || undefined}
      style={{ '--contact': catchWindow + 'ms' }}
    >
      {present ? (
        <span
          className="catch-present"
          data-present={present.name}
          data-cameo={present.cameo}
          data-bonus={bonus || undefined}
          style={{ left: left(lane) }}
        >
          <img className="catch-face" alt="" draggable="false" src={present.src} onError={onFailure} />
          {present.box && <img className="catch-box" src={present.box} alt="" draggable="false" />}
        </span>
      ) : (
        <img style={{ left: left(lane) }} alt="" src={pictures[kind]} />
      )}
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
function useSled(g, move, pad, nextContact) {
  const play = useContext(ArcadeFeedback)
  const [{ lane, moved }, setLane] = useState({ lane: g.lane, moved: 0 })
  const sled = useRef(null)
  const slide = useRef(steerSled(null, g.lane, 0))
  const target = useRef(g.lane)
  const seq = useRef(g.ack)
  const animation = useRef(null)
  const contact = useRef(0)
  const [steering, setSteering] = useState(null)
  const [strike, setStrike] = useState(null)
  const drag = useRef(null)
  const send = useRef(move)
  // The starting lane is visible before the player has selected any lane.
  const [sender] = useState(() =>
    createSledSender(
      (x) => {
        send.current(x, ++seq.current)
        play('pad', { volume: 0.5, pan: (x - 2) * 0.18 })
      },
      g.ack ? g.lane : null,
    ),
  )
  useLayoutEffect(() => {
    send.current = move
    contact.current = nextContact
  }, [move, nextContact])
  useLayoutEffect(() => sender.cancel, [sender])

  function go(x, dragging = false) {
    if (!lanes.includes(x)) return
    const now = performance.now()
    if (x === target.current && !seq.current && !dragging) setLane({ lane: x, moved: now })
    if (x !== target.current) {
      target.current = x
      setLane({ lane: x, moved: now })
      const motion = (slide.current = steerSled(slide.current, x, now))
      animation.current?.cancel()
      animation.current = sled.current.animate(
        [{ transform: translate(motion.from) }, { transform: translate(x) }],
        motion.duration,
      )
    } else if (dragging) return
    // Discrete presses, releases and last-moment corrections go straight
    // through. Only coalesce continuous drag samples far from contact.
    sender.select(x, dragging && now < contact.current - 70)
  }

  const [arrows] = useState(() =>
    createCatchArrows(
      (delta) => {
        const x = target.current + delta
        if (!lanes.includes(x)) return false
        go(x)
        return true
      },
      setSteering,
      setStrike,
    ),
  )

  function select(lane) {
    arrows.reset()
    drag.current = null
    go(lane)
  }

  function hold(delta, id) {
    drag.current = null
    if (id == null) arrows.tap(delta)
    else arrows.down(id, delta)
  }

  useEffect(() => {
    const cancel = () => {
      arrows.reset()
      drag.current = null
      sender.flush()
    }
    function key(e) {
      if (e.key === 'Tab') return cancel()
      const shortcut = catchShortcut(e)
      if (shortcut >= 0) {
        if (ignoreGameKey(e)) return
        e.preventDefault()
        if (!e.repeat) select(shortcut)
        return
      }
      const dir = directionOf(e)
      if (dir !== 1 && dir !== 3) return
      e.preventDefault()
      if (!e.repeat) hold(dir === 1 ? 1 : -1, e.code || e.key)
    }
    const release = (e) => arrows.up(e.code || e.key)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', cancel)
    window.addEventListener('pagehide', cancel)
    document.addEventListener('visibilitychange', cancel)
    window.addEventListener('resize', cancel)
    return () => {
      cancel()
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('pagehide', cancel)
      document.removeEventListener('visibilitychange', cancel)
      window.removeEventListener('resize', cancel)
    }
  }, [pad, arrows, sender])

  function steer(e, dragging = false) {
    const d = drag.current
    if (d?.id !== e.pointerId) return
    const position = (e.clientX - d.x) / d.width
    // Ignore fingertip jitter around the boundary during a drag. A fresh
    // tap always chooses the exact lane, including the starting lane.
    if (e.type !== 'pointerdown' && Math.abs(position - target.current - 0.5) < 0.56) {
      go(target.current, dragging)
      return
    }
    go(Math.max(0, Math.min(4, Math.floor(position))), dragging)
  }
  function release(e) {
    if (drag.current?.id !== e.pointerId) return
    drag.current = null
    sender.flush()
  }
  const board = {
    onPointerDown(e) {
      if (
        document.hidden ||
        e.defaultPrevented ||
        e.button !== 0 ||
        (!e.isPrimary && e.pointerType !== 'touch')
      )
        return
      arrows.reset()
      const rect = e.currentTarget.getBoundingClientRect()
      drag.current = { id: e.pointerId, x: rect.left, width: rect.width / 5 }
      steer(e)
      if (!capture(e)) release(e)
    },
    onPointerMove: (e) => steer(e, true),
    onPointerUp(e) {
      steer(e)
      release(e)
    },
    onPointerCancel: release,
    onLostPointerCapture: release,
  }
  function button(delta) {
    return {
      'aria-keyshortcuts': delta < 0 ? 'ArrowLeft A' : 'ArrowRight D',
      'data-held': steering === delta || undefined,
      'data-strike': strike === delta || undefined,
      onPointerDown(e) {
        if (
          document.hidden ||
          e.defaultPrevented ||
          e.button !== 0 ||
          (!e.isPrimary && e.pointerType !== 'touch')
        )
          return
        e.preventDefault()
        hold(delta, capture(e) ? e.pointerId : null)
      },
      onPointerMove(e) {
        if (!(e.buttons & 1)) return arrows.up(e.pointerId)
        const key = document.elementFromPoint(e.clientX, e.clientY)?.closest('.wg-key')
        const overPad = key && key.parentElement === e.currentTarget.parentElement
        arrows.slide(e.pointerId, overPad ? (key.dataset.slot === '3' ? -1 : 1) : null)
      },
      onPointerUp: (e) => arrows.up(e.pointerId),
      onPointerCancel: (e) => arrows.up(e.pointerId),
      onLostPointerCapture: (e) => arrows.up(e.pointerId),
      onClick(e) {
        if (!document.hidden && !e.detail && !e.nativeEvent.pointerType) hold(delta, null)
      },
    }
  }
  const impact = g.event && g.event !== 'miss' && lane === g.landed && moved <= g.received
  return {
    lane,
    active: !!g.ack || !!moved,
    board,
    button,
    select,
    sled,
    impact,
    steering: steering ?? strike,
  }
}

// On a busy phone the tap can already have ended by the time the event
// arrives. Apply the tap once without leaving a repeat timer behind.
function capture(e) {
  try {
    e.currentTarget.setPointerCapture(e.pointerId)
    return true
  } catch (error) {
    if (error.name !== 'NotFoundError') throw error
    return false
  }
}

const translate = (lane) => 'translateX(' + lane * 100 + '%)'

export default function Catch({ g, move, t, pad, left: limit }) {
  const { seconds, goal, gifts } = rulesFor('catch', g.medal)
  const start = g.end - seconds * 1000
  const [inputLead] = useState(() => catchLead(g))
  // Match the server countdown. A delayed or restored round may already be live.
  const [deadline] = useState(() => start - 300)
  const [parade, setParade] = useState(null)
  const [cameos, setCameos] = useState({})
  const { giftArt } = g
  useEffect(() => {
    if (!giftArt) return
    const controller = new AbortController()
    const time = Math.min(1800, deadline - performance.now())
    giftParade(giftArt, controller.signal, time).then((list) => {
      if (controller.signal.aborted) return
      setParade(performance.now() < deadline ? list : [])
      // The first guest enters the preview after four waves. Even on
      // a slow connection, freeze its appearance before the first catch.
      const by = deadline + 2000
      // Reserve a gap after aborting a hung request so the other, already
      // decoded guests can still join the run.
      if (performance.now() < by - 300)
        catchCameos(giftArt.images, controller.signal, by - performance.now() - 300).then(
          (available) => {
            if (!controller.signal.aborted && performance.now() < by) setCameos(available)
          },
        )
    })
    return () => controller.abort()
  }, [giftArt, deadline])
  const present = (number) => catchPresent(number, cameos, parade || [], g.pictures.gift)
  // Publish only the resolved art, never a guess based on a wave number.
  // The next server confirmation can arrive before React paints that wave.
  useLayoutEffect(() => {
    giftArt?.setRoster((state) => catchFlavor(present(landedGift(state))))
  }, [giftArt, cameos, parade, g.pictures.gift])
  function onFailure(e) {
    const src = e.currentTarget.getAttribute('src')
    const name = e.currentTarget.parentElement?.dataset.cameo
    if (name) setCameos((old) => (old[name]?.src === src ? { ...old, [name]: null } : old))
    else if (src !== g.pictures.gift) setParade((list) => list && replaceFailedGift(list, src))
  }
  const collected = present(landedGift(g))
  const flavor = catchFlavor(collected)
  const guestName = { pizza: t('Пицца', 'Pizza'), gg: 'GG', dodo: t('Додо', 'Dodo') }
  const labels = {
    gift: t('Подарок', 'Gift'),
    shield: t('Щит', 'Shield'),
  }
  const next = g.rows[0]
  const at = next?.at
  // One wake-up per visible wave. A late acknowledgement must never
  // point back at a drop that has already disappeared.
  const [clock, setClock] = useState(g.received)
  const preview = catchPreview(g, start, inputLead, Math.max(clock, g.received))
  const { cue, shield, index, expires } = preview
  useLayoutEffect(() => {
    if (!Number.isFinite(expires)) return
    const now = performance.now()
    if (now >= expires) {
      setClock(now)
      return
    }
    const timer = setTimeout(
      () => setClock(Math.max(expires, performance.now())),
      Math.ceil(expires - now),
    )
    return () => clearTimeout(timer)
  }, [expires])
  const { lane, active, board, button, select, sled, impact, steering } = useSled(
    g,
    move,
    pad,
    cue ? expires - catchWindow : 0,
  )
  // With motion off, leave a brief static result. Each wave is a new
  // receipt. Repeated timing corrections must not extend its lifetime.
  const popup = useRef(null)
  useLayoutEffect(() => {
    const node = popup.current
    if (!node) return
    const now = performance.now()
    const contact = at == null ? Infinity : start + at - inputLead
    // The final GG has only the short gap before the result screen. Bind
    // both animations to that gap, including after a delayed confirmation.
    const duration = catchPopupDuration(contact - now, g.end - now)
    if (!duration) {
      node.hidden = true
      return
    }
    node.style.setProperty('--popup-life', duration + 'ms')
    const timer = setTimeout(() => {
      node.hidden = true
    }, duration)
    return () => clearTimeout(timer)
  }, [g.wave])
  const { bonus, danger: threatened, risk, inReach } = catchGuide(g, preview, lane, limit)
  const stay = active ? catchRunway(g.rows, preview, lane) : 0
  const nextGift = cue && present(fallingGift(g, index))
  const description = nextGift?.box ? nextGift.name : guestName[nextGift?.cameo]
  const itemName =
    cue &&
    (bonus ? t('Подарок с бонусом', 'Bonus gift') : labels[cue.kind]) +
      (description ? ' · ' + description : '')
  const target = cue && itemName + ' · ' + t('полоса ', 'lane ') + (cue.lane + 1)
  const missed = gifts - g.caught - g.giftsLeft
  const needed = goal - g.caught
  const delta = rewardChange(g.earned, g.delta, limit)
  // Keep the shield instructions in the status line. When they take the
  // place of a guest's milestone, carry its short name on the reward.
  const guest =
    g.event === 'bonus' && g.streak < 20 && (g.shield > 0 || next?.kind === 'shield')
      ? streakName(g.streak)
      : null
  const feedback = {
    gift: delta ? t('Подарок +1', 'Gift +1') : t('Пойман!', 'Caught!'),
    miss: t('Мимо', 'Missed'),
    bonus: (guest || t('Серия', 'Streak')) + (delta ? ' +' + delta : '!'),
    snow: delta ? t('Снежок −1', 'Snow −1') : t('Снежок!', 'Snowball!'),
    shield: t('Щит ×3', 'Shield ×3'),
  }
  // GG already spells out its name. Keep the amount or confirmation next
  // to the lettering and leave milestone text untouched on bonus waves.
  if (flavor === 'gg') {
    if (delta) feedback.gift = '+1'
  } else if (collected?.cameo) {
    feedback.gift = guestName[collected.cameo] + (delta ? ' +1' : '!')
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
          <i aria-hidden="true">
            {[0, 1, 2, 3].map((n) => (
              <i key={n} data-lit={n < (g.streak && (g.streak % 4 || 4)) || undefined} />
            ))}
          </i>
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
          data-roster={parade === null ? 'waiting' : 'ready'}
          style={{ backgroundImage: 'url(' + g.pictures['arc-valley'] + ')' }}
          {...board}
          role="group"
          aria-label={t('Выберите полосу', 'Choose a lane')}
        >
          {lanes.map((x) => {
            const danger = !shield && cue?.snow.includes(x)
            const name = danger ? t('Снежок', 'Snowball') : cue?.lane === x && itemName
            return (
              <button
                type="button"
                className="catch-lane"
                key={x}
                aria-pressed={x === lane}
                aria-keyshortcuts={String(x + 1)}
                aria-label={t('Полоса ', 'Lane ') + (x + 1) + (name ? ' · ' + name : '')}
                data-target={cue?.lane === x ? cue.kind : undefined}
                data-danger={danger || undefined}
                data-protected={(shield > 0 && Math.abs(x - lane) <= 1) || undefined}
                onClick={(e) => {
                  if (!document.hidden && !e.detail && !e.nativeEvent.pointerType) select(x)
                }}
              >
                <span className="catch-number" aria-hidden="true">
                  {x + 1}
                </span>
              </button>
            )
          })}
          {cue && (
            <LandingGuide
              key={cue.at}
              cue={cue}
              contact={expires - catchWindow}
              ready={inReach && (active || cue.kind === 'shield')}
            />
          )}
          {g.event && (
            <b
              ref={popup}
              key={g.wave}
              className="catch-pop"
              data-event={g.event}
              data-present={collected?.name}
              data-cameo={collected?.cameo}
              data-flavor={flavor}
              style={{ '--lane-x': 10 + g.landed * 20 + 'cqw' }}
            >
              {collected && (
                <img src={collected.src} alt={flavor === 'gg' ? guestName.gg : ''} onError={onFailure} />
              )}
              {flavor === 'twitch' && <img className="catch-wrap" src={collected.box} alt="" />}
              {flavor === 'gg' && <img className="catch-echo" src={collected.src} alt="" />}
              {feedback[g.event]}
            </b>
          )}
          {g.rows.map((row, i) => (
            <Drop
              key={row.at}
              row={row}
              current={i === index}
              present={present(fallingGift(g, i))}
              onFailure={onFailure}
              pictures={g.pictures}
              start={start}
              inputLead={inputLead}
              safe={i < g.shield}
              risk={i === index && risk}
              bonus={i === 0 && bonus}
            />
          ))}
          <div
            ref={sled}
            className="catch-sled"
            data-drive={steering ?? undefined}
            data-threat={threatened || undefined}
            style={{ transform: translate(lane) }}
          >
            <img
              src={g.pictures['arc-sled']}
              alt=""
              data-impact={impact ? g.wave % 2 : undefined}
              data-event={impact ? g.event : undefined}
            />
            {threatened && (
              <span className="catch-evade" aria-hidden="true" data-left={cue.lane < lane || undefined}>
                {cue.lane < lane ? <ArrowLeft strokeWidth={3} /> : <ArrowRight strokeWidth={3} />}
              </span>
            )}
            {shield > 0 && <img className="catch-guard" src={g.pictures['shield']} alt="" />}
          </div>
          {!g.wave && <Countdown {...{ start, t }} />}
        </div>
      </div>
      <p className="catch-notice" role="status">
        {target && <span className="catch-a11y">{target}. </span>}
        {shield > 0 ? (
          <>
            <span className="catch-charges">
              <img src={g.pictures['shield']} alt={labels.shield} />
              {shield}
            </span>{' '}
            {stay > 1
              ? t('Ловим рядом · ' + stay + ' подряд', 'Stay here to catch ' + stay)
              : t('Ловим рядом', 'Wider catch')}
          </>
        ) : cue?.kind === 'shield' ? (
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
        ) : g.streak >= 4 && g.streak % 4 < 2 && needed > 4 ? (
          <span className="catch-chain" data-streak={Math.floor(g.streak / 4)}>
            {t('Серия', 'Streak')}&nbsp;×{g.streak - (g.streak % 4)}&nbsp;· {streakName(g.streak)}
          </span>
        ) : needed <= 0 || needed > g.giftsLeft ? (
          t('До финиша · ', 'Gifts left · ') + g.giftsLeft
        ) : g.earned >= limit || needed <= 4 ? (
          t('До цели · ', 'Still needed · ') + needed
        ) : !g.wave && g.latency >= 80 ? (
          t('Касание → меняйте полосу', 'Switch lanes on contact')
        ) : g.wave < 4 ? (
          coinHint(g.caught, t)
        ) : (
          t('4 подряд → +1', '4 in a row → +1')
        )}
      </p>
      {pad && (
        <div
          className="wg-pad wg-cross catch-pad"
          role="group"
          aria-label={t('Управление', 'Controls')}
          onContextMenu={(e) => e.preventDefault()}
        >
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
        {t('Касание или свайп. Клавиши ← →, A/D или 1–5.', 'Tap, drag or use ← →, A/D or 1–5.')}
      </small>
    </>
  )
}
