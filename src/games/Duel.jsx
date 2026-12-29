import { rewardChange } from './arcadeProgress'
import React, { useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { rulesFor } from '../../shared/arcade.mjs'
import {
  canThrow,
  duelPhase,
  hintCells,
  personalBest,
  practiceThrow,
  targetTheme,
  throwWindow,
  warningTime,
} from '../../shared/duel.mjs'
import { Board } from './Board'
import { RoundIcon, useRoundArt } from './RoundArt'
import { ignoreGameKey } from './Controls'
import { ArcadeFeedback } from './arcadeSounds'
import { playDuelHit } from './arcadeCues.js'
import './duel.css'
import './duel-impact.css'

function targetName(topic, t) {
  if (topic === 'bets') return t('Ставки', 'Bets')
  if (topic === 'casino') return t('Казино', 'Casino')
  if (topic === 'syberia') return 'Syberia 3'
  return t('Вихорьков', 'Vikhorkov')
}

function targetTitle(topic, t) {
  return topic === 'syberia' ? t('Прохождение Syberia 3', 'Syberia 3 playthrough') : targetName(topic, t)
}

function quip(topic, t, alternate) {
  if (topic === 'bets')
    return alternate ? t('Ставки в сугроб!', 'Bets on ice!') : t('Ставки в бан!', 'Bets banned!')
  if (topic === 'casino')
    return alternate ? t('Слот замёрз!', 'Slot frozen!') : t('Слот в бан!', 'Slot banned!')
  if (topic === 'syberia')
    return alternate ? t('Опять завтра!', 'Tomorrow again!') : t('Завтра, чат!', 'Tomorrow, chat!')
  return alternate ? t('Оп-оп!', 'Oop!') : t('Чат, проветрим!', 'Air it out, chat!')
}

// The ticket pieces, steam and comic puff share one decoded sheet. Each
// reel uses the actual centre seven from the cabinet visible on the tile.
function Impact({ topic, pictures, snowball }) {
  // A slow image must not start a second effect halfway through a hit.
  const [art] = useState(pictures)
  const texture = art?.[topic] && (topic === 'casino' ? art.casino : art.impact)
  return (
    <>
      <i
        aria-hidden="true"
        className="duel-effect"
        data-effect={topic}
        hidden={!texture}
        style={texture ? { '--effect-sheet': 'url(' + texture + ')' } : undefined}
      >
        {texture &&
          (topic === 'casino' ? (
            <>
              {[0, 1, 2].map((n) => (
                <i className="duel-reel" key={n}>
                  <i />
                </i>
              ))}
            </>
          ) : topic === 'bets' ? (
            <>
              <i className="duel-paper-left" />
              <i className="duel-paper-right" />
              <i className="duel-football" />
            </>
          ) : topic === 'syberia' ? (
            <>
              <i className="duel-plume" />
              <i className="duel-cloud" />
              <i className="duel-cloud" />
            </>
          ) : (
            <i className="duel-puff" />
          ))}
      </i>
      <RoundIcon className="duel-splat" src={art?.splat} fallback={snowball} />
    </>
  )
}

// A throw can wait for the other seat. Only a confirmed hit leaves snow.
function Snowball({ hit, snowball, pictures, topic }) {
  return (
    <>
      <img className="duel-throw" src={snowball} draggable="false" alt="" />
      {hit && <Impact topic={topic} pictures={pictures} snowball={snowball} />}
    </>
  )
}

// Only one timer per open shot. The CSS countdown has no per-frame JS work,
// and the quarter-time color cue also works with motion switched off.
function Deadline({ clock, style }) {
  const [urgent, setUrgent] = useState(false)
  useLayoutEffect(() => {
    const remaining = warningTime(clock) - performance.now()
    if (remaining <= 0) {
      setUrgent(true)
      return
    }
    const timer = setTimeout(() => setUrgent(true), Math.ceil(remaining))
    return () => clearTimeout(timer)
  }, [clock])
  return (
    <i aria-hidden="true" className="duel-deadline" data-urgent={urgent || undefined} style={style} />
  )
}

function useNumberKeys(area, count, shoot) {
  const fire = useEffectEvent((cell, stamp) => shoot?.(cell, stamp))
  const active = !!shoot
  useLayoutEffect(() => {
    if (!active) return
    function key(e) {
      if (
        ignoreGameKey(e) ||
        e.repeat ||
        e.shiftKey ||
        area.current?.closest('[inert]') ||
        !/^[1-9]$/.test(e.key) ||
        Number(e.key) > count
      )
        return
      e.preventDefault()
      fire(Number(e.key) - 1, e.timeStamp)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [area, count, active])
}

function primary(e) {
  return (
    !document.hidden &&
    e.isPrimary &&
    e.button === 0 &&
    !e.defaultPrevented &&
    !e.altKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.shiftKey
  )
}

// Warm up on the same art, keys and pointer-down timing as the real board.
// No matchmaking traffic, score or coins. Unmounting cancels the next target.
function Warmup({ g, t }) {
  const area = useRef(null)
  const play = useContext(ArcadeFeedback)
  const pictures = useRoundArt(g)
  const [drill, setDrill] = useState({ target: 1, start: 0, throws: 0 })
  const waiting = drill.target < 0
  const topic = targetTheme(drill.throws + (waiting ? 0 : 1))
  function tap(cell, stamp) {
    const now = performance.now()
    const choice = Math.floor(Math.random() * 2)
    setDrill((prev) => practiceThrow(prev, cell, stamp, now, g.end, choice))
  }
  useNumberKeys(area, 3, waiting ? null : tap)
  useEffect(() => {
    if (!waiting) return
    const controller = new AbortController()
    if (drill.hit) playDuelHit(play, topic, drill.cell, { volume: 0.52, signal: controller.signal })
    else play?.('miss', { volume: 0.52, pan: (drill.cell - 1) * 0.25 })
    return () => controller.abort()
  }, [drill, waiting, play, topic])
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(
      () => {
        if (performance.now() >= g.end) return
        setDrill({ ...drill, target: drill.next, start: performance.now() })
      },
      drill.hit ? 540 + Math.random() * 100 : 350 + Math.random() * 220,
    )
    return () => clearTimeout(timer)
  }, [drill, waiting, g.end])
  const cue =
    waiting && drill.hit === false
      ? t('Мимо!', 'Miss!')
      : waiting && drill.reaction != null
        ? drill.reaction + t(' мс', ' ms')
        : waiting
          ? quip(topic, t, false)
          : targetName(topic, t) + ' №' + (drill.target + 1)
  return (
    <div
      className="duel-drill"
      ref={area}
      role="group"
      aria-label={t('Разминка без очков', 'Unscored warm-up')}
    >
      <div role="status" aria-atomic="true">
        {t('Разминка', 'Warm-up')} · {cue}
      </div>
      {[0, 1, 2].map((cell) => {
        const target = drill.target === cell
        const result = waiting && drill.cell === cell
        const hit = result && drill.hit
        return (
          <button
            key={cell}
            type="button"
            aria-disabled={waiting}
            aria-keyshortcuts={String(cell + 1)}
            aria-label={(target ? targetTitle(topic, t) + ' №' : t('Клетка ', 'Cell ')) + (cell + 1)}
            data-target={target || undefined}
            data-topic={target || hit ? topic : undefined}
            data-result={result ? (drill.hit ? 'hit' : 'miss') : undefined}
            onPointerDown={(e) => {
              if (!waiting && primary(e)) tap(cell, e.timeStamp)
            }}
            onClick={(e) => {
              if (!waiting && !e.detail && !e.nativeEvent.pointerType) tap(cell, e.timeStamp)
            }}
          >
            {(target || (hit && topic !== 'gust')) && (
              <img
                className="duel-poster"
                src={pictures?.[topic] || g.pictures.target}
                alt=""
                draggable="false"
              />
            )}
            {hit ? (
              <Snowball hit snowball={g.pictures.snowball} topic={topic} pictures={pictures} />
            ) : result ? (
              '×'
            ) : null}
            <span>{cell + 1}</span>
          </button>
        )
      })}
    </div>
  )
}

export function Search({ g, t, left: limit }) {
  const { rounds, goal, max } = rulesFor('snow', g.medal)
  const [now, setNow] = useState(() => performance.now())
  const left = Math.max(0, Math.ceil((g.end - now) / 1000))
  useEffect(() => {
    if (!left) return
    const next = g.end - (left - 1) * 1000
    const timer = setTimeout(() => setNow(performance.now()), Math.ceil(next - performance.now()) + 1)
    return () => clearTimeout(timer)
  }, [g.end, left, now])
  return (
    <div className="wg-center wg-search">
      <strong role="status">
        <img
          alt=""
          data-preview="rule-find"
          onLoad={(e) => {
            e.currentTarget.dataset.ready = ''
          }}
          width="26"
          height="26"
          src="/art/find.webp"
        />
        {t('Ищем соперника…', 'Finding a rival…')}
      </strong>
      <span role="timer">
        {left
          ? t(`Через ${left} с подключится бот.`, `A bot will join in ${left}s.`)
          : t('Подключаем бота…', 'Connecting a bot…')}
      </span>
      {left > 0 && <Warmup key={g.id} g={g} t={t} />}
      <small>
        <span>
          {t('Один бросок на мишень. Попадите первым!', 'One throw per target. Hit it first!')}
        </span>
        <span>
          {limit === 0
            ? t('Лимит монет исчерпан. Играем на рекорд.', 'Coin limit reached. Play for a record.')
            : limit < max
              ? t(
                  `Сейчас можно выиграть до ${limit} из ${max} монет.`,
                  `Earn up to ${limit} of ${max} coins right now.`,
                )
              : t(
                  'За попадание 2 монеты, за победу ещё 8.',
                  'Get 2 coins per hit and 8 more for a win.',
                )}
        </span>
        <span>
          {g.medal
            ? t(
                `Медаль за победу и минимум ${goal} попаданий из ${rounds}.`,
                `Win with at least ${goal} hits in ${rounds} rounds for a medal.`,
              )
            : t('Мишень не бывает дважды подряд в одной клетке.', 'Targets never repeat back to back.')}
        </span>
      </small>
    </div>
  )
}

function feedback(g, t, goal, rounds, phase, topic) {
  if (phase === 'ready')
    return g.medal
      ? t(`Медаль за ${goal} из ${rounds}`, `Medal for ${goal} of ${rounds}`)
      : t('Приготовьтесь…', 'Get ready…')
  if (g.hit) return quip(topic, t, g.turn > rounds / 2)
  if (phase === 'pending') return t('Бросок…', 'Throwing…')
  if (phase === 'early') return t('Рано!', 'Too soon!')
  if (phase === 'miss') return t('Мимо!', 'Miss!')
  if (phase === 'late') return t('Не успели!', 'Too late!')
  if (phase === 'rival') return t('+1 сопернику', 'Rival scores')
  if (phase === 'timeout') return t('Время вышло', 'Time’s up')
  if (g.rivalMissed) return t(`Ваш шанс! №${g.target + 1}`, `Your shot! #${g.target + 1}`)
  if (g.turn === rounds) return t(`Финал! №${g.target + 1}`, `Last shot! #${g.target + 1}`)
  if (g.turn === 5 || g.turn === 9) return t(`Быстрее! №${g.target + 1}`, `Faster! #${g.target + 1}`)
  return targetTitle(topic, t) + ' №' + (g.target + 1)
}

function useThrowClock(g) {
  const [clock, setClock] = useState(null)
  const [expired, setExpired] = useState(null)
  useLayoutEffect(() => {
    const now = performance.now()
    setClock((previous) => throwWindow(previous, g, now))
  }, [g])
  useLayoutEffect(() => {
    if (!clock) return
    const left = clock.end - performance.now()
    if (left <= 0) {
      setExpired(clock)
      return
    }
    const timer = setTimeout(() => setExpired(clock), Math.ceil(left))
    return () => clearTimeout(timer)
  }, [clock])
  const current = clock && clock.turn === g.turn && clock.id === g.id ? clock : null
  return { clock: current, open: !!current && expired !== current && current.end > current.start }
}

export function Duel({ g, move, t, pad, left }) {
  const reward = g.hit ? rewardChange(g.mine * 2, 2, left) : 0
  const { rounds, goal } = rulesFor('snow', g.medal)
  const sent = useRef(null)
  const status = useRef(null)
  const { clock, open: inTime } = useThrowClock(g)
  const [shot, setShot] = useState(null)
  const phase = duelPhase(g, shot, inTime)
  const open = phase === 'aim'
  const pictures = useRoundArt(g)
  const topic = targetTheme(g.turn)
  const name = targetName(topic, t)
  const best = personalBest(g, shot)
  const cells = hintCells(g)
  // Keep the punchline on *every* successful throw, including a third in a
  // row. The next cell numbers temporarily replace the round counter.
  const next =
    cells.length === 2
      ? `${cells[0] + 1} / ${cells[1] + 1}`
      : cells.length === 3
        ? `${cells[0] + 1}–${cells[2] + 1}`
        : ''
  const timer = open
    ? {
        animationDuration: clock.duration + 'ms',
        animationDelay: Math.min(0, clock.end - clock.start - clock.duration) + 'ms',
      }
    : {
        animationDuration: g.duration + 'ms',
        animationDelay: Math.min(0, g.remaining - g.duration) + 'ms',
      }
  function shoot(cell, stamp) {
    // All controls share one attempt, even before the server replies.
    if (document.hidden || g.target < 0 || g.missed || !canThrow(clock, stamp, performance.now())) return
    if (sent.current?.turn === g.turn && sent.current.id === g.id) return
    sent.current = { id: g.id, turn: g.turn, cell, previousBest: g.fastest }
    setShot(sent.current)
    move(cell)
  }
  useNumberKeys(status, 9, clock ? shoot : null)
  function aim(e) {
    if (!clock || !primary(e)) return
    const grid = e.currentTarget
    let button = e.target.closest('button')
    if (!button) {
      // Split the dead space symmetrically. Only a pointer in a gutter
      // needs measurements, so direct hits have no synchronous layout read.
      const first = grid.firstElementChild.getBoundingClientRect()
      const last = grid.lastElementChild.getBoundingClientRect()
      const x = Math.round((2 * (e.clientX - first.x - first.width / 2)) / (last.x - first.x))
      const y = Math.round((2 * (e.clientY - first.y - first.height / 2)) / (last.y - first.y))
      if (x < 0 || x > 2 || y < 0 || y > 2) return
      button = grid.children[3 * y + x]
    }
    if (!button || button.parentElement !== grid) return
    shoot(Number(button.dataset.key) - 1, e.timeStamp)
    button.focus({ preventScroll: true })
  }
  const rival = g.rival || t('Бот', 'Bot')
  const opponent = g.replaced
    ? t('Соперник вышел, его заменил бот', 'Your rival left. A bot took over.')
    : rival
  return (
    <>
      <div className="wg-score">
        <span>{t('Вы', 'You')}</span>
        <b key={g.mine + g.theirs} data-scored={g.mine + g.theirs > 0 || undefined}>
          {g.mine} ∶ {g.theirs}
        </b>
        <span title={opponent} aria-live="polite">
          {rival}
        </span>
      </div>
      <Board
        kind={g.kind}
        columns={3}
        phase={open ? g.turn : 0}
        t={t}
        pad={pad}
        className="wg-grid wg-snow"
        onActivate={shoot}
        onPointerDown={aim}
        data-phase={phase}
        style={{ backgroundImage: 'url(' + g.pictures.ice + ')' }}
        aria-label={t('Снежки, поле 3 на 3', 'Snowballs, 3 by 3 board')}
      >
        {Array.from({ length: 9 }, (_, i) => {
          const aim = open && g.target === i
          const pending = phase === 'pending' && shot.cell === i
          const hit = g.hitCell === i
          const miss = g.missedCell === i
          const showTarget = g.target === i && !miss
          const spent = showTarget && !aim && !pending
          const hint = cells.includes(i)
          return (
            <button
              type="button"
              key={i}
              data-key={i + 1}
              data-topic={showTarget || hit ? topic : undefined}
              data-pending={pending || undefined}
              data-hint={hint || undefined}
              data-missed={miss || undefined}
              data-spent={spent || undefined}
              data-hit={hit ? (g.hit ? 'self' : 'rival') : undefined}
              aria-disabled={!open}
              aria-keyshortcuts={String(i + 1)}
              aria-description={
                hit && best != null ? t(`Лучший бросок ${best} мс`, `Fastest hit ${best} ms`) : undefined
              }
              aria-label={
                (aim
                  ? t('Мишень ', 'Target ') + targetTitle(topic, t) + ' №'
                  : hint
                    ? t('Возможная мишень ', 'Possible target ')
                    : t('Клетка ', 'Cell ')) +
                (i + 1)
              }
              className={aim ? 'wg-target' : ''}
              onClick={(e) => {
                // Keys and pad use onActivate. Only standalone assistive
                // clicks may throw here, never a pointer release.
                if (e.type === 'click' && !e.detail && !e.nativeEvent.pointerType) shoot(i, e.timeStamp)
              }}
            >
              {(showTarget || (hit && topic !== 'gust')) && (
                <RoundIcon
                  className="duel-poster"
                  key={g.turn}
                  src={pictures?.[topic]}
                  fallback={g.pictures.target}
                />
              )}
              {(pending || hit) && (
                <Snowball
                  key={'throw-' + g.turn}
                  hit={hit}
                  snowball={g.pictures.snowball}
                  topic={topic}
                  pictures={pictures}
                />
              )}
              {hit && (
                <>
                  {reward > 0 && <b aria-hidden="true">+{reward}</b>}
                  {best != null && (
                    <span className="duel-best" aria-hidden="true">
                      {best}
                      {t(' мс', ' ms')}
                    </span>
                  )}
                </>
              )}
              {aim && <Deadline key={g.turn + '-timer'} clock={clock} style={timer} />}
              {aim && topic !== 'gust' && (
                <span className="duel-topic" aria-hidden="true">
                  {name}
                </span>
              )}
              {!hit && !pending && !showTarget && (miss ? <span aria-hidden="true">×</span> : i + 1)}
            </button>
          )
        })}
      </Board>
      <p
        ref={status}
        className="wg-feedback"
        data-miss={phase === 'miss' || phase === 'early' || undefined}
        aria-live="polite"
        aria-atomic="true"
      >
        <span>
          {g.turn > 0 && !next && `${g.turn}/${rounds} · `}
          {feedback(g, t, goal, rounds, phase, topic)}
          {next && (
            <em className="duel-next">
              <span className="sr-only">{t(' Дальше ', ' Next ')}</span>
              <span aria-hidden="true">→ </span>
              {next}
            </em>
          )}
        </span>
        {(open || g.target < 0) && g.duration > 0 && (
          <i
            aria-hidden="true"
            key={`${g.id}:${g.turn}:${open ? 'aim' : 'prepare'}`}
            data-prepare={!open || undefined}
            style={timer}
          />
        )}
      </p>
      <small>
        {t('Нажмите на мишень или цифру ', 'Tap the target or press ')}
        <span className="duel-keys">1–9.</span>
        <br />
        {t(
          'Три попадания подряд покажут, где ждать мишень.',
          'Hit three in a row to see where to aim next.',
        )}
      </small>
    </>
  )
}
