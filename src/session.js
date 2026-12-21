import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'

const errors = {
  INVALID: ['Проверьте введённые данные', 'Check the details and try again'],
  RATE: ['Слишком быстро. Попробуйте через пару секунд.', 'Give it a few seconds.'],
  SESSION: ['Сеанс закончился. Обновите страницу.', 'Session expired. Reload the page.'],
  NAME_TAKEN: ['Ник уже занят', 'This name is taken'],
  AVATAR: ['Выберите другое фото в PNG, JPG или WebP', 'Try another PNG, JPG or WebP photo'],
  COINS: ['Не хватает монет. Загляните в мини-игры!', 'Short on coins? Try a mini-game!'],
  FOOD: ['Подкормка закончилась', 'Out of plant food'],
  SYRINGE: ['Купите шприц в магазине', 'Buy a syringe at the shop'],
  ITEM: ['Игрушка уже не в рюкзаке', 'That ornament is no longer in your bag'],
  SHARED: ['Эта игрушка уже была на общей ёлке', 'Already added to the shared tree'],
  VOTED: ['Вы уже голосовали за эту ёлку', 'You already voted for this tree'],
  COOLDOWN: ['Ещё рано. Проверьте таймер.', 'Check the timer and try again later.'],
  TARGET: ['Не удалось найти игрока', 'Player not found'],
  EMPTY: ['У игрока нет игрушек', 'This player has no ornaments'],
  OFFER: ['Проверьте активные предложения', 'Check pending offers'],
  LIMIT: ['Достигнут лимит. Освободите место.', 'Limit reached. Make some space.'],
  SERVER: [
    'Сервер не ответил. Проверьте соединение.',
    'No reply from the server. Check your connection.',
  ],
}
export function useSession(t, notify) {
  const [data, set] = useState(null),
    [status, connect] = useState('loading')
  const socket = useRef(null)
  const onNotice = useRef(null)
  onNotice.current = (kind) => {
    const messages = {
      give: ['Вам подарили игрушку! Загляните в рюкзак.', 'You got a gift! Check your bag.'],
      steal: ['Сосед стащил одну игрушку.', 'A neighbor stole an ornament.'],
      offer: ['Вам предложили гены. Загляните в обмены.', 'A gene offer is waiting for you.'],
      vote: ['За вашу ёлку проголосовали!', 'Your tree got a vote!'],
      sold: ['Сосед принял ваши гены!', 'A neighbor accepted your genes!'],
    }
    if (messages[kind]) notify(t(...messages[kind]))
  }
  useEffect(() => {
    let active = true
    const patch = (changes) => set((old) => ({ ...old, ...changes }))
    async function start() {
      try {
        const res = await fetch('/api/session?compact=1', { method: 'POST' })
        if (!res.ok) throw Error()
        const initial = await res.json()
        if (!active) return
        set({ ...initial, clockOffset: initial.serverTime ? initial.serverTime - Date.now() : 0 })
        const s = (socket.current = io({ transports: ['websocket', 'polling'], tryAllTransports: true }))
        s.on('connect', () => connect('online'))
        s.on('connect_error', (e) => connect(e.message === 'SESSION' ? 'expired' : 'offline'))
        s.on('disconnect', (reason) =>
          connect(reason === 'io server disconnect' ? 'expired' : 'offline'),
        )
        s.on('state', (changes) =>
          patch(
            changes.serverTime ? { ...changes, clockOffset: changes.serverTime - Date.now() } : changes,
          ),
        )
        s.on('notice', (kind) => onNotice.current(kind))
        s.on('world', (world) => patch({ world }))
        s.on('players', (players) => patch({ players }))
        s.on('updates', (updates) =>
          set((old) => {
            const all = new Map(old.players.map((p) => [p.id, p]))
            updates.forEach((p) => all.set(p.id, p))
            return { ...old, players: [...all.values()] }
          }),
        )
        s.on('chat', (message) => set((old) => ({ ...old, chat: [...old.chat.slice(-49), message] })))
      } catch {
        if (active) connect('failed')
      }
    }
    start()
    return () => {
      active = false
      socket.current?.disconnect()
    }
  }, [])
  async function act(payload) {
    try {
      if (!socket.current?.connected) throw Error('SERVER')
      const res = await socket.current
        .timeout(9000)
        .emitWithAck('act', { ...payload, requestId: crypto.randomUUID?.() })
      if (!res.ok) throw Error(res.error)
      if (res.me) set((prev) => ({ ...prev, me: res.me }))
      return res.result
    } catch (e) {
      notify(t(...(errors[e.message] || errors.SERVER)))
      throw e
    }
  }
  return { data, status, socket: socket.current, act }
}
export const art = (name) => '/art/' + name + '.webp'
export const fallback = (e) => {
  if (e.target.src.includes('/animated/')) e.target.src = e.target.src.replace('/animated/', '/static/')
  else if (!e.target.src.endsWith('/toy1.webp')) e.target.src = art('toy1')
}
export function catalogForLang(catalog, lang) {
  const en = [
    'Red bauble',
    'Blue bauble',
    'Bell',
    'Gingerbread',
    'Kitten',
    'Candy cane',
    'Penguin',
    'Crescent',
  ]
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  return catalog.map((item) => ({
    ...item,
    image: (reduced && item.staticImage) || item.image,
    name:
      ((lang === 'en' && en[Number(item.key.slice(3)) - 1]) || item.name) + (item.animated ? ' ✦' : ''),
  }))
}
export const meter = (cm, t) =>
  cm >= 1000 ? (cm / 100).toLocaleString(t('ru', 'en')) + t(' м', ' m') : cm + t(' см', ' cm')
export function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return [Math.floor(s / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
