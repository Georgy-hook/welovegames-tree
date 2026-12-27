import { startTransition, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { liveParser } from './burstDecoder.js'
import { listenState, bagRowsVersion } from '../shared/bag-delta.mjs'
import { expandWorld, burstVersion } from '../shared/bursts.mjs'
import { rememberWorld } from './tree/turnIndex.js'
import { turnRowsVersion } from '../shared/turn-rows.mjs'
import { REVEAL_LEAD_MS } from '../shared/world-lab.mjs'
import {
  applyWorldDelta,
  applyWorldStats,
  rosterVersion,
  growthRowsVersion,
  listenPlayers,
  worldRowsVersion,
} from '../shared/live-tree.mjs'

// Verify the actual HTTP copies while Socket.IO opens the transport. If the
// digest is late, unavailable or stale, the handshake requests a full world.
export function sessionAuth(playerId, cursor, world, arcadeTab) {
  let first = true
  let verified
  async function check({ from, height, contribution, tag }) {
    if (
      !globalThis.crypto?.subtle ||
      from !== world.items.length ||
      height !== world.height ||
      contribution !== world.contribution
    )
      return
    const bytes = new TextEncoder().encode(JSON.stringify(world.items))
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    if (!first) return
    const local = btoa(String.fromCharCode(...new Uint8Array(digest)))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '')
    if (local === tag) verified = { from, height, contribution, tag }
  }
  if (cursor) check(cursor).catch(() => {})
  return (send) => {
    const worldCursor = first ? verified : undefined
    first = false
    send({
      liveTree: true,
      worldStats: true,
      playerId,
      arcadeTab,
      worldCursor,
      roster: rosterVersion,
      growthRows: growthRowsVersion,
      worldRows: worldRowsVersion,
      turnRows: turnRowsVersion,
      bagRows: bagRowsVersion,
      bursts: burstVersion,
    })
  }
}

// A large snapshot can take longer than 30 s. Abort the fetch only when
// no bytes arrive for that long. Older browsers expose only response.json().
export async function readSessionBody(response, controller) {
  const abort = () => controller.abort()
  let idle = setTimeout(abort, 30000)
  let reader
  try {
    if (!response.body?.getReader || typeof TextDecoder === 'undefined') return await response.json()
    reader = response.body.getReader()
    const decoder = new TextDecoder()
    let text = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return JSON.parse(text + decoder.decode())
      if (!value.byteLength) continue
      clearTimeout(idle)
      idle = setTimeout(abort, 30000)
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    clearTimeout(idle)
    reader?.releaseLock()
  }
}

// Both stamps originate on the server. The larger offset lost less time
// in transit. A busy room can put a whole roster in front of the first
// socket stamp. Discard the HTTP sample after a sleep or local clock change.
export function clockSample(serverTime, received, tick, earlier) {
  const offset = serverTime - received
  const age = earlier && tick - earlier.tick
  if (earlier && age >= 0 && age < 60000 && Math.abs(received - earlier.received - age) < 250)
    return { offset: Math.max(offset, earlier.offset), received, tick }
  return { offset, received, tick }
}

// One probe per ballot. When the initial load stalls the round trip, take
// one more sample after startup and keep the faster one. Never poll a room.
export function labClockProbe(
  socket,
  apply,
  wall = Date.now,
  tick = () => performance.now(),
  later = setTimeout,
) {
  let active, retry
  const valid = (sample) => active === sample && socket.id === sample.id && socket.connected
  function measure(sample, again) {
    if (!valid(sample)) return
    const sent = wall()
    const begin = tick()
    socket.timeout(REVEAL_LEAD_MS).emit('lab:clock', (error, serverTime) => {
      if (!valid(sample)) return
      const received = wall()
      const elapsed = tick() - begin
      if (!again && (error || elapsed > 80)) retry = later(() => measure(sample, true), 800)
      if (error || !Number.isSafeInteger(serverTime) || elapsed < 0 || elapsed > REVEAL_LEAD_MS) return
      if (Math.abs(received - sent - elapsed) > 250 || elapsed >= sample.best) return
      sample.best = elapsed
      apply(serverTime + elapsed / 2 - received)
    })
  }
  return (lab) => {
    const voting = lab?.phase === 'vote' && socket.connected
    if (voting && active?.round === lab.round && active.id === socket.id) return
    clearTimeout(retry)
    active = voting ? { round: lab.round, id: socket.id, best: Infinity } : null
    if (active) measure(active, false)
  }
}

