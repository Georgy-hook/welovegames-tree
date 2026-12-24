import { rewardChange } from './arcadeProgress'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { rulesFor } from '../../shared/arcade.mjs'
import { canThrow, duelPhase, throwWindow } from '../../shared/duel.mjs'
import { Board } from './Board'
import './duel.css'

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
      <img
        alt=""
        data-preview="rule-find"
        onLoad={(e) => {
          e.currentTarget.dataset.ready = ''
        }}
        width="56"
        height="56"
        src="/art/find.webp"
      />
      <strong role="status">{t('Ищем соперника…', 'Finding a rival…')}</strong>
      <span role="timer">
        {left
          ? t(`Через ${left} с подключится бот.`, `A bot will join in ${left}s.`)
          : t('Подключаем бота…', 'Connecting a bot…')}
      </span>
      <small>
        {t('Один бросок на мишень. Попадите первым!', 'One throw per target. Hit it first!')}
        <br />
        {limit === 0
          ? t('Лимит монет исчерпан. Играем на рекорд.', 'Coin limit reached. Play for a record.')
          : limit < max
            ? t(
                `Сейчас можно выиграть до ${limit} из ${max} монет.`,
                `Earn up to ${limit} of ${max} coins right now.`,
              )
            : t('За попадание 2 монеты, за победу ещё 8.', 'Get 2 coins per hit and 8 more for a win.')}
        <br />
        {g.medal
          ? t(
              `Для медали попадите хотя бы ${goal} раз из ${rounds}.`,
              `Win with at least ${goal} hits in ${rounds} rounds for a medal.`,
            )
          : t('Три попадания подряд дают подсказку.', 'Hit three in a row to earn a hint.')}
      </small>
    </div>
  )
}

function feedback(g, t, goal, rounds, phase) {
  if (phase === 'ready')
    return g.medal
      ? t(`Медаль за ${goal} из ${rounds}`, `Medal for ${goal} of ${rounds}`)
      : t('Приготовьтесь…', 'Get ready…')
  if (g.hintRow != null)
    return t(`Серия ${g.streak} · ряд ${g.hintRow + 1}`, `Streak ${g.streak} · row ${g.hintRow + 1}`)
  if (g.hit && g.medal && g.mine <= goal) return t(`Медаль ${g.mine}/${goal}`, `Medal ${g.mine}/${goal}`)
  if (g.hit === true)
    return g.streak > 1
      ? t(`Серия из ${g.streak}!`, `${g.streak} in a row!`)
      : t('В точку!', 'You hit it!')
  if (phase === 'pending') return t('Бросок…', 'Throwing…')
  if (phase === 'early') return t('Рано!', 'Too soon!')
  if (phase === 'miss') return t('Мимо!', 'Miss!')
  if (phase === 'late') return t('Не успели!', 'Too late!')
  if (phase === 'rival') return t('+1 сопернику', 'Rival scores')
  if (phase === 'timeout') return t('Время вышло', 'Time’s up')
  if (g.rivalMissed) return t(`Ваш шанс! №${g.target + 1}`, `Your shot! #${g.target + 1}`)
  return t('Мишень ', 'Target ') + (g.target + 1)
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
      setExpired(clock.turn)
      return
    }
    const timer = setTimeout(() => setExpired(clock.turn), Math.ceil(left))
    return () => clearTimeout(timer)
  }, [clock])
  const current = clock && clock.turn === g.turn && clock.id === g.id ? clock : null
  return { clock: current, open: !!current && expired !== g.turn }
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
  function shoot(cell, stamp) {
    // All controls share one attempt, even before the server replies.
    if (document.hidden || g.target < 0 || g.missed || !canThrow(clock, stamp, performance.now())) return
    if (sent.current?.turn === g.turn && sent.current.id === g.id) return
    sent.current = { id: g.id, turn: g.turn, cell }
    setShot(sent.current)
    move(cell)
  }
  useLayoutEffect(() => {
    function key(e) {
      if (
        document.hidden ||
        !clock ||
        e.repeat ||
        e.defaultPrevented ||
        e.isComposing ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.shiftKey ||
        status.current?.closest('[inert]') ||
        e.target?.isContentEditable ||
        e.target?.closest?.('input,textarea,select,[role="textbox"]') ||
        !/^[1-9]$/.test(e.key)
      )
        return
      e.preventDefault()
      shoot(Number(e.key) - 1, e.timeStamp)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function aim(e) {
    if (
      document.hidden ||
      !clock ||
      !e.isPrimary ||
      e.button !== 0 ||
      e.defaultPrevented ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey
    )
      return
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
          const showTarget = g.target === i && (open || phase === 'miss' || phase === 'pending')
          const hit = g.hitCell === i
          const miss = g.missedCell === i
          const hint = g.hintRow === Math.floor(i / 3)
          return (
            <button
              type="button"
              key={i}
              data-key={i + 1}
              data-pending={pending || undefined}
              data-hint={hint || undefined}
              data-missed={miss || undefined}
              data-hit={hit ? (g.hit ? 'self' : 'rival') : undefined}
              aria-disabled={!open}
              aria-keyshortcuts={String(i + 1)}
              aria-label={(aim ? t('Мишень ', 'Target ') : t('Клетка ', 'Cell ')) + (i + 1)}
              className={aim ? 'wg-target' : ''}
              onClick={(e) => {
                // Keys and pad use onActivate. Only standalone assistive
                // clicks may throw here, never a pointer release.
                if (e.type === 'click' && !e.detail && !e.nativeEvent.pointerType) shoot(i, e.timeStamp)
              }}
            >
              {hit ? (
                <>
                  <img
                    className={g.hit ? 'wg-hit' : 'wg-rival'}
                    draggable="false"
                    src={g.pictures.snowball}
                    alt=""
                  />
                  {reward > 0 && <b aria-hidden="true">+{reward}</b>}
                </>
              ) : pending ? (
                <img draggable="false" src={g.pictures.snowball} alt="" />
              ) : showTarget ? (
                <img draggable="false" src={g.pictures.target} alt={t('Мишень', 'Target')} />
              ) : miss ? (
                <span aria-hidden="true">×</span>
              ) : (
                i + 1
              )}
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
          {g.turn > 0 && `${g.turn}/${rounds} · `}
          {feedback(g, t, goal, rounds, phase)}
        </span>
        {(open || g.target < 0) && g.duration > 0 && (
          <i
            aria-hidden="true"
            key={open ? 'aim' : 'prepare'}
            data-prepare={!open || undefined}
            style={{
              animationDuration: (open ? clock.duration : g.duration) + 'ms',
              animationDelay:
                Math.min(0, open ? clock.end - clock.start - clock.duration : g.remaining - g.duration) +
                'ms',
            }}
          />
        )}
      </p>
      <small>
        {t('Нажмите на мишень или цифру ', 'Tap the target or press ')}
        <span className="duel-keys">1–9.</span>
        <br />
        {t(
          'Три попадания подряд подсветят ряд следующей мишени.',
          'Hit three in a row to reveal the next target’s row.',
        )}
      </small>
    </>
  )
}
