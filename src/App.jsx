import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Menu as Bars, ArrowLeft, Heart, Clock3, TreePine, Trees, Plus, WifiOff, X } from 'lucide-react'
import { art, clock, useSession, catalogForLang } from './session'
import { Menu, Modal, About } from './Panels'
import { Profile, Chat, Guide } from './Player'
import { Shop, Inventory, Prize, Coins } from './Items'
import Social from './social/Social'
import Games from './games/Games'
import Scene from './Scene'

function usePreference(key, initial) {
  const [v, set] = useState(() => localStorage.getItem(key) ?? initial)
  return [
    v,
    (x) => {
      localStorage.setItem(key, x)
      set(x)
    },
  ]
}
export default function App() {
  const [lang, language] = usePreference('lang', 'ru'),
    [lighting, change] = usePreference('theme', 'night')
  const t = (ru, en) => (lang === 'ru' ? ru : en)
  const day = lighting === 'day'
  const [toast, say] = useState(''),
    timer = useRef()
  function notify(s) {
    clearTimeout(timer.current)
    say(s)
    timer.current = setTimeout(() => say(''), 2900)
  }
  const { data, socket, status, act } = useSession(t, notify)
  const catalog = useMemo(() => catalogForLang(data?.catalog || [], lang), [data?.catalog, lang])
  const stream = location.search.includes('stream=1')
  const [pinned, pin] = useState(stream && window.innerWidth > 1040)
  const [modal, show] = useState({}),
    [shared, group] = useState(stream),
    [guest, view] = useState(null)
  const [selected, select] = useState(null),
    [now, tick] = useState(Date.now)
  const [waiting, wait] = useState(false)
  const [read, seen] = useState()
  const kind = modal.kind,
    extra = modal.extra
  const { me, world, chat } = data || {}
  function open(kind, extra) {
    select(null)
    if (kind === 'chat' && window.innerWidth > 1040) {
      pin(true)
      show({})
      return
    }
    show({ kind, extra })
  }
  useEffect(() => {
    const resize = () => {
      if (innerWidth <= 1040) pin(false)
    }
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  function choose(i) {
    show({})
    view(null)
    group(false)
    select(i)
  }
  function showTree(publicTree) {
    select(null)
    show({})
    view(null)
    group(publicTree)
  }
  useEffect(() => {
    document.documentElement.lang = lang
    document.title = t('Ёлки чата', 'Chat Trees') + ' · WELOVEGAMES'
  }, [lang])
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 1000)
    const key = (e) => {
      if (e.key === 'Escape') select(null)
    }
    window.addEventListener('keydown', key)
    return () => {
      clearInterval(id)
      clearTimeout(timer.current)
      window.removeEventListener('keydown', key)
    }
  }, [])
  useEffect(() => {
    if (!me) return
    const invite = new URLSearchParams(location.search).get('tree')
    if (invite && /^[a-f0-9-]{36}$/.test(invite)) visit(invite)
    if (!stream && !invite && me.registered && !localStorage.getItem('guide-' + me.id)) open('guide')
    if (location.search.includes('twitch=')) {
      notify(
        location.search.includes('cancelled')
          ? t('Вход отменён', 'Sign-in cancelled')
          : t('Не удалось войти через Twitch', 'Twitch sign-in failed'),
      )
      history.replaceState(null, '', location.pathname)
    }
  }, [me?.id])
  useEffect(() => {
    if (kind === 'chat' || pinned) seen(chat?.at(-1)?.id)
  }, [kind, chat, pinned])
  useEffect(() => {
    if (!guest) return
    let stale = false
    const handle = setInterval(async () => {
      if (document.hidden) return
      try {
        const r = await fetch('/api/tree/' + guest.id)
        const tree = await r.json()
        if (!stale && r.ok) view(tree)
      } catch {}
    }, 3000)
    return () => {
      stale = true
      clearInterval(handle)
    }
  }, [guest?.id])
  if (!data)
    return (
      <main className="game loading">
        <img alt="" src={art('fir-icon')} />
        {status === 'failed' ? (
          <button className="btn" onClick={() => location.reload()}>
            {t('Повторить подключение', 'Reconnect')}
          </button>
        ) : (
          t('Зажигаем гирлянды…', 'Turning on the lights…')
        )}
      </main>
    )
  const lookup = (i) => catalog.find((e) => e.key === i?.key) || catalog[0]
  async function visit(id) {
    if (id === me.id) return showTree(false)
    try {
      const r = await fetch('/api/tree/' + id)
      if (!r.ok) throw Error()
      view(await r.json())
      group(false)
      open(null)
    } catch {
      notify(t('Ёлка недоступна', 'Tree unavailable'))
    }
  }
  async function feed() {
    if (!me.food) return open('shop')
    if (waiting) return
    wait(true)
    try {
      await act({ type: 'feed' })
      notify(t('Обе ёлки выросли на 10 см!', 'Both trees grew 10 cm!'))
    } catch {
    } finally {
      wait(false)
    }
  }
  const giftIn = me.giftAt - now - (data.clockOffset || 0)
  const ready = giftIn <= 0
  async function gift() {
    if (!ready) return notify(t('Следующий подарок через ', 'Next gift in ') + clock(giftIn))
    wait(true)
    try {
      open('prize', await act({ type: 'hourly' }))
    } catch {
    } finally {
      wait(false)
    }
  }
  const pending = me.offers.filter((o) => o.to === me.id).length
  const unread = chat.length > 0 && chat.at(-1)?.id !== read
  async function shareLink() {
    const link = location.origin + '/?' + (shared ? 'stream=1' : 'tree=' + (guest?.id || me.id))
    try {
      await navigator.clipboard.writeText(link)
      notify(t('Ссылка скопирована', 'Link copied'))
    } catch {
      window.prompt(t('Скопируйте ссылку', 'Copy this link'), link)
    }
  }
  const ctx = {
    ...data,
    shareLink,
    t,
    lang,
    language,
    day,
    theme: (v) => change(v ? 'day' : 'night'),
    act,
    open,
    notify,
    choose,
    selected,
    guest,
    shared,
    catalog,
    lookup,
    reveal: (item) => open('prize', item),
  }
  const panels = {
    menu: [t('Меню', 'Menu'), <Menu ctx={ctx} />],
    about: [t('Об игре', 'About'), <About ctx={ctx} />],
    shop: [t('Магазин', 'Shop'), <Shop ctx={ctx} />],
    profile: [t('Профиль', 'Profile'), <Profile ctx={ctx} />],
    guide: [t('Как играть', 'How to play'), <Guide ctx={ctx} />],
    chat: [t('Чат', 'Chat'), <Chat ctx={ctx} />],
    games: [
      t('Мини-игры', 'Mini-games'),
      <Games socket={socket} me={me} lang={lang} catalog={catalog} close={() => open(null)} />,
    ],
    social: [
      t('Соседи', 'Neighbors'),
      <Social {...ctx} initial={extra || 'height'} visit={visit} close={() => open(null)} />,
    ],
    bag: [t('Рюкзак', 'Bag'), <Inventory ctx={ctx} initial={extra} />],
    prize: [t('Новая игрушка!', 'New ornament!'), <Prize ctx={ctx} item={extra} />],
  }
  const valid = selected && me.items.some((i) => i.id === selected.id)
  return (
    <main className={'game ' + (day ? 'day' : 'night') + (pinned ? ' with-chat' : '')}>
      <Scene ctx={{ ...ctx, selected: valid ? selected : null }} />
      <header className="top">
        <div className="identity row">
          <button className="glass square" aria-label={t('Меню', 'Menu')} onClick={() => open('menu')}>
            <Bars size={27} strokeWidth={3} />
          </button>
          <a className="brand" href="https://www.twitch.tv/welovegames" target="_blank" rel="noreferrer">
            WE<span>LOVE</span>GAMES
          </a>
        </div>
        <nav className="tree-tabs glass">
          <button aria-pressed={!shared && !guest} onClick={() => showTree(false)}>
            <TreePine size={19} />
            {t('Моя ёлка', 'My tree')}
          </button>
          <button aria-pressed={shared} onClick={() => showTree(true)}>
            <Trees size={20} />
            {t('Общая', 'Shared')}
          </button>
        </nav>
        <div className="userbar row">
          <button
            className="glass purse"
            onClick={() => open('games')}
            title={t('Заработать монеты', 'Earn coins')}
          >
            <Coins value={me.coins} />
            <Plus size={19} />
          </button>
          <button className="btn market" onClick={() => open('shop')} aria-label={t('Магазин', 'Shop')}>
            <img alt="" src={art('shop')} />
            <span>{t('Магазин', 'Shop')}</span>
          </button>
          <button
            className="glass avatar"
            aria-label={t('Профиль', 'Profile')}
            onClick={() => open('profile')}
            title={me.name}
          >
            <img src={me.avatar || art('avatar')} alt="" />
            {!me.registered && <span className="signin">{t('Войти', 'Sign in')}</span>}
          </button>
        </div>
      </header>
      <nav className="rail">
        {[
          [t('Мини-игры', 'Mini-games'), 'games', 'games'],
          [t('Лидеры', 'Rankings'), 'cup', 'social'],
          [t('Рюкзак', 'Bag'), 'bag', 'bag'],
        ].map(([label, pic, k]) => (
          <button
            key={k}
            className={'shortcut ' + k}
            onClick={() => open(k, k === 'social' && pending ? 'offers' : undefined)}
          >
            <img alt="" src={art(pic)} />
            <span>{label}</span>
            {k === 'social' && pending > 0 && <b className="badge">{pending}</b>}
          </button>
        ))}
      </nav>
      <button
        className={'shortcut hourly ' + (ready ? 'ready' : '')}
        onClick={gift}
        disabled={waiting}
        aria-label={t('Часовой подарок', 'Hourly gift')}
      >
        <img alt="" src={art('gift')} />
        <span>{ready ? t('Забрать', 'Claim') : clock(giftIn)}</span>
        {ready && <b className="badge">!</b>}
      </button>
      <div className="date glass">
        <Clock3 size={16} />
        {new Date(now).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', hour12: false })}
        <i />
        {new Date(now).toLocaleDateString(lang, { day: 'numeric', month: 'short' })}
      </div>
      {pinned ? (
        <aside className="dialog chat-dock" aria-label={t('Чат', 'Chat')}>
          <header className="spread">
            <h2>{t('Чат', 'Chat')}</h2>
            <button
              className="close"
              onClick={() => pin(false)}
              aria-label={t('Закрыть чат', 'Close chat')}
            >
              <X />
            </button>
          </header>
          <Chat ctx={ctx} />
        </aside>
      ) : (
        <button className="chat-button glass" aria-label={t('Чат', 'Chat')} onClick={() => open('chat')}>
          <img src={art('chat')} alt="" />
          <span>{t('Чат', 'Chat')}</span>
          <i />
          {world.online}
          {unread && <b className="badge" />}
        </button>
      )}
      {!valid && (
        <div className="actions">
          {guest ? (
            <>
              <button className="gamebtn emerald" onClick={() => showTree(false)}>
                <ArrowLeft />
                {t('К себе', 'Home')}
              </button>
              <button className="gamebtn azure" onClick={() => open('social', guest.id)}>
                <Heart />
                {t('К игроку', 'Player')}
              </button>
            </>
          ) : (
            <>
              <button className="gamebtn emerald" onClick={feed} disabled={waiting}>
                <img alt="" src={art('food')} />
                {me.food ? t('Подкормить', 'Feed') : t('За подкормкой', 'Buy food')}
                <strong>{me.food}</strong>
              </button>
              <button className="gamebtn azure" onClick={() => open('bag')}>
                <img alt="" src={art('toys')} />
                {t('Нарядить', 'Decorate')}
              </button>
            </>
          )}
        </div>
      )}
      {status !== 'online' && (
        <button className="offline glass" onClick={() => location.reload()}>
          <WifiOff size={17} />
          {status === 'expired'
            ? t('Обновить страницу', 'Reload page')
            : t('Подключение…', 'Connecting…')}
        </button>
      )}
      {kind && (
        <Modal key={kind} kind={kind} t={t} close={() => open(null)} title={panels[kind][0]}>
          {panels[kind][1]}
        </Modal>
      )}
      {toast && (
        <div className="toast glass" role="status">
          {toast}
        </div>
      )}
    </main>
  )
}