// A verdict cannot have arrived *before* it was issued. Correct a server
// clock jump atomically with the verdict. Never rewind for a delayed packet.
export function labRevealOffset(lab, offset, received) {
  if (lab?.phase !== 'done' || lab.outcome !== 'won' || !Number.isSafeInteger(lab.revealAt))
    return offset
  const earliest = lab.revealAt - REVEAL_LEAD_MS - received
  return Math.max(offset, earliest)
}

function sameItems(current, previous) {
  return (
    current === previous ||
    (current &&
      previous &&
      current.length === previous.length &&
      current.every((item, i) => {
        if (item === previous[i]) return true
        const keys = Object.keys(item)
        return (
          keys.length === Object.keys(previous[i]).length &&
          keys.every((k) => item[k] === previous[i][k])
        )
      }))
  )
}

export function worldFrames(render) {
  // Don't rebuild the same branches for every packet of a simultaneous
  // group gift. Preserve the leading edge and the latest complete state.
  // This is a fixed interval, never a debounce. Votes and our own actions
  // bypass it, as do ordinary updates arriving at the normal 160 ms rate.
  let last = -Infinity,
    pending,
    timeout
  function commit() {
    timeout = undefined
    last = performance.now()
    const world = pending
    pending = undefined
    render(world)
  }
  return {
    update(world) {
      pending = world
      if (timeout != null) return
      const wait = last + 150 - performance.now()
      if (wait <= 0) commit()
      else timeout = setTimeout(commit, wait)
    },
    clear() {
      clearTimeout(timeout)
      timeout = pending = undefined
      last = -Infinity
    },
  }
}

// Track ordered packets independently of React's queued renders. A snapshot
// is authoritative on every connection and after a gap in the stream.
export function listenWorld(socket, initial, render) {
  let current = initial,
    syncing = false
  rememberWorld(socket, initial.items)
  function show(world, snapshot = false) {
    if (world === current && !snapshot) return
    rememberWorld(socket, world.items)
    current = world
    render(world, snapshot)
  }
  socket.on('world', (world) => {
    if (syncing) rememberWorld(socket, current.items)
    syncing = false
    show(sameItems(world.items, current.items) ? { ...world, items: current.items } : world, true)
  })
  socket.on('worldDelta', (packet) => {
    if (syncing) return
    const delta = expandWorld(packet)
    const world = Array.isArray(delta?.items) && applyWorldDelta(current, delta)
    if (world) return show(world)
    syncing = true
    // Do not map the next indexed turn onto a prefix we just rejected.
    rememberWorld(socket, null)
    socket.emit('syncWorld')
  })
  // Servers predating worldDelta can still answer this client.
  socket.on('worldStats', (stats) => {
    if (syncing) return
    const next = applyWorldStats(current, { ...current, ...stats })
    if (next) show(next)
  })
}

