import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, WifiOff } from 'lucide-react'
import { art, useSession, catalogForLang } from './session'
import { Menu, Modal, About } from './Panels'
import { Profile, Chat, Guide } from './Player'
import { Shop, Inventory, Prize, Coins } from './Items'
import Social from './social/Social'
import GamePanel from './games/Games'
import Scene from './Scene'
import { Portrait } from './profile/Identity'
import Studio from './profile/Studio'
import { Hourly, LocalTime } from './Clock'
import './winter.css'
import { useVirtualPad } from './games/PadSwitch'
import { watchViewport } from './viewport'
const Games = React.memo(GamePanel)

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
  useEffect(watchViewport, [])
  const { pad, togglePad } = useVirtualPad()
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
  const byKey = useMemo(() => new Map(catalog.map((entry) => [entry.key, entry])), [catalog])
  const [socialTitle, setSocialTitle] = useState('')
  const stream = new URLSearchParams(location.search).get('stream') === '1'
  const [pinned, pin] = useState(stream && window.innerWidth > 1040)
  // Dock and popup share one in-memory draft, even while a send is pending.
  const [draft, input] = useState('')
  const [chatBusy, setChatBusy] = useState(false)
  const [twitch, tab] = useState(stream)
  useEffect(() => {
    input('')
  }, [data?.me?.id])
  const [modal, show] = useState({}),
    [shared, group] = useState(stream),
    [guest, view] = useState(null)
  const [selected, select] = useState(null)
  const [waiting, wait] = useState(false)
  const [read, seen] = useState()
  const kind = modal.kind,
    extra = modal.extra
  const { me, world, chat } = data || {}
  function open(kind, extra) {
    if (kind && kind !== 'prize') say('')
    select(null)
    if (kind === 'social') setSocialTitle('')
    if (kind === 'chat' && window.innerWidth > 1040) {
      pin(true)
      show({})
      return
    }
    show({ kind, extra })
  }
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1041px)')
    function resize() {
      if (wide.matches && kind === 'chat') {
        show({})
        pin(true)
      } else if (!wide.matches && pinned) {
        pin(false)
        if (!kind && !selected) show({ kind: 'chat' })
      }
    }
    wide.addEventListener('change', resize)
    return () => wide.removeEventListener('change', resize)
  }, [pinned, kind, selected])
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
    const key = (e) => {
      if (e.key === 'Escape') select(null)
    }
    window.addEventListener('keydown', key)
    return () => {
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
  const lookup = (i) => byKey.get(i?.key) || catalog[0]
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
  async function gift() {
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
    chatState: { draft, input, twitch, tab, pending: chatBusy, wait: setChatBusy },
    pad,
    togglePad,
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
    shop: [t('Магазин', 'Shop'), <Shop ctx={ctx} initial={extra} />],
    profile: [t('Профиль', 'Profile'), <Profile ctx={ctx} draft={extra} />],
    studio: [t('Примерочная', 'Dressing room'), <Studio ctx={ctx} initial={extra} />],
    guide: [t('Как играть', 'How to play'), <Guide ctx={ctx} />],
    chat: [t('Чат', 'Chat'), <Chat ctx={ctx} />],
    games: [
      t('Мини-игры', 'Mini-games'),
      <Games socket={socket} lang={lang} catalog={catalog} pad={pad} togglePad={togglePad} />,
    ],
    social: [
      socialTitle ||
        (extra === 'offers' ? t('Обмен генами', 'Gene exchange') : t('Соседи', 'Neighbors')),
      <Social
        key={extra}
        {...ctx}
        shop={() => open('shop')}
        earn={() => open('games')}
        onTitle={setSocialTitle}
        initial={extra || 'height'}
        visit={visit}
        close={() => open(null)}
      />,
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
            <img alt="" src={art('menu')} />
          </button>
          <a className="brand" href="https://www.twitch.tv/welovegames" target="_blank" rel="noreferrer">
            <img alt="WELOVEGAMES" src="/welovegames.png" />
          </a>
        </div>
        <nav className="tree-tabs glass">
          <button aria-pressed={!shared && !guest} onClick={() => showTree(false)}>
            <img alt="" src={art('my-tree')} />
            {t('Моя ёлка', 'My tree')}
          </button>
          <button aria-pressed={shared} onClick={() => showTree(true)}>
            <img alt="" src={art('forest')} />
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
            <Portrait player={me} />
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
      <Hourly
        due={me.giftAt - (data.clockOffset || 0)}
        gift={gift}
        waiting={waiting}
        notify={notify}
        t={t}
      />
      <LocalTime lang={lang} day={day} />
      {pinned ? (
        <aside className="dialog chat-dock" aria-label={t('Чат', 'Chat')}>
          <header className="spread">
            <h2>{t('Чат', 'Chat')}</h2>
            <button
              className="close"
              onClick={() => pin(false)}
              aria-label={t('Закрыть чат', 'Close chat')}
            >
              <img alt="" src={art('close')} />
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
                <img alt="" src={art('home')} />
                {t('К себе', 'Home')}
              </button>
              <button className="gamebtn azure" onClick={() => open('social', guest.id)}>
                <img alt="" src={art('profile')} />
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
                <img alt="" src={art('heart-toy')} />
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
        <Modal
          key={kind}
          kind={kind}
          t={t}
          close={() => {
            if (kind === 'games' && extra?.studio) open('studio', extra.studio)
            else if (kind === 'studio' && extra?.account) open('profile', extra.account)
            else open(null)
          }}
          title={panels[kind][0]}
        >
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
