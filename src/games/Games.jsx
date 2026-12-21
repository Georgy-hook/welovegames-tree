import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronRight,
  Coins,
  Crosshair,
  HeartCrack,
  Hourglass,
  RotateCcw,
  Snowflake,
  Timer,
  Trophy,
} from 'lucide-react'
import './games.css'

const kinds = ['memory', 'snow', 'snake']
const arrows = [ArrowUp, ArrowRight, ArrowDown, ArrowLeft]
const keys = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'KeyW', 'KeyD', 'KeyS', 'KeyA']

function useTime(end) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(interval)
  }, [])
  return Math.max(0, Math.ceil((end - Math.max(now, Date.now())) / 1000))
}

export default function Games({ socket, lang }) {
  const t = (ru, en) => (lang === 'ru' ? ru : en)
  const titles = [t('Найди пару', 'Matching pairs'), t('Снежки', 'Snowball duel'), t('Змейка', 'Snake')]
  const rules = [
    t('Найдите 8 пар игрушек за минуту.', 'Match 8 pairs of ornaments in one minute.'),
    t(
      'Попадите в мишень раньше соперника. У каждого 12 бросков.',
      'Hit the target before your rival does. You each get 12 throws.',
    ),
    t(
      'Соберите 10 игрушек за 90 секунд. Берегите хвост!',
      'Collect 10 ornaments in 90 seconds. Mind your tail!',
    ),
  ]
  const [g, update] = useState(null)
  const [online, connect] = useState(!!socket?.connected)
  const active = useRef(null)
  useEffect(() => {
    for (let i = 1; i <= 8; i++) new Image().src = `/art/toy${i}.webp`
  }, [])
  useEffect(() => {
    function receive(state) {
      if (state.kind !== active.current) return
      if (state.result) active.current = null
      update({ ...state, end: Date.now() + state.remaining })
    }
    function offline() {
      if (active.current) {
        update({ kind: active.current, result: 'offline' })
        active.current = null
      }
      connect(false)
    }
    const ready = () => connect(true)
    if (!socket) return
    connect(socket.connected)
    socket.on('connect', ready).on('disconnect', offline).on('game', receive)
    return () => {
      socket.off('game', receive).off('connect', ready).off('disconnect', offline)
      if (active.current && socket.connected) socket.emit('game:leave')
      active.current = null
    }
  }, [socket])

  function leave() {
    if (active.current && socket?.connected) socket.emit('game:leave')
    active.current = null
    update(null)
  }
  function play(kind) {
    if (!socket?.connected || active.current) return
    active.current = kind
    update({ kind, starting: true })
    socket.emit('game:start', kind)
  }
  function move(i) {
    if (active.current && socket.connected) socket.emit('game:move', g.id, i, g.turn)
  }
  const index = kinds.indexOf(g?.kind)
  return (
    <section className="wg-games">
      {!online && <p role="status">{t('Ждём подключения…', 'Reconnecting…')}</p>}
      {!g ? (
        <>
          {kinds.map((kind, i) => (
            <button key={kind} className="wg-choice" disabled={!online} onClick={() => play(kind)}>
              <img src={`/art/game${i + 1}.webp`} alt="" />
              <span>
                <strong>{titles[i]}</strong>
                <span>{rules[i]}</span>
                <b className="wg-gold">
                  <Coins size={16} /> {t('до', 'up to')} {i === 1 ? 32 : 30}
                </b>
              </span>
              <ChevronRight size={20} />
            </button>
          ))}
          <small>
            {t(
              'За любые 5 минут можно заработать до 150 монет во всех играх вместе.',
              'Earn up to 150 coins across all games in any five minutes.',
            )}
          </small>
        </>
      ) : (
        <>
          <div className="wg-bar">
            <button className="btn soft" onClick={leave}>
              <ArrowLeft size={17} /> {t('Игры', 'Games')}
            </button>
            <strong>{titles[index]}</strong>
            {g.end && !g.result && g.kind !== 'snow' ? <Clock g={g} /> : <span />}
          </div>
          {g.result ? (
            <Result {...{ g, t, online, play }} />
          ) : g.starting ? (
            <p>{t('Готовим поле…', 'Setting up…')}</p>
          ) : g.kind === 'memory' ? (
            <Memory {...{ g, move, t }} />
          ) : g.kind === 'snake' ? (
            <Snake {...{ g, move, t }} />
          ) : g.searching ? (
            <Search {...{ g, t }} />
          ) : (
            <Duel {...{ g, move, t }} />
          )}
        </>
      )}
    </section>
  )
}