const errors = {
  INVALID: ['Проверьте введённые данные', 'Check the details and try again'],
  RATE: ['Слишком быстро. Попробуйте через пару секунд.', 'Give it a few seconds.'],
  SESSION: ['Сеанс закончился. Обновите страницу.', 'Session expired. Reload the page.'],
  NAME_TAKEN: ['Ник уже занят', 'This name is taken'],
  AVATAR: ['Выберите другое фото в PNG, JPG или WebP', 'Try another PNG, JPG or WebP photo'],
  AVATAR_LIMIT: [
    'Лимит фото исчерпан. Изменения не сохранены.',
    'Photo limit reached. Changes were not saved.',
  ],
  COINS: ['Не хватает монет. Загляните в мини-игры!', 'Short on coins? Try a mini-game!'],
  FOOD: ['Подкормка закончилась', 'Out of plant food'],
  SYRINGE: ['Купите шприц в магазине', 'Buy a syringe at the shop'],
  ITEM: ['Игрушка уже не в рюкзаке', 'That ornament is no longer in your bag'],
  TINSEL_MISSING: ['Такой мишуры больше нет в магазине', 'This tinsel is no longer available'],
  TINSEL_OWNED: ['Эта мишура у вас уже есть', 'You already own this tinsel'],
  TINSEL_LOCKED: ['Сначала купите эту мишуру в магазине', 'Buy this tinsel in the shop first'],
  TINSEL_PRICE: [
    'Цена изменилась. Обновите страницу перед покупкой.',
    'The price changed. Refresh the page before buying.',
  ],
  SHARED: ['Эта игрушка уже была на общей ёлке', 'Already added to the shared tree'],
  WORLD_FULL: [
    'На общей ёлке достигнут лимит игрушек. Копия не отправлена.',
    'The shared tree is full. Your copy wasn’t sent.',
  ],
  VOTED: ['Вы уже голосовали за эту ёлку', 'You already voted for this tree'],
  COOLDOWN: ['Ещё рано. Проверьте таймер.', 'Check the timer and try again later.'],
  TARGET: ['Не удалось найти игрока', 'Player not found'],
  EMPTY: ['Нет игрушек, которые можно украсть', 'No ornaments available to steal'],
  PAINT: [
    'Не получилось прочитать рисунок. Попробуйте ещё один штрих.',
    'Couldn’t read this drawing. Try adding another stroke.',
  ],
  PAINT_PRICE: [
    'Цена изменилась. Обновите страницу перед покупкой.',
    'The price changed. Refresh before buying.',
  ],
  LAB_TWITCH: ['Для участия войдите через Twitch.', 'Sign in with Twitch to participate.'],
  LAB_ENTRY: [
    'Войдите по нику или через Twitch и подкормите ёлку.',
    'Sign in with a nickname or Twitch and feed your tree.',
  ],
  LAB_ROUND: [
    'Раунд сменился. Проверьте условия нового сбора.',
    'The round changed. Check the new collection.',
  ],
  LAB_REST: [
    'Раунд завершён. Скоро начнётся новый сбор.',
    'This round is over. A new collection opens soon.',
  ],
  LAB_PHASE: ['Голосование откроется после сбора доз.', 'Voting opens once all doses are in.'],
  LAB_FULL: ['Все дозы уже собраны. Ваша осталась у вас.', 'All doses are in. You kept yours.'],
  LAB_DONATED: ['Вы уже внесли дозу в этом раунде.', 'You already contributed this round.'],
  LAB_VOTED: ['Ваш голос уже учтён.', 'Your vote is already counted.'],
  LAB_OPTION: ['Выберите вариант из текущего раунда.', 'Pick one of this round’s choices.'],
  LAB_DOSE: [
    'Нет мутагена. Его можно найти при подкормке.',
    'Out of mutagen. Feed your tree for a chance to find some.',
  ],
  GRAFT_FULL: ['У этой ёлки уже три прививки', 'This tree already has three grafts'],
  GRAFT_SAME: ['У ёлки уже есть эти признаки', 'This tree already has those traits'],
  GRAFT_CHANGED: [
    'Ёлка изменилась. Проверьте результат ещё раз',
    'The tree changed. Please check the preview again.',
  ],
  FRIEND_FULL: ['В списке уже 100 друзей', 'Your list already has 100 friends'],
  GENE_DUPLICATE: [
    'Шприц от этого игрока уже есть или зарезервирован',
    'A syringe from this player is already held or reserved',
  ],
  GENE_FULL: ['В рюкзаке нет места для новых генов', 'No room for more gene syringes'],
  GENE_RATE: [
    'Этому игроку пока нельзя отправить ещё один шприц. Попробуйте через час.',
    'Try sending this player a syringe again in an hour.',
  ],
  GENE_MISSING: ['Шприца уже нет в рюкзаке', 'This syringe is no longer in your bag'],
  AUCTION_DISABLED: ['Аукцион закрыт', 'The auction is closed'],
  AUCTION_OWN: ['Проверьте свой активный лот', 'Check your active listing'],
  AUCTION_FULL: ['Все 10 мест заняты', 'All 10 slots are taken'],
  AUCTION_STALE: ['Торги изменились. Обновите список.', 'The auction has changed. Refresh the list.'],
  AUCTION_BID: ['На лот уже сделали ставку', 'This lot already has a bid'],
  AUCTION_PRICE: ['Проверьте сумму', 'Check the amount'],
  AUCTION_LEADER: ['Ваша ставка уже лидирует', 'You already hold the top bid'],
  LIMIT: ['Достигнут лимит. Освободите место.', 'Limit reached. Make some space.'],
  OFFLINE: [
    'Связь прервалась. Дождитесь подключения.',
    'You’re offline. Wait for the game to reconnect.',
  ],
  SERVER: [
    'Сервер не ответил. Проверьте соединение.',
    'No reply from the server. Check your connection.',
  ],
}
// randomUUID is unavailable on a phone visiting a plain HTTP LAN preview.
export function actionId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

