import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, RotateCcw, Timer } from 'lucide-react'
import Match from './Match'
import Snake from './Snake'
import './games.css'

const kinds = ['memory', 'snow', 'snake', 'match']

// Freeze the faces at round start, so an emote loading late can never change a pair.
function preload(catalog) {
  const sources = [
    ...new Set(
      catalog
        .filter((item) => item.key.startsWith('twitch_') && !item.animated && item.image)
        .map((item) => item.image),
    ),
  ].slice(0, 14)
  const loaded = new Set()
  const done = Promise.all(
    sources.map(
      (src) =>
        new Promise((resolve) => {
          const img = new Image()
          img.onload = () => {
            loaded.add(src)
            resolve()
          }
          img.onerror = () => resolve()
          img.src = src
        }),
    ),
  )
  const entries = new Map(catalog.map((item) => [item.image, item]))
  return async (kind) => {
    if (loaded.size < 10) await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 950))])
    const emotes = sources.filter((src) => loaded.has(src)).map((src) => entries.get(src))
    // Keep distinct faces within one turn. Replays get a fresh selection.
    if (kind !== 'match') {
      for (let i = emotes.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        const previous = emotes[i]
        emotes[i] = emotes[j]
        emotes[j] = previous
      }
    }
    const local = Array.from({ length: 10 }, (_, i) => {
      const key = 'toy' + ((i % 8) + 1)
      return catalog.find((item) => item.key === key) || { name: key, image: '/art/' + key + '.webp' }
    })
    return [...emotes, ...local].slice(0, 10)
  }
}

function useTime(end) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(interval)
  }, [])
  return Math.max(0, Math.ceil((end - Math.max(now, Date.now())) / 1000))
}

const emptyCatalog = []
export default function Games({ socket, lang, catalog = emptyCatalog }) {
  const t = (ru, en) => (lang === 'ru' ? ru : en)
  const titles = [
    t('Найди пару', 'Matching pairs'),
    t('Снежки', 'Snowball duel'),
    t('Змейка', 'Snake'),
    t('Смайлопад', 'Emote rush'),
  ]
  const rules = [
    t('Откройте 8 пар за минуту.', 'Match 8 pairs in one minute.'),
    t('Опередите соперника в 12 бросках.', 'Race to hit 12 targets first.'),
    t('Поймайте 10 смайликов на льду.', 'Catch 10 emotes on the ice.'),
    t('Соберите 72 очка за 12 ходов.', 'Score 72 points in 12 moves.'),
  ]
  const [g, update] = useState(null)
  const [online, connect] = useState(!!socket?.connected)
  const active = useRef(null)
  const prepare = useRef()
  const faces = useRef([])
  const serial = useRef(0)
  useEffect(() => {
    prepare.current = preload(catalog)
    for (const asset of [
      'ice',
      'snake-head',
      'snake-segment',
      'snake-tail',
      'card',
      'target',
      'snowball',
      ...Array.from({ length: 8 }, (_, i) => 'toy' + (i + 1)),
    ])
      new Image().src = '/art/' + asset + '.webp'
  }, [catalog])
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
  async function play(kind) {
    if (!socket?.connected || active.current) return
    active.current = kind
    update({ kind, starting: true })
    const ticket = ++serial.current
    const loaded = kind === 'snow' ? [] : await prepare.current(kind)
    if (active.current !== kind || ticket !== serial.current || !socket.connected) return
    faces.current = loaded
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
          <div className="wg-lobby">
            {kinds.map((kind, i) => (
              <button key={kind} className="wg-choice" disabled={!online} onClick={() => play(kind)}>
                <img src={`/art/game${i + 1}.webp`} alt="" />
                <span>
                  <strong>{titles[i]}</strong>
                  <span>{rules[i]}</span>
                  <b className="wg-gold">
                    <img alt="" src="/art/coin.webp" /> {t('до', 'up to')} {[30, 32, 36, 30][i]}
                  </b>
                </span>
                <ChevronRight size={20} />
              </button>
            ))}
          </div>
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
            <Memory {...{ g, move, t }} faces={faces.current} />
          ) : g.kind === 'snake' ? (
            <SnakeRound {...{ g, move, t }} faces={faces.current} />
          ) : g.kind === 'match' ? (
            <Match {...{ g, move, t }} catalog={faces.current} />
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

function SnakeRound(props) {
  const ready = useTime(props.g.end) - 90
  return <Snake {...props} ready={ready} />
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
    loss:
      g.kind === 'match'
        ? t('Ходы кончились', 'Out of moves')
        : t('Соперник оказался быстрее', 'Your rival was quicker'),
    crash: t('Хвост попался на зуб!', 'Ouch! You bit your tail!'),
    draw: t('Ничья!', 'A tie!'),
    timeout: t('Время вышло!', 'Time’s up!'),
  }[g.result]
  const icon = g.result === 'win' ? 'cup' : g.result === 'crash' ? 'snake-head' : 'snow'
  return (
    <div className="wg-center" role="status">
      <img alt="" width="68" height="68" src={'/art/' + icon + '.webp'} />
      <strong>{title}</strong>
      {g.cards && (
        <span>
          {t('Пары', 'Pairs')} {g.pairs}/8 · {t('Ходы', 'Moves')} {g.tries}
        </span>
      )}
      {g.body && (
        <span>
          {t('Собрано', 'Collected')} {g.count}/10 · {t('Уровень', 'Level')} {g.level}
        </span>
      )}
      {g.score != null && (
        <span>
          {t('Очки', 'Score')} {g.score}/{g.goal} · {t('Ходы', 'Moves')} {g.turn}/{g.moves}
        </span>
      )}
      {g.mine != null && (
        <span>
          {t('Вы', 'You')} {g.mine} ∶ {g.theirs} {g.rival || t('Бот', 'Bot')}
        </span>
      )}
      {!!g.coins && (
        <b className="wg-gold">
          <img alt="" src="/art/coin.webp" /> +{g.coins}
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

function Memory({ g, move, t, faces }) {
  return (
    <>
      <p>
        {t('Пары', 'Pairs')} {g.pairs}/8 · {t('Ходы', 'Moves')} {g.tries}
      </p>
      <div className="wg-grid wg-memory">
        {g.cards.map((v, i) => (
          <button
            key={i}
            className={
              v
                ? g.cards.indexOf(v) !== g.cards.lastIndexOf(v)
                  ? 'wg-face wg-paired'
                  : 'wg-face'
                : 'wg-back'
            }
            aria-disabled={!!v || !!g.blocked}
            aria-label={v ? faces[v - 1].name : t('Карточка ', 'Card ') + (i + 1)}
            onClick={() => !v && !g.blocked && move(i)}
          >
            <img key={v} alt="" draggable="false" src={v ? faces[v - 1].image : '/art/card.webp'} />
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
      <img alt="" width="56" height="56" src="/art/find.webp" />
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
              <img className={g.hit ? 'wg-hit' : 'wg-rival'} src="/art/snowball.webp" alt="" />
            ) : i === g.target && !g.missed ? (
              <img src="/art/target.webp" alt={t('Мишень', 'Target')} />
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
