import { rewardChange } from './arcadeProgress'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { rulesFor } from '../../shared/arcade.mjs'
import { throwWindow } from '../../shared/duel.mjs'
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

function feedback(g, t, goal, rounds) {
  if (!g.turn)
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
  if (g.hit === false) return t('Очко соперника', 'Rival scores')
  if (g.tooSoon) return t('Рано!', 'Too soon!')
  if (g.missed) return t('Мимо!', 'Miss!')
  if (g.target < 0) return t('Без очков', 'No points')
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
  return clock?.turn === g.turn && expired !== g.turn ? clock : null
}

export function Duel({ g, move, t, pad, left }) {
  const reward = g.hit ? rewardChange(g.mine * 2, 2, left) : 0
  const { rounds, goal } = rulesFor('snow', g.medal)
  const sent = useRef(null)
  const status = useRef(null)
  const clock = useThrowClock(g)
  const [submitted, setSubmitted] = useState(null)
  const awaiting = g.target >= 0 && !g.missed
  const open = awaiting && submitted !== g.turn && !!clock
  function shoot(cell) {
    // All controls share one attempt, even before the server replies.
    if (!open || sent.current === g.turn || performance.now() >= clock.end) return
    sent.current = g.turn
    setSubmitted(g.turn)
    move(cell)
  }
  useLayoutEffect(() => {
    function key(e) {
      if (
        !open ||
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
      shoot(Number(e.key) - 1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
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
        style={{ backgroundImage: 'url(' + g.pictures.ice + ')' }}
        aria-label={t('Снежки, поле 3 на 3', 'Snowballs, 3 by 3 board')}
      >
        {Array.from({ length: 9 }, (_, i) => {
          const aim = open && g.target === i
          const hit = g.hitCell === i
          const miss = g.missedCell === i
          const hint = g.hintRow === Math.floor(i / 3)
          return (
            <button
              type="button"
              key={i}
              data-key={i + 1}
              data-hint={hint || undefined}
              data-missed={miss || undefined}
              data-hit={hit ? (g.hit ? 'self' : 'rival') : undefined}
              aria-disabled={!open}
              aria-keyshortcuts={String(i + 1)}
              aria-label={(aim ? t('Мишень ', 'Target ') : t('Клетка ', 'Cell ')) + (i + 1)}
              className={aim ? 'wg-target' : ''}
              onPointerDown={(e) => {
                if (
                  !open ||
                  !e.isPrimary ||
                  e.button !== 0 ||
                  e.defaultPrevented ||
                  e.altKey ||
                  e.ctrlKey ||
                  e.metaKey ||
                  e.shiftKey
                )
                  return
                shoot(i)
                e.currentTarget.focus({ preventScroll: true })
              }}
              onClick={(e) => {
                // Board also forwards touch releases with detail zero. Keep only
                // keyboard, virtual pad and assistive clicks without a pointer.
                if (e.type === 'click' && !e.detail && !e.nativeEvent.pointerType) shoot(i)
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
              ) : aim ? (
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
        data-miss={g.missed || undefined}
        aria-live="polite"
        aria-atomic="true"
      >
        {g.turn > 0 && `${g.turn}/${rounds} · `}
        {awaiting && submitted === g.turn
          ? t('Бросок…', 'Throwing…')
          : awaiting && !clock
            ? t('Ждём итог…', 'Waiting…')
            : feedback(g, t, goal, rounds)}
        {open && g.duration > 0 && (
          <i
            aria-hidden="true"
            key={g.turn}
            style={{
              animationDuration: clock.duration + 'ms',
              animationDelay: Math.min(0, clock.end - clock.start - clock.duration) + 'ms',
            }}
          />
        )}
      </p>
      <small>
        {t('Нажмите на мишень или клавишу 1–9.', 'Tap the target or press 1–9.')}
        <br />
        {t(
          'Попадите трижды подряд, и мы подсветим ряд следующей мишени.',
          'Hit three in a row to reveal the next target’s row.',
        )}
      </small>
    </>
  )
}