// On wake, Socket.IO may detect an expired ping during emit, before its
// disconnect callback runs. It queues that action even though connected was
// true. Remove it before Socket.IO rejects outstanding, non-buffered ACKs.
export function discardBufferedActions(socket) {
  if (socket.sendBuffer.length)
    socket.sendBuffer = socket.sendBuffer.filter((packet) => {
      // A round belongs to one connection. In particular a queued start
      // would create a hidden game after we have discarded its local run.
      const name = packet.data?.[0]
      return (
        name !== 'act' &&
        name !== 'syncBag' &&
        name !== 'turn:watch' &&
        name !== 'turn:set' &&
        !(typeof name === 'string' && name.startsWith('game:'))
      )
    })
}

export function useSession(t, notify) {
  const [data, set] = useState(null),
    [status, connect] = useState('loading')
  const [retryAt, setRetryAt] = useState(0)
  const retry = useRef(null)
  const socket = useRef(null)
  const readySocketId = useRef(null)
  const pendingWorldActions = useRef(0)
  const onNotice = useRef(null)
  onNotice.current = (kind, amount) => {
    const messages = {
      give: ['Вам подарили игрушку! Загляните в рюкзак.', 'You got a gift! Check your bag.'],
      steal: ['Сосед стащил одну игрушку.', 'A neighbor stole an ornament.'],
      gene: ['В рюкзаке новый шприц с генами!', 'A new gene syringe is in your bag!'],
      vote: ['За вашу ёлку проголосовали!', 'Your tree got a vote!'],
      labRefund: [
        'Общая ёлка осталась прежней. Мутаген вернулся в рюкзак.',
        'The shared tree stayed the same. Your dose is back in your bag.',
      ],
      auctionOutbid: [
        `Ставку перебили. Вам вернули ${amount} мон.`,
        `Outbid. ${amount} coins returned.`,
      ],
      auctionSold: [`Гены проданы за ${amount} мон.`, `Genes sold for ${amount} coins.`],
      auctionWon: ['Вы выиграли торги! Шприц в рюкзаке.', 'You won! Your syringe is in your bag.'],
      auctionReturned: [
        'Ставок не было. Шприц снова в рюкзаке.',
        'No bids. Your empty syringe is back in your bag.',
      ],
    }
    if (messages[kind]) notify(t(...messages[kind]))
  }
  useEffect(() => {
    let active = true
    const startRequest = window.wlgSession
    delete window.wlgSession
    let controller, retryTimer, clearWorld
    let attempts = 0
    let blockedUntil = 0
    let baseline = Date.now() - performance.now()
    let clockFloor = -Infinity
    const correctClock = () => {
      const wall = Date.now() - performance.now()
      const delta = wall - baseline
      if (Math.abs(delta) < 1000) return
      baseline = wall
      clockFloor -= delta
      set((old) => (old ? { ...old, clockOffset: old.clockOffset - delta } : old))
    }
    const skewCheck = setInterval(correctClock, 5000)
    window.addEventListener('focus', correctClock)
    const patch = (changes) =>
      set((old) => {
        const next = { ...old, ...changes }
        // A vote can repeat hundreds of identical toys.
        if (changes.me && sameItems(changes.me.items, old?.me?.items))
          next.me = { ...changes.me, items: old.me.items }
        return next
      })
    function resume() {
      start()
    }
    function recover() {
      if (!active) return
      if (navigator.onLine === false) {
        connect('waiting')
        window.addEventListener('online', resume, { once: true })
      } else if (attempts < 2) {
        connect('retrying')
        const delay = attempts === 0 ? 1500 : 4000
        attempts++
        retryTimer = setTimeout(resume, delay + Math.random() * 1000)
      } else connect('failed')
    }
    async function start(preload) {
      if (!active || controller || socket.current || Date.now() < blockedUntil) return
      clearTimeout(retryTimer)
      window.removeEventListener('online', resume)
      connect('loading')
      controller = preload?.controller ?? new AbortController()
      const deadline = preload?.timeout ?? setTimeout(() => controller.abort(), 12000)
      try {
        const early = await preload?.response
        if (preload && !early) throw Error()
        const res =
          early?.response ??
          (await fetch('/api/session?compact=1', { method: 'POST', signal: controller.signal }))
        if (!active) return
        if (res.status === 429) {
          const seconds = Number(res.headers.get('Retry-After'))
          blockedUntil = Number.isSafeInteger(seconds) && seconds > 0 ? Date.now() + seconds * 1000 : 0
          setRetryAt(blockedUntil)
          connect('rate')
          return
        }
        if (res.status === 408 || res.status >= 500) return recover()
        if (!res.ok) return connect('failed')
        clearTimeout(deadline)
        const received = early?.received ?? Date.now()
        const tick = early?.tick ?? performance.now()
        const { worldCursor, ...initial } = await readSessionBody(res, controller)
        if (!active) return
        baseline = Date.now() - performance.now()
        let header = initial.serverTime && clockSample(initial.serverTime, received, tick)
        set({ ...initial, clockOffset: header?.offset ?? 0 })
        const s = (socket.current = io({
          // Survives an automatic transport reconnect, never copied to a
          // second tab, URL, profile, or storage.
          // Keep the handshake callback intact so live deltas and the
          // one-use cursor survive the addition of the per-tab identifier.
          auth: sessionAuth(initial.me.id, worldCursor, initial.world, actionId()),
          parser: globalThis.Worker ? liveParser : undefined,
          transports: ['websocket', 'polling'],
          tryAllTransports: true,
        }))
        let lastLab = initial.world.lab
        const sampleClock = labClockProbe(s, (clockOffset) => {
          if (!active) return
          correctClock()
          // An HTTP or socket timestamp sets a lower bound. Keep that
          // bound independent of a possibly slow first round trip.
          patch({ clockOffset: Math.max(clockFloor, clockOffset) })
        })
        s.on('connect_error', (e) =>
          connect(
            e.message === 'SESSION'
              ? 'expired'
              : e.message === 'LIMIT'
                ? 'limit'
                : s.active
                  ? 'offline'
                  : 'failed',
          ),
        )
        s.on('disconnect', (reason) => {
          clearWorld?.()
          readySocketId.current = null
          sampleClock(null)
          discardBufferedActions(s)
          connect(reason === 'io server disconnect' ? 'expired' : 'offline')
        })
        listenState(s, (changes) => {
          if (changes.serverTime) {
            const stamp = clockSample(changes.serverTime, Date.now(), performance.now(), header)
            baseline = stamp.received - stamp.tick
            header = undefined
            clockFloor = stamp.offset
            patch({ ...changes, clockOffset: stamp.offset })
          } else patch(changes)
          // The initial state follows the world and roster on every connection.
          if (changes.serverTime && readySocketId.current !== s.id) {
            readySocketId.current = s.id
            sampleClock(lastLab)
            connect('online')
          }
        })
        s.on('notice', (kind, amount) => onNotice.current(kind, amount))
        let online = initial.world.online
        // Consume ordered packets immediately. Only their React work can
        // yield to input. Keep startup and the actor's own replies urgent.
        function patchGrowth(changes) {
          if (!pendingWorldActions.current && online >= 60 && s.id && readySocketId.current === s.id)
            startTransition(() => patch(changes))
          else patch(changes)
        }
        const spectator = worldFrames((world) => patchGrowth({ world }))
        clearWorld = spectator.clear
        listenWorld(s, initial.world, (world, snapshot) => {
          online = world.online
          const lab = world.lab
          const phaseChanged = lastLab?.phase !== lab?.phase || lastLab?.round !== lab?.round
          const voteChanged = phaseChanged || lastLab?.revision !== lab?.revision
          lastLab = lab
          const ready = s.id && readySocketId.current === s.id
          if (
            !snapshot &&
            !voteChanged &&
            ready &&
            online >= 60 &&
            !pendingWorldActions.current &&
            !document.hidden
          )
            return spectator.update(world)
          spectator.clear()
          if (!phaseChanged || !ready) return patchGrowth({ world })
          // Don't defer the first vote or verdict behind a stream of feeds.
          // The same render must see the corrected time and the new genome.
          sampleClock(lab)
          correctClock()
          const received = Date.now()
          set((old) => ({
            ...old,
            world,
            clockOffset: labRevealOffset(lab, old.clockOffset, received),
          }))
        })
        listenPlayers(s, (all, growthOnly) => {
          // Capture this revision before the next packet mutates the index.
          const changes = { players: [...all.values()] }
          if (growthOnly) patchGrowth(changes)
          else patch(changes)
        })
        s.on('chat', (message) => set((old) => ({ ...old, chat: [...old.chat.slice(-49), message] })))
      } catch {
        recover()
      } finally {
        clearTimeout(deadline)
        controller = null
      }
    }
    retry.current = () => {
      attempts = 0
      start()
    }
    start(startRequest)
    return () => {
      active = false
      retry.current = null
      clearTimeout(retryTimer)
      window.removeEventListener('online', resume)
      clearWorld?.()
      clearInterval(skewCheck)
      window.removeEventListener('focus', correctClock)
      controller?.abort()
      if (socket.current) discardBufferedActions(socket.current)
      socket.current?.removeAllListeners()
      socket.current?.disconnect()
      socket.current = null
    }
  }, [])
  async function act(payload) {
    const affectsWorld = ['feed', 'share', 'labDonate', 'labVote'].includes(payload.type)
    if (affectsWorld) pendingWorldActions.current++
    try {
      const connection = socket.current
      if (!connection?.connected || readySocketId.current !== connection.id) throw Error('OFFLINE')
      const message = {
        ...payload,
        requestId: (payload.type === 'paint' && payload.requestId) || actionId(),
      }
      const session = connection.id
      // Only retry a lost acknowledgement on the same connection. The server
      // recognises this exact request for at least 60 seconds, including after commit.
      const sent = performance.now()
      const imageUpload = payload.type === 'paint' || (payload.type === 'profile' && !!payload.avatar)
      let res
      try {
        res = await connection.timeout(imageUpload ? 15000 : 5200).emitWithAck('act', message)
      } catch (error) {
        if (
          !connection.connected ||
          connection.id !== session ||
          performance.now() - sent > (imageUpload ? 25000 : 15000)
        )
          throw error
        res = await connection.timeout(4200).emitWithAck('act', message)
      }
      if (!res.ok) throw Error(res.error)
      // "state" precedes the acknowledgement. Reapplying an old profile snapshot
      // here could discard a more recent change received from another tab.
      return res.result
    } catch (e) {
      if (e.message === 'SESSION') connect('expired')
      // The branch picker handles these in place, keeping the toy selected.
      if (payload.type !== 'place' || !['TREE_FULL', 'BRANCH_BUSY'].includes(e.message))
        notify(t(...(errors[e.message] || errors.SERVER)))
      throw e
    } finally {
      if (affectsWorld) pendingWorldActions.current--
    }
  }
  return { data, status, socket: socket.current, act, retryAt, retry: () => retry.current?.() }
}
export const hud = (name) => '/hud/' + name + '.webp'
export const art = (name) => '/art/' + name + '.webp'
export const fallback = (e) => {
  if (e.target.src.includes('/animated/')) e.target.src = e.target.src.replace('/animated/', '/static/')
  else if (!e.target.src.endsWith('/toy1.webp')) e.target.src = art('toy1')
}
export function catalogForLang(
  catalog,
  lang,
  reduced = matchMedia('(prefers-reduced-motion: reduce)').matches,
) {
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
