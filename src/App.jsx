import { Genealogy } from './tree/Genealogy'
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BAG_CAPACITY } from '../shared/limits.mjs'
import { isPaint, paintEntry } from '../shared/paint.mjs'
import { WORLD_TREE } from '../shared/ornaments.mjs'
import { mutationFor } from '../shared/world-lab.mjs'
import { Plus, WifiOff } from 'lucide-react'
import { hud, useSession, catalogForLang } from './session'
import { Menu, Modal, About } from './Panels'
import { Profile, Chat, Guide, createDraft } from './Player'
import { Coins } from './Wardrobe'
import { CloseIcon, FlipIcon, StillIcons, PausedIcons, touchIcon } from './FlipIcon'
import Parade from './parade/Parade'
import Showcase from './parade/Showcase'
import { applyMotion } from './motion'
import { useFestivities, Snowfall, Scenery } from './Festivities'
import { deferred } from './deferred'
import { PlayerDirectory } from './games/PlayerDirectory'
// Keep component styles ahead of responsive overrides even on the first lazy mount.
import './collection.css'
import './social/social.css'
import './games/controls.css'
import './games/match.css'
import './games/games.css'
import Scene, { meterActionFor } from './Scene'
import { GlassFilters } from './tree/Bauble'
import OrnamentAuthor from './tree/OrnamentAuthor'
import TreeInfo from './tree/TreeInfo'
import FigureCabinet from './tree/FigureCabinet'
import { useLab, labReady } from './tree/LabShortcut'
import LabPreview from './tree/LabPreview'
import { useMutationReveal } from './tree/useMutationReveal'
import { stages, stageFor } from './tree/stages'
import { Portrait } from './profile/Identity'
import './profile/studio.css'
import { Hourly, RetryButton, ShopButton } from './Clock'
import { TimeDial } from './valley/TimeDial.jsx'
import { useValley } from './valley/useValley.js'
import './winter.css'
import MusicButton from './music/MusicButton'
import Gramophone from './music/Gramophone'
import { fieldLightStyle } from './fieldLight.js'
import { useMusic } from './music/useMusic'
import { listenForEffects, playFx } from './music/effects'
import { menuFeedback, confirmedFx } from './music/feedback'
import { useEffects } from './music/useEffects'
import { Mixer, MixerButton } from './music/Mixer'
import { createGiftSounds } from './music/giftSounds'
import { GiftSoundButton } from './music/GiftSoundButton'
import { useVirtualPad } from './games/PadSwitch'
import { watchViewport } from './viewport'
import { useDuckGuide, FirstSteps, AlbumLink, isTreeLink } from './guide/FirstSteps'
import BagTip from './guide/BagTip'
import { useTreeTurns } from './tree/useTreeTurns'
import {
  AlertBadge,
  AuctionBanner,
  AuctionInbox,
  InboxButton,
  useAuctionAlerts,
} from './social/AuctionAlerts'
import { useVisits } from './social/useVisits'
import { readyLantern } from '../shared/clearing.mjs'
import { Clearing, LanternPanel } from './tree/Clearing'
import { useGuestTree, usePreference, usePanelHistory, useReducedMotion } from './navigation'

const snowLevels = Array.from(new Set(['62', ...Array.from({ length: 101 }, (_, i) => String(i))]))
const loadItems = () => import('./Items')
const Shop = deferred(loadItems, 'Shop')
const Inventory = deferred(loadItems, 'Inventory')
const Prize = deferred(loadItems, 'Prize')
function warmGames() {
  const hints = document.getElementById('arcade-assets')?.content
  if (hints?.firstChild) document.head.append(hints)
}
const GamePanel = deferred(() => import('./games/Games'))
const Games = React.memo(GamePanel)
const WorldLab = deferred(() => import('./tree/WorldLab'))
const Social = deferred(() => import('./social/Social'))
const Discoveries = deferred(() => import('./guide/Discoveries'))
const Studio = deferred(() => import('./profile/Studio'))
const Painter = deferred(() => import('./paint/Painter'))
const preload = { games: GamePanel.preload, social: Social.preload, bag: Inventory.preload }