function Clock({ g }) {
  const seconds = Math.min(g.kind === 'snake' ? 90 : 60, useTime(g.end))
  return (
    <span className="wg-clock">
      <Timer size={16} /> {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </span>
  )
}

function Result({ g, t, online, play }) {
  const title = {
    busy: t('Игра уже открыта в другой вкладке.', 'You’re already playing in another tab.'),
    offline: t('Связь прервалась', 'Connection lost'),
    failed: t('Не удалось начислить монеты', 'Couldn’t add coins'),
    win: t('Победа!', 'You won!'),
    loss: t('Соперник оказался быстрее', 'Your rival was quicker'),
    crash: t('Хвост попался на зуб!', 'Ouch! You bit your tail!'),
    draw: t('Ничья!', 'A tie!'),
    timeout: t('Время вышло!', 'Time’s up!'),
  }[g.result]
  const Icon = g.result === 'win' ? Trophy : g.result === 'crash' ? HeartCrack : Snowflake
  return (
    <div className="wg-center" role="status">
      <Icon size={48} className="wg-gold" />
      <strong>{title}</strong>
      {g.cards && (
        <span>
          {t('Пары', 'Pairs')} {g.pairs}/8 · {t('Ходы', 'Moves')} {g.tries}
        </span>
      )}
      {g.body && (
        <span>
          {t('Игрушки', 'Ornaments')} {g.count}/10
        </span>
      )}
      {g.mine != null && (
        <span>
          {t('Вы', 'You')} {g.mine} ∶ {g.theirs} {g.rival || t('Бот', 'Bot')}
        </span>
      )}
      {!!g.coins && (
        <b className="wg-gold">
          <Coins /> +{g.coins}
        </b>
      )}
      {g.capped && (
        <small>
          {t(
            'Достигнут лимит в 150 монет за 5 минут.',
            'You’ve reached the five-minute limit of 150 coins.',
          )}
        </small>
      )}
      <button className="btn" disabled={!online} onClick={() => play(g.kind)}>
        <RotateCcw size={17} /> {t('Ещё раз', 'Play again')}
      </button>
    </div>
  )
}

function Memory({ g, move, t }) {
  return (
    <>
      <p>
        {t('Пары', 'Pairs')} {g.pairs}/8 · {t('Ходы', 'Moves')} {g.tries}
      </p>
      <div className="wg-grid wg-memory">
        {g.cards.map((v, i) => (
          <button
            key={i}
            className={v ? 'wg-face' : ''}
            aria-disabled={!!v || !!g.blocked}
            aria-label={v ? t('Игрушка ', 'Ornament ') + v : t('Карточка ', 'Card ') + (i + 1)}
            onClick={() => !v && !g.blocked && move(i)}
          >
            {v ? <img alt="" src={`/art/toy${v}.webp`} /> : <Snowflake />}
          </button>
        ))}
      </div>
      <small>
        {t(
          'Открывайте по две карточки. Каждая пара стоит 2 монеты, весь набор — 30.',
          'Turn over two cards at a time. Earn 2 coins per pair or 30 for all eight.',
        )}
      </small>
    </>
  )
}

function Search({ g, t }) {
  const left = useTime(g.end)
  return (
    <div className="wg-center" role="status">
      <Hourglass size={38} />
      <strong>{t('Ищем соперника…', 'Finding a rival…')}</strong>
      <span>
        {t('Если никто не придёт, через ', 'A bot will join in ')}
        {left}
        {t(' с подключится бот.', 's if nobody joins.')}
      </span>
    </div>
  )
}

function Duel({ g, move, t }) {
  useEffect(() => {
    function key(e) {
      if (!e.repeat && /^[1-9]$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey)
        move(Number(e.key) - 1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [move])
  return (
    <>
      <div className="wg-score">
        <span>{t('Вы', 'You')}</span>
        <b>
          {g.mine} ∶ {g.theirs}
        </b>
        <span>{g.rival || t('Бот', 'Bot')}</span>
      </div>
      <div className="wg-grid wg-snow">
        {Array.from({ length: 9 }, (_, i) => (
          <button
            key={i}
            className={g.target === i && !g.missed ? 'wg-target' : ''}
            onClick={() => g.target >= 0 && !g.missed && move(i)}
          >
            {i === g.hitCell ? (
              <img src="/art/game2.webp" alt="" />
            ) : i === g.target && !g.missed ? (
              <Crosshair aria-label={t('Мишень', 'Target')} />
            ) : (
              i + 1
            )}
          </button>
        ))}
      </div>
      <p aria-live="polite">
        {g.turn}/12 ·{' '}
        {g.missed
          ? t('Мимо!', 'Miss!')
          : g.hit === true
            ? t('В точку!', 'You hit it!')
            : g.hit === false
              ? t('Очко соперника', 'Rival scores')
              : g.target >= 0
                ? t('Бросайте!', 'Throw!')
                : t('Приготовьтесь…', 'Get ready…')}
      </p>
      <small>
        {t(
          'Нажмите на мишень или клавишу 1–9. За попадание 2 монеты, за победу ещё 8.',
          'Tap the target or press 1–9. Earn 2 coins per hit and 8 more for a win.',
        )}
      </small>
    </>
  )
}

function Snake({ g, move, t }) {
  const swipe = useRef(null)
  const Head = arrows[g.dir]
  const ready = useTime(g.end) - 90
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
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return
    move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0)
    swipe.current = null
  }
  return (
    <>
      <p>
        {ready > 0 ? (
          t('Старт через ', 'Starting in ') + ready
        ) : (
          <>
            {t('Игрушки', 'Ornaments')} {g.count}/10 · <Coins size={16} /> +{3 * g.count}
          </>
        )}
      </p>
      <div
        className="wg-grid wg-snake"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          swipe.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerMove={turn}
        onPointerCancel={() => (swipe.current = null)}
        onPointerUp={() => (swipe.current = null)}
      >
        {Array.from({ length: 144 }, (_, i) => {
          const part = g.body.indexOf(i)
          return (
            <span
              key={i}
              className={part === 0 ? 'wg-head' : part > 0 ? 'wg-tail' : i === g.food ? 'wg-food' : ''}
            >
              {part === 0 ? (
                <Head />
              ) : (
                i === g.food && (
                  <img alt="" draggable="false" src={`/art/toy${1 + (g.count % 8)}.webp`} />
                )
              )}
            </span>
          )
        })}
      </div>
      <div className="wg-pad">
        {[3, 0, 2, 1].map((i) => {
          const Icon = arrows[i]
          return (
            <button
              key={i}
              className="btn soft"
              aria-label={t(['Вверх', 'Вправо', 'Вниз', 'Влево'], ['Up', 'Right', 'Down', 'Left'])[i]}
              onClick={() => move(i)}
            >
              <Icon />
            </button>
          )
        })}
      </div>
      <small>
        {t(
          'Смахивайте по полю или жмите стрелки. Через край можно пройти насквозь. За игрушку 3 монеты.',
          'Swipe or use arrow keys to turn. Cross an edge to come out the other side. Earn 3 coins per ornament.',
        )}
      </small>
    </>
  )
}