function Figurines({ ctx, initial, color, fromBag }) {
  const { me, act, t } = ctx
  const selected = me.figurines ?? []
  const [busy, setBusy] = useState(false)
  const [showHint, setShowHint] = useState(false)
  async function toggle(id, visible, color) {
    if (busy) return false
    setBusy(true)
    try {
      await act({ type: 'figurine', id, visible, ...(visible && color ? { color } : {}) })
      if (visible && !selected.length) setShowHint(true)
      return true
    } catch {
      // useSession surfaces the server error. Keep the last confirmed selection.
      return false
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {showHint && selected.length > 0 && (
        <small className="figure-hint" role="status">
          {t(
            'Тяните вбок, чтобы повернуть. Для переноса зажмите фигурку на снегу и потяните вверх или вниз.',
            'Drag sideways to turn. To move it, hold the figurine on the snow and start dragging up or down.',
          )}
        </small>
      )}
      <FigureCabinet
        initial={initial}
        guestColors={ctx.guest && !fromBag ? (ctx.tree.gnomeColors ?? {}) : null}
        initialColor={color}
        colors={me.gnomeColors}
        t={t}
        selected={selected}
        toggle={toggle}
        busy={busy}
      />
    </>
  )
}

export default function App() {
  useEffect(watchViewport, [])
  const { pad, togglePad } = useVirtualPad()
  const [lang, language] = usePreference('lang', ['ru', 'en'])
  const { scene, theme, controls } = useValley()
  const lighting = scene.day ? 'day' : 'night'
  const t = useCallback((ru, en) => (lang === 'ru' ? ru : en), [lang])
  const day = lighting === 'day'
  const music = useMusic(t)
  const [giftSounds] = useState(createGiftSounds)
  useEffect(listenForEffects, [])
  const { enabled: effectsOn, setEnabled, sound: rewardSoundOn } = useEffects('ui')
  const prepareGift = rewardSoundOn ? giftSounds.prepare : undefined
  useLayoutEffect(() => {
    if (!rewardSoundOn) giftSounds.stop()
  }, [giftSounds, rewardSoundOn])
  const [toast, say] = useState(''),
    timer = useRef()
  const [feedback, mark] = useState('')
  function notify(s, kind = '') {
    clearTimeout(timer.current)
    say(s)
    mark(kind)
    const id = setTimeout(() => say(''), kind ? 2100 : 2900)
    timer.current = id
    // A retry can dismiss its message without clearing a newer notification.
    return () => {
      if (timer.current !== id) return
      clearTimeout(id)
      say('')
    }
  }
  const { data, socket, status, act, retryAt, retry } = useSession(t, notify)
  const systemReduced = useReducedMotion()
  const [motion, setMotion] = usePreference('motion', ['on', 'off'])
  const [paradeMode, setParadeMode] = usePreference('paradeMode', ['normal', 'often', 'rare', 'off'])
  const [screening, requestScene] = useState(null)
  const [scenePreview, setScenePreview] = useState(false)
  const reduced = systemReduced || motion === 'off'
  useLayoutEffect(() => applyMotion(reduced), [reduced])
  // A ticket pays on the first stroke. Keep the two visible balances and
  // the coin flight in sync with the reveal, without touching session data.
  const [ticketWallet, setTicketWallet] = useState(null)
  const balance = ticketWallet && ticketWallet.id === data?.me?.id ? ticketWallet.coins : data?.me?.coins
  const [holdCoinFlight, setHoldCoinFlight] = useState(false)
  const festivities = useFestivities(balance, reduced, holdCoinFlight)
  const [cover, setCover] = usePreference('snow-cover', snowLevels)
  const snow = Number(cover) / 100
  const setSnow = (value) => setCover(String(Math.min(100, Math.max(0, Math.round(value * 100)))))
  const catalog = useMemo(
    () => catalogForLang(data?.catalog || [], lang, reduced),
    [data?.catalog, lang, reduced],
  )
  const byKey = useMemo(() => new Map(catalog.map((entry) => [entry.key, entry])), [catalog])
  // Do not register unique artwork in the shop, loot rolls or arcade deck.
  // Cache by key across live guest snapshots, bounded even over a long stream.
  const lookup = useMemo(() => {
    const prints = new Map()
    return (i) => {
      const key = i?.key
      const stock = byKey.get(key)
      if (stock || !isPaint(key)) return stock || catalog[0]
      if (!prints.has(key)) {
        if (prints.size >= BAG_CAPACITY + 300) prints.delete(prints.keys().next().value)
        prints.set(key, paintEntry(key, t))
      }
      return prints.get(key)
    }
  }, [byKey, catalog, t])
  const [socialTitle, setSocialTitle] = useState('')
  const [stream] = useState(() => new URLSearchParams(location.search).get('stream') === '1')
  // A fresh stream link should never open straight onto unreviewed drawings.
  // Choose per viewing mode, without changing the owner’s inventory or art.
  const [inkSetting, setInkSetting] = usePreference(
    stream ? 'tree-art-stream' : 'tree-art',
    stream ? ['off', 'on'] : ['on', 'off'],
  )
  const showArt = inkSetting === 'on'
  const treeLookup = useMemo(() => {
    if (showArt) return lookup
    const plain = new WeakMap()
    return (item) => {
      const entry = lookup(item)
      if (!entry?.painted) return entry
      if (!plain.has(entry)) plain.set(entry, { ...entry, image: '' })
      return plain.get(entry)
    }
  }, [showArt, lookup])
  const [pinned, pin] = useState(() => stream && window.innerWidth > 1040)
  const chatToggle = useRef(null)
  const focusChatToggle = useRef(false)
  function toggleDock(open) {
    focusChatToggle.current = true
    pin(open)
  }
  useLayoutEffect(() => {
    if (!focusChatToggle.current) return
    focusChatToggle.current = false
    chatToggle.current?.focus({ preventScroll: true })
  }, [pinned])
  // Dock and popup share one in-memory draft, even while a send is pending.
  const draft = useMemo(createDraft, [data?.me?.id])
  const [chatBusy, setChatBusy] = useState(false)
  const [twitch, tab] = useState(stream)
  const [modal, show] = useState({}),
    [shared, group] = useState(stream)
  const generation = useRef(0)
  const currentModal = useRef(modal)
  useLayoutEffect(() => {
    currentModal.current = modal
  }, [modal])
  const {
    guest,
    visit: fetchGuest,
    visiting,
    home,
    cancel: cancelFlight,
  } = useGuestTree(
    data,
    status,
    () => {
      group(false)
      open(null)
    },
    () => notify(t('Ёлка недоступна. Попробуйте ещё раз.', 'Tree unavailable. Try again.')),
  )
  const visits = useVisits(data?.me?.id, guest, data?.players)
  const vials = data?.me?.geneVials?.length ?? 0
  // A shared tree stays reloadable until the player explicitly switches trees.
  const followLink = useRef(false)
  function cancel() {
    // An invite can still be loading when the player chooses the already active tab.
    if (cancelFlight()) followLink.current = true
  }
  useEffect(() => {
    function updateUrl() {
      const url = new URL(location.href)
      if (!shared && url.searchParams.get('stream') === '1') url.searchParams.delete('stream')
      if (guest) {
        followLink.current = true
        url.searchParams.set('tree', guest.id)
      } else if (followLink.current) url.searchParams.delete('tree')
      if (url.href !== location.href) history.replaceState(history.state, '', url)
    }
    updateUrl()
    window.addEventListener('popstate', updateUrl)
    return () => window.removeEventListener('popstate', updateUrl)
  }, [guest?.id, shared, visiting])
  const [selected, select] = useState(null)
  const [topperChoice, previewTopper] = useState(null)
  const [waiting, wait] = useState(false)
  const pendingTask = useRef(false)
  const [milestone, celebrate] = useState(null)
  useEffect(() => {
    if (!milestone) return
    const handle = setTimeout(() => celebrate(null), 2200)
    return () => clearTimeout(handle)
  }, [milestone])
  const [read, seen] = useState()
  const { me, world, chat } = data || {}
  const alerts = useAuctionAlerts(me, act, open)
  const turns = useTreeTurns(socket, me && (guest?.id || (shared ? 'world' : me.id)), (code) => {
    if (code === 'ITEM' || code === 'TARGET')
      notify(t('Эта игрушка уже не на вашей ветке.', 'This ornament is no longer on your branch.'))
    else if (code === 'RATE')
      notify(
        t(
          'Слишком много поворотов. Попробуйте через пару секунд.',
          'Wait a moment before turning again.',
        ),
      )
    else notify(t('Не удалось сохранить поворот шарика.', 'Could not save the rotation.'))
  })
  const duck = useDuckGuide(me, stream, reduced)
  useEffect(() => {
    if (duck.step === 'decorate' && !navigator.connection?.saveData) Inventory.preload()
  }, [duck.step])
  const lab = useLab(world, data?.clockOffset)
  const threading = modal.kind === 'tinsel'
  const previewing = modal.kind === 'labPreview'
  const extra = modal.extra
  const previewChoice =
    previewing && shared && !guest && lab?.phase === 'vote' && extra.round === lab.round
      ? extra.key
      : null
  const voting = previewing || modal.kind === 'worldLab'
  const mutation = useMutationReveal({
    lab,
    genome: world?.genome,
    offset: data?.clockOffset,
    status,
    reduced,
    watching: shared && !guest && (!modal.kind || voting),
  })
  // Keep the ballot's history entry, but give the clearing the whole stage
  // for the reveal. Any intentional navigation cancels reopening the result.
  const pauseBallot = voting && mutation.active
  const kind = threading || previewChoice || pauseBallot ? null : previewing ? 'worldLab' : modal.kind
  // Looking up a gift's author should not change the tree behind the card.
  const inspected =
    modal.kind === 'ornament' &&
    modal.tryOn?.round === lab?.round &&
    lab?.phase === 'vote' &&
    shared &&
    !guest
      ? modal.tryOn.key
      : null
  const shownGenome = mutationFor(previewChoice || inspected)?.genome ?? mutation.genome
  const restoreLabFocus = useRef(false)
  useLayoutEffect(() => {
    if (!restoreLabFocus.current) return
    restoreLabFocus.current = false
    document.querySelector('.growth [data-lab-open]')?.focus({ preventScroll: true })
  }, [modal])
  function tryMutation(key) {
    if (lab.phase !== 'vote' || (!lab.options.includes(key) && key !== 'keep')) return
    if (!previewing) changingScreen()
    show({ kind: 'labPreview', extra: { round: lab.round, key } })
  }
  function returnToVote() {
    show({
      kind: 'worldLab',
      extra: previewChoice ? { round: lab.round, key: previewChoice } : undefined,
    })
  }
  function closePreview() {
    restoreLabFocus.current = true
    open(null)
  }
  useEffect(() => {
    if (!previewChoice && !pauseBallot) return
    const back = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.repeat) return
      e.preventDefault()
      if (previewChoice) returnToVote()
      else open(null)
    }
    document.addEventListener('keydown', back)
    return () => document.removeEventListener('keydown', back)
  }, [previewChoice, pauseBallot, lab?.round])
  // Read once per sleigh run. Chat activity must not rerender a live board.
  const gameChat = useRef([])
  useLayoutEffect(() => {
    gameChat.current = chat || []
  }, [chat])
  useLayoutEffect(() => {
    // Keep an unopened arcade out of the tree's critical path on a
    // metered or slow link. Hover, touch and keyboard still prime it.
    const link = navigator.connection
    if (
      me?.id &&
      !link?.saveData &&
      !['slow-2g', '2g', '3g'].includes(link?.effectiveType) &&
      !(link?.downlink > 0 && link.downlink <= 2)
    )
      warmGames()
  }, [me?.id])
  function changingScreen() {
    previewTopper(null)
    generation.current++
    cancel()
  }
  function open(kind, extra) {
    changingScreen()
    if (kind === 'discoveries') duck.readAlbum()
    if (kind && kind !== 'prize') say('')
    select(null)
    if (kind === 'social') setSocialTitle('')
    if (kind === 'tinsel' || kind === 'worldLab' || kind === 'lantern' || kind === 'genetics') {
      home()
      group(kind === 'worldLab')
    }
    if (kind === 'chat' && window.innerWidth > 1040) {
      toggleDock(true)
      show({})
      return
    }
    show({ kind, extra, tryOn: kind === 'ornament' && previewChoice ? modal.extra : undefined })
  }
  // A busy shared tree can update several times between two game ticks.
  // Keep the game props stable, but return to the latest outfit draft.
  const openStudio = useRef(null)
  useLayoutEffect(() => {
    openStudio.current = ({ slot, id }) => {
      if (kind !== 'games') return
      open('studio', {
        ...extra?.studio,
        slot,
        edits: { ...extra?.studio?.edits, [slot]: id },
        focusReward: id,
      })
    }
  })
  const tryPrize = useCallback((prize) => openStudio.current(prize), [])
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 1041px)')
    function resize() {
      if (wide.matches && kind === 'chat') {
        changingScreen()
        show({})
        toggleDock(true)
      } else if (!wide.matches && pinned) {
        pin(false)
        if (!modal.kind && !selected) {
          changingScreen()
          show({ kind: 'chat' })
        }
      }
    }
    wide.addEventListener('change', resize)
    return () => wide.removeEventListener('change', resize)
  }, [pinned, kind, modal.kind, selected])
  function choose(i) {
    if (i) {
      festivities.pickUp()
      playFx('glass', { scope: 'tree', volume: 0.72 })
    }
    changingScreen()
    show({})
    home()
    group(false)
    select(i)
  }
  function showTree(publicTree) {
    changingScreen()
    if (feedback) say('')
    if (publicTree && duck.step) {
      duck.skip()
      if (duck.step === 'shared')
        notify(t('Семь загадок от Ути ждут тебя в меню', 'Find Ducky’s seven riddles in the menu'))
    }
    select(null)
    show({})
    home()
    group(publicTree)
  }
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing) {
        cancel()
        select(null)
      }
    }
    window.addEventListener('keydown', key)
    return () => {
      clearTimeout(timer.current)
      window.removeEventListener('keydown', key)
    }
  }, [])
  useEffect(() => {
    if (!me) return
    const url = new URL(location.href)
    if (url.searchParams.get('guide') === '1') url.searchParams.delete('guide')
    const invite = url.searchParams.get('tree')?.toLowerCase()
    const validLink = isTreeLink(invite)
    if (validLink && invite !== me.id) visit(invite)
    else if (invite === me.id) {
      url.searchParams.delete('tree')
      showTree(false)
    }
    if (url.searchParams.has('tree') && !validLink) {
      notify(t('Ссылка на ёлку повреждена', 'Invalid tree link'))
      url.searchParams.delete('tree')
    }
    const oauth = url.searchParams.get('twitch')
    if (oauth) {
      notify(
        oauth === 'cancelled'
          ? t('Вход отменён', 'Sign-in cancelled')
          : t('Не удалось войти через Twitch', 'Twitch sign-in failed'),
      )
      url.searchParams.delete('twitch')
    }
    if (location.href !== url.href) history.replaceState(history.state, '', url)
  }, [me?.id])
  // Announce a phase change just once, without interrupting an open
  // dialog, joining a round mid-stream or replaying it on reconnect.
  const lastPoll = useRef()
  useEffect(() => {
    const before = lastPoll.current
    lastPoll.current = status === 'online' ? lab : undefined
    if (
      !before ||
      !lab ||
      kind ||
      status !== 'online' ||
      lab.phase === before.phase ||
      lab.round !== before.round
    )
      return
    if (lab.phase === 'vote')
      notify(t('Общая ёлка · Выберите мутацию!', 'Shared tree · Vote for a mutation!'))
  }, [lab?.phase, lab?.round, status])
  useEffect(() => {
    if (mutation.winner && !mutation.active && !modal.kind && !selected && !visiting)
      notify(t('Общая ёлка · ', 'Shared tree · ') + mutationFor(mutation.winner)[lang])
  }, [mutation.winner])
  const activeItem = selected && me?.items.find((i) => i.id === selected.id)
  useEffect(() => {
    if (selected && !activeItem) {
      select(null)
      notify(t('Этой игрушки больше нет в рюкзаке', 'This ornament is no longer in your bag'))
    }
  }, [selected, activeItem])
  usePanelHistory(
    !!modal.kind || !!activeItem || !!topperChoice,
    threading || !!previewChoice || pauseBallot || (!kind && !!activeItem),
    () => (previewChoice ? returnToVote() : threading || pauseBallot ? open(null) : select(null)),
  )
  if (!data) {
    const message = {
      loading: t('Зажигаем гирлянды…', 'Turning on the lights…'),
      waiting: t(
        'Нет сети. Подключимся, когда она появится.',
        'You’re offline. We’ll reconnect when you’re back online.',
      ),
      retrying: t('Сервер не ответил. Пробуем ещё раз…', 'No reply from the server. Retrying…'),
      rate: t('Слишком много входов из вашей сети.', 'Too many connections from your network.'),
      failed: t('Не удалось войти. Проверьте подключение.', 'Could not connect. Check your connection.'),
    }[status]
    return (
      <main className={'game loading ' + lighting}>
        <div className="loading-panel">
          <img alt="" src={hud('fir-icon')} />
          <h1>WELOVEYOLKI</h1>
          <p role={status === 'failed' || status === 'rate' ? 'alert' : 'status'}>{message}</p>
          {status !== 'loading' && <RetryButton due={retryAt} retry={retry} t={t} />}
        </div>
      </main>
    )
  }
  function visit(id) {
    if (id === me.id) return showTree(false)
    return fetchGuest(id)
  }
  async function runTask(type) {
    if (pendingTask.current) return
    if (type === 'hourly') prepareGift?.()
    pendingTask.current = true
    wait(true)
    const screen = generation.current
    try {
      const item = await act({ type })
      if (type === 'feed') duck.fed()
      if (type === 'hourly') {
        if (screen === generation.current) open('prize', item)
        else notify(t('Подарок в рюкзаке!', 'Your gift is in your bag!'))
      } else if (screen === generation.current) {
        festivities.feed()
        playFx('growth', { scope: 'tree' })
        const { next, index } = stageFor(me.height)
        const stage = next && next <= me.height + 10 ? stages[index + 1] : null
        // A mutation can also trigger a notification on the very same feed.
        if (stage) celebrate({ stage, screen })
        notify(
          item?.mutagen
            ? t('Нашли мутаген! Внесите его на общей ёлке.', 'Mutagen found! Add it to the shared tree.')
            : stage
              ? t('Новая стадия · ', 'New stage · ') + stage[lang]
              : t('Обе ёлки выросли на 10 см!', 'Both trees grew 10 cm!'),
          'feed',
        )
      }
    } catch {
    } finally {
      pendingTask.current = false
      wait(false)
    }
  }
  const freeFood = !me.food && !shared && !guest && readyLantern(me)
  const feed = () => {
    if (me.food) return runTask('feed')
    if (freeFood) return open('lantern', freeFood)
    open('shop')
  }
  function gift() {
    if (me.items.length < BAG_CAPACITY) return runTask('hourly')
    open('bag')
    notify(
      t(
        'Рюкзак полон. Продайте или подарите игрушку, чтобы забрать подарок.',
        'Bag full. Sell or give away an ornament to claim your gift.',
      ),
    )
  }
  const unread = chat.length > 0 && chat.at(-1)?.id !== read
  const shareUrl =
    location.origin + location.pathname + '?' + (shared ? 'stream=1' : 'tree=' + (guest?.id || me.id))
  // An acknowledgement from a previous dialog can arrive after it was dismissed.
  const inContext =
    (fn) =>
    (...args) => {
      if (currentModal.current === modal) return fn(...args)
    }
  const ctx = {
    ...data,
    alerts,
    socket,
    turns,
    decorateGuide: !guest && !visiting && !shared && status === 'online' ? duck.decorateGuide : null,
    lab,
    giftSounds,
    rewardSoundOn,
    prepareGift,
    topperChoice,
    previewTopper,
    status,
    paradeMode,
    setParadeMode,
    playScene(id, actor) {
      open(null)
      requestScene({ id, actor })
    },
    tree: guest || (shared ? { ...world, ...WORLD_TREE, ...shownGenome, genome: shownGenome } : me),
    reduced,
    systemReduced,
    toggleMotion: () => setMotion(reduced ? 'on' : 'off'),
    snow,
    setSnow,
    feedback: toast ? feedback : '',
    visiting,
    chatState: {
      draft,
      twitch,
      tab,
      pending: chatBusy,
      wait: setChatBusy,
      unread,
      seen,
      occluded: !!kind && kind !== 'chat',
    },
    pad,
    togglePad,
    shareUrl,
    t,
    lang,
    language,
    day,
    theme,
    async act(payload) {
      if (payload.id && turns.treeId === me.id) turns.flush(payload.id)
      const result = await act(payload)
      if (currentModal.current === modal) confirmedFx(payload, result)
      return result
    },
    open: inContext(open),
    replayGuide: inContext(() => {
      showTree(false)
      duck.replay()
    }),
    followClue: inContext((key) => {
      if (key === 'together') showTree(true)
      else if (key === 'arcade') open('games')
      else if (key === 'tinsel') open('tinsel')
      else {
        showTree(false)
        if (key === 'place' || key === 'shape') open('bag')
      }
    }),
    notify,
    choose: inContext(choose),
    selected,
    guest,
    shared,
    catalog,
    lookup,
    treeLookup,
    showArt,
    toggleArt: () => setInkSetting(showArt ? 'off' : 'on'),
    reveal: inContext((item) => open('prize', item)),
  }
  const panels = kind && {
    genetics: [
      t('Генетика ёлки', 'Tree genetics'),
      <Genealogy ctx={ctx} initial={extra} visit={inContext(visit)} />,
    ],
    figurines: [
      t('Фигурки под ёлкой', 'Figurines under the tree'),
      <Figurines ctx={ctx} initial={extra?.id ?? extra} color={extra?.color} fromBag={!!extra?.bag} />,
    ],
    worldLab: [
      t('Мутация общей ёлки', 'Shared tree mutation'),
      <WorldLab ctx={ctx} initial={extra} preview={tryMutation} />,
    ],
    tree: [
      guest
        ? t('В гостях', 'Visiting')
        : shared
          ? t('Общая ёлка', 'Shared tree')
          : t('Моя ёлка', 'My tree'),
      <TreeInfo ctx={ctx} initial={extra} />,
    ],
    trimPreview: [
      t('Примерка', 'Try on tinsel'),
      <TreeInfo ctx={{ ...ctx, tree: me, shared: false, guest: null }} trimKey={extra} />,
    ],
    lantern: [t('Огни поляны', 'Clearing lights'), <LanternPanel ctx={ctx} initial={extra} />],
    parade: [t('Зимние сценки', 'Winter scenes'), <Showcase ctx={ctx} />],
    menu: [t('Меню', 'Menu'), <Menu ctx={ctx} />],
    auctionAlerts: [t('Уведомления', 'Notifications'), <AuctionInbox ctx={ctx} />],
    audio: [t('Звук', 'Sound'), <Mixer t={t} back={() => open('menu')} />],
    about: [t('Об игре', 'About'), <About ctx={ctx} />],
    shop: [t('Магазин', 'Shop'), <Shop ctx={{ ...ctx, setTicketWallet }} initial={extra} />],
    profile: [t('Профиль', 'Profile'), <Profile ctx={ctx} draft={extra} />],
    paint: [
      t('Мастерская', 'Art studio'),
      <Painter key={me.id} ctx={ctx} initial={extra} socket={socket} />,
    ],
    studio: [t('Примерочная', 'Dressing room'), <Studio ctx={ctx} initial={extra} />],
    discoveries: [t('Находки Ути', 'Ducky’s finds'), <Discoveries ctx={ctx} />],
    guide: [t('Как играть', 'How to play'), <Guide ctx={ctx} />],
    chat: [t('Чат', 'Chat'), <Chat ctx={ctx} />],
    games: [
      <span className="wg-lobby-heading">{t('Мини-игры', 'Mini-games')}</span>,
      <PlayerDirectory.Provider value={data.players}>
        <Games
          setHoldCoinFlight={setHoldCoinFlight}
          soundtrackHost={music.arcade}
          gameChat={gameChat}
          records={me.arcade}
          clockOffset={data.clockOffset}
          tryPrize={tryPrize}
          key={me.id}
          status={status}
          socket={socket}
          lang={lang}
          catalog={catalog}
          pad={pad}
          togglePad={togglePad}
        />
      </PlayerDirectory.Provider>,
    ],
    social: [
      socialTitle ||
        (['offers', 'send', 'genes', 'auction'].includes(extra?.tab ?? extra)
          ? t('Обмен генами', 'Gene exchange')
          : t('Соседи', 'Neighbors')),
      <Social
        ctx={ctx}
        key={extra?.alertId ?? extra}
        visits={visits}
        {...ctx}
        earn={() => open('games')}
        onTitle={setSocialTitle}
        initial={extra || 'height'}
        visit={inContext(visit)}
        cancelVisit={cancel}
        close={() => open(null)}
      />,
    ],
    bag: [
      t('Рюкзак', 'Bag'),
      <Inventory
        key={extra?.alertId ?? extra?.vialId}
        ctx={ctx}
        initial={extra}
        loadingView={ctx.decorateGuide && <BagTip guide={ctx.decorateGuide} t={t} loading />}
      />,
    ],
    ornament: [
      guest ? t('Игрушка на ёлке', 'Tree ornament') : t('Кто повесил?', 'Who hung it?'),
      <OrnamentAuthor ctx={ctx} id={extra} visit={inContext(visit)} />,
    ],
    prize: [
      extra?.shop?.key === 'box'
        ? t('Сюрприз!', 'Mystery box')
        : extra?.shop
          ? t('Новая игрушка!', 'New ornament!')
          : t('Ваш подарок', 'Your gift'),
      <Prize ctx={ctx} item={extra} />,
    ],
  }
  const valid = !!activeItem
  // Keep the compact HUD independent of changes inside the modal. Matching
  // :has() on the entire game can restyle the forest on every snake step.
  const showActions = !valid && !threading && !previewChoice
  const meterAction = meterActionFor(ctx, visits.active)
  const showGuide =
    !!duck.step &&
    !scenePreview &&
    status === 'online' &&
    !modal.kind &&
    !valid &&
    !guest &&
    !visiting &&
    !shared &&
    !previewChoice &&
    !topperChoice &&
    !mutation.active &&
    !(milestone && milestone.screen === generation.current)
  const reconnect = {
    loading: t('Подключение…', 'Connecting…'),
    expired: t('Сеанс завершён. Обновить страницу', 'Session ended. Reload'),
    limit: t('Открыто 8 вкладок. Закройте одну и повторите', '8 tabs open. Close one and retry'),
    offline: t('Связь прервалась. Подключаемся…', 'Connection lost. Reconnecting…'),
    failed: t('Не удалось подключиться. Повторить', 'Connection failed. Retry'),
  }[status]
  const game = (
    <main
      className={'game ' + (day ? 'day' : 'night') + (pinned ? ' with-chat' : '')}
      style={fieldLightStyle(day, scene.light)}
      data-weather={scene.weather}
      data-modal={!!kind || undefined}
      data-arcade={kind === 'games' || undefined}
      data-previewing={!!previewChoice || undefined}
      data-actions={showActions ? (meterAction ? 'split' : 'single') : undefined}
      data-first-steps={showGuide || undefined}
      data-decorating={valid || undefined}
      data-threading={threading || undefined}
      data-signin={!me.registered || undefined}
      onClickCapture={(e) => {
        festivities.capture(e)
        menuFeedback(e)
      }}
      onPointerDownCapture={touchIcon}
    >
      <GlassFilters />
      <Scenery scene={scene} />
      <div className="game-flights" ref={festivities.flights} aria-hidden="true" />
      <h1 className="sr-only">WELOVEYOLKI</h1>
      <Scene
        ctx={{
          ...ctx,
          modalOpen: !!kind,
          meterAction,
          visitChanges: visits.active,
          screening,
          previewChoice,
          mutationActive: mutation.active,
          mutationReveal: mutation.reveal,
          mutationWinner: mutation.active && mutation.winner,
          open,
          choose,
          selected: activeItem || null,
          threading,
          threadKey: threading ? extra : undefined,
        }}
      />
      {!shared && (
        <Clearing
          tree={guest || me}
          pinned={pinned}
          t={t}
          guest={!!guest}
          open={open}
          blocked={!!(threading || valid || topperChoice || visiting || previewChoice)}
        />
      )}
      <Gramophone player={music} t={t} day={day} reduced={reduced} />
      <Parade
        mode={paradeMode}
        blocked={Boolean(kind || threading || valid || topperChoice || visiting || reduced || reconnect)}
        request={screening}
        setScenePreview={setScenePreview}
        notify={notify}
        t={t}
      />
      {/* Air and precipitation cross every world object, including foreground
          actors. Controls and dialogs stay on the viewer's side of the glass. */}
      {(scene.weather === 'blizzard' || scene.weather === 'fog') && (
        <div className="weather-air" aria-hidden="true">
          {scene.weather === 'blizzard' && !reduced && (
            <>
              <i />
              <i />
              <i />
              <i />
            </>
          )}
        </div>
      )}
      {!reduced && (scene.weather === 'blizzard' || (scene.weather === 'snow' && snow > 0)) && (
        <Snowfall
          key={scene.weather}
          blizzard={scene.weather === 'blizzard'}
          intensity={scene.weather === 'blizzard' ? 1 : snow}
          paused={!!kind}
        />
      )}
      {!reduced && scene.weather === 'blizzard' && (
        <Snowfall near blizzard intensity={1} paused={!!kind} />
      )}
      <PausedIcons value={kind === 'games'}>
        <header className="top" inert={threading}>
          <div className="identity row">
            <button
              className="glass square"
              aria-label={
                duck.rewardReady
                  ? t('Меню, открыт значок Ути', 'Menu, Ducky badge unlocked')
                  : t('Меню', 'Menu')
              }
              aria-description={
                alerts.unread
                  ? t('Уведомления аукциона', 'Auction notifications') + ' ' + alerts.unread
                  : undefined
              }
              onClick={() => open('menu')}
            >
              <AlertBadge count={alerts.unread} />
              <FlipIcon name="menu" src={hud('menu')} />
              {duck.rewardReady && <img className="duck-reward" src="/guide/duck.webp" alt="" />}
            </button>
            <a
              className="brand"
              href="https://www.twitch.tv/welovegames"
              target="_blank"
              rel="noreferrer"
            >
              <img alt="WELOVEGAMES" src="/welovegames.png" />
            </a>
            <MusicButton player={music} t={t} notify={notify} />
          </div>
          <nav aria-label={t('Выбор ёлки', 'Choose a tree')} className="tree-tabs glass">
            <button aria-pressed={!shared && !guest} onClick={() => showTree(false)}>
              <FlipIcon name="my-tree" src={hud('my-tree')} />
              {t('Моя ёлка', 'My tree')}
            </button>
            <button
              aria-pressed={shared}
              onClick={() => showTree(true)}
              data-lab-ready={(!shared && labReady(lab, me)) || undefined}
            >
              <FlipIcon name="forest" src={hud('forest')} />
              {t('Общая', 'Shared')}
            </button>
          </nav>
          <div className="userbar row">
            <button
              className="glass purse"
              data-long={balance >= 100000 || undefined}
              aria-label={
                t('Монеты', 'Coins') + ' ' + balance + '. ' + t('Заработать монеты', 'Earn coins')
              }
              onClick={() => open('games')}
              title={t('Заработать монеты', 'Earn coins')}
            >
              <Coins value={balance} />
              <Plus size={19} />
            </button>
            <ShopButton ctx={ctx} preload={Shop.preload} />
            <button
              className="glass avatar"
              aria-label={
                me.registered ? t('Профиль', 'Profile') : t('Войти · Профиль', 'Sign in · Profile')
              }
              onClick={() => open('profile')}
              title={me.name}
            >
              <Portrait player={me} interactive />
              {!me.registered && <span className="signin">{t('Войти', 'Sign in')}</span>}
            </button>
          </div>
        </header>
        <nav aria-label={t('Действия', 'Actions')} className="rail" inert={threading}>
          {[
            [t('Мини-игры', 'Mini-games'), 'games', 'games'],
            [t('Лидеры', 'Rankings'), 'cup', 'social'],
            [t('Рюкзак', 'Bag'), 'bag', 'bag'],
          ].map(([label, pic, k]) => (
            <button
              key={k}
              className={'shortcut ' + k}
              aria-label={
                k === 'bag' && vials > 0
                  ? label + ' · ' + t('Шприцы с генами ', 'Gene syringes ') + vials
                  : k === 'social' && visits.changed > 0
                    ? label + ' · ' + t('Обновлённых ёлок ', 'Updated trees ') + visits.changed
                    : undefined
              }
              onPointerEnter={preload[k]}
              onPointerDown={preload[k]}
              onFocus={preload[k]}
              onClick={() => open(k, k === 'social' && visits.changed ? 'visits' : undefined)}
            >
              <FlipIcon name={pic} src={hud(pic)} />
              <span>{label}</span>
              {k === 'bag' && vials > 0 && (
                <b className="badge" aria-hidden="true">
                  {vials}
                </b>
              )}
              {k === 'social' && visits.changed > 0 && (
                <b className="badge" data-visit-count={visits.changed} aria-hidden="true">
                  {visits.changed}
                </b>
              )}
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
        <TimeDial lang={lang} {...controls} />
        {pinned ? (
          <aside
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !e.defaultPrevented && !e.nativeEvent.isComposing && !e.repeat) {
                e.preventDefault()
                toggleDock(false)
              }
            }}
            className="dialog chat-dock"
            aria-label={t('Чат', 'Chat')}
          >
            <header className="spread">
              <h2>{t('Чат', 'Chat')}</h2>
              <button
                className="close"
                ref={chatToggle}
                onClick={() => toggleDock(false)}
                aria-label={t('Закрыть чат', 'Close chat')}
              >
                <CloseIcon />
              </button>
            </header>
            <Chat ctx={ctx} />
          </aside>
        ) : (
          <button
            className="chat-button glass"
            ref={chatToggle}
            aria-label={t('Чат', 'Chat') + ' ' + world.online}
            aria-description={
              unread
                ? t('Есть непрочитанные сообщения', 'Unread messages')
                : t('Игроки онлайн', 'Players online')
            }
            onClick={() => open('chat')}
          >
            <FlipIcon name="chat" src={hud('chat')} />
            <span>{t('Чат', 'Chat')}</span>
            <i />
            {world.online}
            {unread && <b className="badge" />}
          </button>
        )}
        {previewChoice && (
          <LabPreview
            ctx={ctx}
            choice={previewChoice}
            onChoose={tryMutation}
            onBack={returnToVote}
            onClose={closePreview}
          />
        )}
        {showActions && (
          <div className="actions">
            {guest ? (
              <>
                <button className="gamebtn emerald" onClick={() => showTree(false)}>
                  <FlipIcon name="home" src={hud('home')} />
                  {t('К себе', 'Home')}
                </button>
                <button className="gamebtn azure" onClick={() => open('social', guest.id)}>
                  <FlipIcon name="profile" src={hud('profile')} />
                  {t('К игроку', 'Player')}
                </button>
              </>
            ) : (
              <>
                <button className="gamebtn emerald" onClick={feed} disabled={waiting}>
                  <FlipIcon name="food" src={hud('food')} />
                  {me.food
                    ? t('Подкормить', 'Feed')
                    : t('За подкормкой', freeFood ? 'Free food' : 'Buy food')}
                  <strong>{me.food}</strong>
                </button>
                <button
                  className="gamebtn azure"
                  onPointerEnter={Inventory.preload}
                  onFocus={Inventory.preload}
                  onClick={() => open('bag')}
                >
                  <FlipIcon name="heart-toy" src={hud('heart-toy')} />
                  {t('Нарядить', 'Decorate')}
                </button>
              </>
            )}
          </div>
        )}
      </PausedIcons>
      {showGuide && <FirstSteps guide={duck} {...{ t, me, world, reduced, freeFood }} />}
      {alerts.active &&
        !modal.kind &&
        !stream &&
        !valid &&
        !visiting &&
        !topperChoice &&
        !mutation.active &&
        !toast &&
        !waiting &&
        !milestone &&
        (!duck.step || shared || guest) && <AuctionBanner ctx={ctx} />}
      {reconnect &&
        kind !== 'games' &&
        (status === 'loading' || status === 'offline' ? (
          <div className="offline glass" role="status">
            {reconnect}
          </div>
        ) : (
          <button
            className="offline glass"
            onClick={() => (status === 'expired' ? location.reload() : socket?.connect())}
          >
            <WifiOff size={17} />
            {reconnect}
          </button>
        ))}
      {kind && (
        <Modal
          key={kind}
          kind={kind}
          t={t}
          tools={
            kind === 'social' || (kind === 'bag' && extra?.alertId) ? (
              <InboxButton ctx={ctx} />
            ) : kind === 'menu' ? (
              <>
                <MixerButton t={t} onClick={() => open('audio')} />
                <AlbumLink {...{ me, t, open }} />
              </>
            ) : (
              (kind === 'shop' || (kind === 'prize' && (!extra?.shop || extra.shop.key === 'box'))) && (
                <GiftSoundButton t={t} enabled={effectsOn} toggle={() => setEnabled(!effectsOn)} />
              )
            )
          }
          close={() => {
            if (inspected) tryMutation(inspected)
            else if (kind === 'shop' && extra?.fromAuction) open('social', 'auction')
            else if (kind === 'shop' && extra?.fromGenes) open('bag', extra.fromGenes)
            else if (kind === 'figurines' && extra?.bag) open('bag', extra.bag)
            else if (kind === 'trimPreview')
              open('shop', { tab: 'tinsel', tinselKey: extra, previewed: true })
            else if ((kind === 'games' || kind === 'bag') && extra?.paint) open('paint', extra.paint)
            else if (kind === 'games' && extra?.studio) open('studio', extra.studio)
            else if (kind === 'studio' && extra?.account) open('profile', extra.account)
            else if (kind === 'studio' && extra?.discoveries) open('discoveries')
            else if (kind === 'studio' && extra?.shop) open('shop')
            else if (kind === 'paint') extra === 'bag' ? open('bag') : open('shop', extra)
            else open(null)
          }}
          title={panels[kind][0]}
        >
          {panels[kind][1]}
        </Modal>
      )}
      {milestone &&
        milestone.screen === generation.current &&
        !modal.kind &&
        !mutation.active &&
        !selected &&
        !guest &&
        !reconnect && (
          <div className="stage-banner" aria-hidden="true">
            <img alt="" src={hud('top-gold')} />
            <span>{t('Ваша ёлка', 'Your tree')}</span>
            <strong>{milestone.stage[lang]}</strong>
          </div>
        )}
      {(toast || visiting) && !reconnect && (
        <div
          key={toast || 'visiting'}
          className={feedback && toast && !kind && !selected && !guest ? 'toast sr-only' : 'toast glass'}
          role="status"
        >
          {toast || t('Открываем ёлку…', 'Opening tree…')}
        </div>
      )}
    </main>
  )
  return <StillIcons value={reduced}>{game}</StillIcons>
}
