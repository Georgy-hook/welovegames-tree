import React, { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { kinds } from '../../shared/arcade.mjs'
import { commitDelay, contactDelay } from '../../shared/snake.mjs'
import { playSnake } from './snakeClient.js'
import { deferred } from '../deferred'
import { useEffects } from '../music/useEffects.js'
import { setChannelEnabled } from '../music/mix.js'
import { finishTime, nextReward, payoutDeadlines, roundProgress } from './arcadeProgress'
import { memoryFeedback } from './memoryFeedback'
import { prepareRound } from './faces'
import { menuGallery, roundImages } from './roundImages'
import { warmDuelArt } from './RoundArt'
import { title, firstMove } from './arcadeCopy'
import { ArcadeFeedback, createArcadeSounds } from './arcadeSounds'
import { lightFeedback } from './lightsFeedback'
import { matchFeedback } from './matchFeedback'
import { ArcadeMusicButton, useArcadeMusic } from './ArcadeMusic'
import {
  BackButton,
  Clock,
  Connection,
  Goal,
  goalSpace,
  Guide,
  Lobby,
  SoundButton,
  Preview,
  poster,
} from './Arcade'
import { PadSwitch } from './PadSwitch'
import { MenuGallery } from './MenuArt'
import Result from './Result'
import Records from './Records'
import './games.css'
import './layout.css'
import './motion.css'
import './arcade.css'
import './fair.css'
import './fair-tickets.css'
import './fair-results.css'
import './fair-ranks.css'

// Load the six boards together only when the arcade opens. The menu,
// trophy case and guide can already be used while this small module arrives.
let Round, loading
async function importBoards() {
  // The production loader may reject while fetching the styles, before
  // import() itself runs. Clear the full operation so Play can retry it.
  try {
    Round = (await import('./Round')).default
  } catch (error) {
    loading = undefined
    throw error
  }
}
function loadBoards() {
  return (loading ??= importBoards())
}

// A reopened dialog may still receive packets from an older round.
let requestSequence = 0
const Ranks = deferred(() => import('./Ranks'))
const emptyCatalog = []
// Stable translators keep memoized emote artwork and controls intact across ticks.
const russian = (ru) => ru
const english = (_, en) => en

export default function Games({
  socket,
  setHoldCoinFlight,
  soundtrackHost,
  gameChat,
  records,
  clockOffset = 0,
  tryPrize,
  lang,
  catalog = emptyCatalog,
  pad,
  togglePad,
  status,
}) {
  const panel = useRef(null)
  useEffect(() => {
    loadBoards().catch(() => {}) // A click retries a failed prefetch.
  }, [])
  const t = lang === 'ru' ? russian : english
  const [g, update] = useState(null)
  const [medal, changeMode] = useState(false)
  const [audio] = useState(createArcadeSounds)
  const music = useArcadeMusic(soundtrackHost)
  const [gallery] = useState(menuGallery)
  const { enabled, setEnabled, sound } = useEffects('arcade')
  const [entries, setEntries] = useState(null)
  const [retryWallet, setRetryWallet] = useState(false)
  const [query, setQuery] = useState(0)
  const updateCount = useRef(0)
  const lastWallet = useRef(0)
  const { left, next } = nextReward(entries ?? [], performance.now())
  useEffect(() => {
    if (!next) return
    // Repaint prices only when a payout leaves the rolling window.
    const timer = setTimeout(
      () => setEntries((list) => list?.filter(([at]) => at > performance.now())),
      Math.max(0, Math.ceil(next - performance.now()) + 1),
    )
    return () => clearTimeout(timer)
  }, [next])
  const active = useRef(null)
  const lastKind = useRef(null)
  const fromRecords = useRef(false)
  const restoreRank = useRef(null)
  const latency = useRef(null)
  const inputRef = useRef(null)
  const playing = !!g && !g.ranks && !g.guide && !g.records && !g.result && !g.starting && !g.searching
  const online = status === 'online' && !!socket?.connected
  const holdRewards = playing && (g.kind === 'memory' || g.kind === 'lights' || g.kind === 'match')
  useLayoutEffect(() => {
    if (!holdRewards) return
    setHoldCoinFlight(true)
    return () => setHoldCoinFlight(false)
  }, [holdRewards, setHoldCoinFlight])

  // A big clear can take a frame or two to reach the compositor. The
  // floating score ends with the last flight, regardless of board size.
  useLayoutEffect(() => {
    if (!g?.finishing || !g.matchFx?.final) return
    const run = active.current
    const score = panel.current?.querySelector('.match-points')
    if (!run?.outro || !score) return
    const hold = finishTime(g)
    const after = () => {
      if (active.current !== run) return
      clearTimeout(run.outro)
      run.outro = setTimeout(run.finishView, hold - g.matchFx.duration)
    }
    // Keep a bounded fallback when the tab hides or motion is disabled mid-flight.
    clearTimeout(run.outro)
    run.outro = setTimeout(run.finishView, hold + 350)
    score.addEventListener('animationend', after, { once: true })
    return () => score.removeEventListener('animationend', after)
  }, [g])

  const syncAudio = useEffectEvent(() => {
    if (!sound) audio.stop()
    else if (active.current && !document.hidden) {
      active.current.quiet = false
      audio.prepare(active.current.kind)
    }
  })
  useLayoutEffect(() => {
    syncAudio()
  }, [sound, audio])

  function stop(connection) {
    const run = active.current
    active.current = null
    audio.stop()
    music.leave()
    if (!run) return
    clearTimeout(run.watchdog)
    clearTimeout(run.outro)
    run.snake?.stop()
    run.controller.abort()
    run.images.release()
    if (run.sent != null && connection?.connected) connection.emit('game:leave', run.request)
  }

  // Use one watchdog per game. Recover an unanswered action, a missing
  // countdown transition or a final packet even if the socket stays open.
  // Never replay the original action or restart a round to get its result.
  function watch(run, wait) {
    clearTimeout(run.watchdog)
    run.watchdog = setTimeout(() => {
      if (active.current !== run || !socket?.connected) return
      if (!run.checking) {
        run.checking = performance.now()
        watch(run, 6400)
        socket.emit('game:sync', run.request)
        return
      }
      stop(socket)
      update({ kind: run.kind, medal: run.medal, result: 'stalled' })
      setQuery((n) => n + 1)
    }, wait)
  }

  const ready = online && entries != null
  const wallet = useEffectEvent((list, stamp) => {
    if (Number.isFinite(stamp)) {
      if (stamp < lastWallet.current) return
      lastWallet.current = stamp
    }
    updateCount.current++
    setEntries(
      payoutDeadlines(list, performance.now(), latency.current, stamp, Date.now() + clockOffset),
    )
    setRetryWallet(false)
  })

  useEffect(() => {
    if (!online) return
    const before = updateCount.current
    const start = performance.now()
    let disposed = false
    // One small acknowledgement on opening/reconnecting: no polling while
    // playing. Use it as our first estimate of one-way transport latency.
    socket.timeout(7000).emit('game:balance', (error, list, stamp) => {
      // A newer payment from another tab can overtake a held acknowledgement.
      if (disposed || before !== updateCount.current || !socket.connected) return
      if (error) {
        setRetryWallet(true)
        return
      }
      if (!active.current?.previous) latency.current = Math.min(500, (performance.now() - start) / 2)
      wallet(list, stamp)
    })
    // Echoes contain no client time or score. They run only in a snow duel's warm-up.
    function echo(reply) {
      if (typeof reply === 'function') reply()
    }
    socket.on('game:echo', echo)
    socket.on('game:wallet', wallet)
    return () => {
      disposed = true
      latency.current = null
      socket.off('game:echo', echo)
      socket.off('game:wallet', wallet)
    }
  }, [socket, online, query])

  useEffect(() => {
    function receive(state) {
      // A last move can settle while Back is travelling to the server.
      // Keep that payment, but never restore the dismissed board or its sounds.
      if (state.result && state.wallet) wallet(state.wallet, state.walletAt)
      const run = active.current
      if (
        !run ||
        run.outro ||
        run.sent == null ||
        state.kind !== run.kind ||
        state.request !== run.request
      )
        return
      const received = performance.now()
      const prev = run.previous
      if (state.kind === 'snake' && state.snakeSeed != null && !state.result) {
        // A sync response may repeat the initial board. Never rewind a live game.
        if (run.snake) return
        run.snake = playSnake(state, received, receive, (turns, elapsed) => {
          if (active.current !== run || !socket.connected) return
          watch(run, 3800)
          socket.emit('game:snake', state.id, turns, elapsed)
        })
      }
      clearTimeout(run.watchdog)
      if (state.result) run.snake?.stop()
      // The initial board (or matchmaking status) is sent immediately. Measure
      // again every round in case the player switched from Wi-Fi to mobile.
      if (!prev) latency.current = Math.min(500, (received - (run.checking || run.sent)) / 2)
      // Preserve the clock across moves. A delayed packet should not rewind
      // falling objects or the countdown. A snow throw has its own deadline.
      const estimate = received + (state.remaining || 0) - latency.current
      const end =
        run.snake?.end ?? (state.kind === 'snow' || !prev ? estimate : Math.min(prev.end, estimate))
      const snapshot = {
        ...state,
        faces: run.assets.faces,
        pictures: run.assets.pictures,
        giftArt: run.assets.giftArt,
        ...((state.kind === 'snow' || state.kind === 'lights') && { decals: run.images }),
        received,
        latency: run.snake ? 0 : latency.current,
        end,
      }
      // Only a live move can finish its animation. Recovered results go
      // straight to the summary, and a delayed tab never replays effects.
      const live = !!prev && !run.checking && !document.hidden
      if (state.kind === 'match') {
        const advanced = prev && state.turn > prev.turn
        snapshot.silent = !live || (advanced && run.matchCell == null)
        snapshot.matchFx = matchFeedback(prev, snapshot, run.matchCell)
        if (advanced) run.matchCell = null
      }
      if (state.kind === 'lights') {
        snapshot.silent = !live
        snapshot.lightFx = lightFeedback(prev, snapshot)
      }
      if (state.kind === 'memory') {
        snapshot.silent = !live
        snapshot.memoryFx = memoryFeedback(prev, snapshot)
      }
      if (state.kind === 'snake' && state.tick > 0 && !state.result) {
        // The renderer predicts up to two steps. Keep confirmations within
        // that window even on a slow phone, but don't play a stale backlog.
        const contact = end - state.nextRemaining - commitDelay
        snapshot.silent =
          !live || received > contact + 2 * state.interval || (prev.tick === state.tick && prev.silent)
      }
      if (live && state.kind === 'catch' && state.wave > prev.wave && !state.result) {
        snapshot.flavor = run.giftFlavor?.(state)
      }
      const delay = live && state.kind === 'snake' ? contactDelay(snapshot, received) : 0
      const showLast =
        (state.result === 'win' && state.kind !== 'match') ||
        snapshot.matchFx?.final ||
        (snapshot.memoryFx?.first != null && (state.result === 'loss' || state.result === 'timeout')) ||
        (state.kind === 'snow' && (state.result === 'loss' || state.result === 'draw'))
      const outro = live && showLast ? finishTime(snapshot, delay) : 0
      if (outro) {
        const lastFrame = {
          ...snapshot,
          result: undefined,
          finishing: true,
          blocked: state.kind === 'lights' || snapshot.memoryFx?.outcome === 'miss' || snapshot.blocked,
        }
        // The last action has its own sound before the result cue.
        audio.update(prev, lastFrame, delay)
        run.finishView = () => {
          if (active.current !== run) return
          clearTimeout(run.outro)
          audio.update(prev, snapshot)
          active.current = null
          run.images.release()
          update({ ...state, received: performance.now() })
        }
        run.outro = setTimeout(run.finishView, outro)
        update(lastFrame)
        return
      }
      const restored = !live && (state.kind === 'snow' || state.kind === 'catch')
      audio.update(restored ? null : prev, snapshot, delay)
      run.checking = false
      if (state.result) {
        if (state.result === 'busy' || state.result === 'failed') music.leave()
        active.current = null
        run.images.release()
      } else {
        run.previous = snapshot
        if (!run.snake) {
          const short = snapshot.blocked || snapshot.kind === 'snake' || snapshot.kind === 'catch'
          watch(run, short ? 3800 : Math.max(2200, snapshot.end - received + 2200))
        }
      }
      // Results can survive a trip to Rankings. Keep the replay guard timestamp
      // but release the board sprites and the chat sample with the round.
      update(state.result ? { ...state, received } : snapshot)
    }
    function offline() {
      // Even if we were looking at the rules or results, another tab can
      // exhaust the shared cap before this connection comes back.
      updateCount.current++
      lastWallet.current = 0
      setEntries(null)
      setRetryWallet(false)
      const run = active.current
      if (!run) return
      if (run.outro) return run.finishView()
      update({ kind: run.kind, medal: run.medal, result: 'offline', beforeStart: run.sent == null })
      stop()
    }
    function hide() {
      if (!document.hidden) {
        // Practice and tapping a lone emote are local actions. Neither
        // passes through move() to rearm effects after returning.
        const run = active.current
        if (run?.previous?.searching || (run?.kind === 'match' && !run.outro)) syncAudio()
        return
      }
      audio.stop()
      const run = active.current
      if (run) {
        run.quiet = true
        if (run.kind === 'match') run.matchCell = null
      }
    }
    if (!socket) return
    document.addEventListener('visibilitychange', hide)
    socket.on('disconnect', offline).on('game', receive)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      socket.off('game', receive).off('disconnect', offline)
      stop(socket)
    }
  }, [socket, audio, music])

  function leave() {
    if (g?.ranks) {
      restoreRank.current = g.ranks.origin
      update(g.ranks.from)
      return
    }
    stop(socket)
    update(null)
  }

  // Escape and a phone's Back button follow the same path as the arrow
  // from every arcade screen. The modal's own X always closes it.
  const backToGames = useEffectEvent((event) => {
    if (!g || event.detail === 'click' || event.defaultPrevented) return
    event.preventDefault()
    leave()
  })
  useLayoutEffect(() => {
    const dialog = panel.current.closest('.dialog')
    const cancel = (event) => backToGames(event)
    dialog.addEventListener('cancel', cancel)
    return () => dialog.removeEventListener('cancel', cancel)
  }, [])

  function openRecords() {
    stop(socket)
    fromRecords.current = true
    update({ records: true })
  }

  function openRanks(kind) {
    if (active.current) return
    music.leave()
    if (!g) lastKind.current = kind
    update({
      ranks: {
        kind: kind ?? lastKind.current ?? kinds[0],
        medal: g?.medal ?? medal,
        from: g,
        origin: g?.records ? '[data-record="' + kind + '"] button' : '.wg-rank-entry',
      },
    })
  }

  function openGuide(kind) {
    stop(socket)
    update({ kind, guide: true })
  }

  async function play(kind, mode = medal) {
    if (!ready || !socket.connected || active.current) return
    if (mode !== medal) changeMode(mode)
    if (g?.ranks) fromRecords.current = false
    // Keep an in-flight cover only if the active board will show it.
    gallery.interrupt(!pad && goalSpace.matches ? poster(kind) : null)
    const controller = new AbortController()
    const pixels = Math.min(window.innerWidth, window.innerHeight) * window.devicePixelRatio
    const run = {
      kind,
      medal: mode,
      request: ++requestSequence,
      controller,
      images: roundImages(kind, pixels, gallery.localBlobs),
    }
    active.current = run
    if (sound) audio.prepare(kind)
    music.enter(kind, title(kind, t))
    update({ kind, medal: mode, starting: true })
    // A module import cannot be aborted, even after its art has loaded.
    // Time out the whole preparation and ignore a late module on another board.
    const timeout = setTimeout(() => {
      if (active.current !== run) return
      stop(socket)
      update({ kind, medal: mode, result: 'art' })
    }, 25000)
    run.watchdog = timeout
    try {
      const board = prepareRound(kind, catalog, controller.signal, run.images)
      if (kind === 'snow') warmDuelArt(run.images)
      const [assets] = await Promise.all([board, loadBoards()])
      if (kind === 'catch') {
        assets.giftArt = {
          catalog,
          images: run.images,
          messages: gameChat?.current,
          setRoster(resolve) {
            run.giftFlavor = resolve
          },
        }
      }
      run.assets = assets
      controller.signal.throwIfAborted()
      if (active.current !== run) return
      if (!socket.connected) {
        stop(socket)
        update({ kind, medal: mode, result: 'offline', beforeStart: true })
        return
      }
      watch(run, 5600)
      run.sent = performance.now()
      update({ kind, medal: mode, starting: true, sent: true })
      if (kind === 'snake') socket.emit('game:start', kind, run.request, mode, 'local-snake-v1')
      else socket.emit('game:start', kind, run.request, mode)
    } catch {
      if (active.current !== run) return
      stop(socket)
      update({ kind, medal: mode, result: 'art' })
    } finally {
      clearTimeout(timeout)
      controller.abort()
    }
  }

  function move(i, sequence) {
    const run = active.current
    if (!socket.connected || !run?.previous || run.outro || run.previous.id !== g.id) return
    // Direction and lane changes have their own sequence numbers. A packet
    // received between a pointer event and React's commit must not eat them.
    const continuous = g.kind === 'snake' || g.kind === 'catch'
    if (!continuous && run.previous.turn !== g.turn) return
    if (run.previous.blocked || (g.kind === 'snow' && run.previous.target !== g.target)) return
    if (sound && run.quiet && !document.hidden) {
      run.quiet = false
      audio.prepare(run.kind)
    }
    const token = continuous ? sequence : g.turn
    if (run.snake) return run.snake.turn(i, token)
    // Also supports an older server that does not echo the chosen cell.
    if (g.kind === 'match') run.matchCell ??= i
    if (!continuous && !run.checking) watch(run, 3200)
    socket.emit('game:move', g.id, i, token)
    // Duel accepts at most one throw per target, across all input methods.
    if (g.kind === 'snow') audio.play('snowball', { pan: ((i % 3) - 1) * 0.25 })
  }

  function toggleSound() {
    // Muting here affects games only. An explicit unmute opens both gates.
    setChannelEnabled('arcade', !sound)
    if (!enabled) setEnabled(true)
  }

  useLayoutEffect(() => {
    const el = panel.current
    const box = el.closest('.dialog')
    if (!box) return
    box.scrollTop = 0
    if (restoreRank.current) {
      const previous = el.querySelector(restoreRank.current)
      previous?.focus({ preventScroll: true })
      previous?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      restoreRank.current = null
      return
    }
    if (g?.ranks) {
      el.querySelector('.wg-back-button')?.focus({ preventScroll: true })
      return
    }
    if (!g) {
      const last = lastKind.current
      if (fromRecords.current) {
        el.querySelector('.wg-trophies')?.focus({ preventScroll: true })
        fromRecords.current = false
      } else if (last) {
        const target =
          el.querySelector('[data-kind="' + last + '"]:enabled') ?? el.querySelector('.wg-help')
        target?.focus({ preventScroll: true })
      } else if (box === document.activeElement && box.matches(':focus-visible'))
        el.querySelector('.wg-choice:not(:disabled)')?.focus({ preventScroll: true })
    } else {
      if (g.kind) lastKind.current = g.kind
      if (g.result) el.querySelector('.wg-result-buttons button')?.focus({ preventScroll: true })
    }
  }, [g?.kind, g?.result, g?.guide, g?.records, g?.ranks])

  // An arriving balance must not move keyboard focus away from a filter,
  // a ranking, the help button, or an already focused result action.
  useLayoutEffect(() => {
    if (!ready) return
    const el = panel.current
    const box = el.closest('.dialog')
    if (!g && document.activeElement === box && box.matches(':focus-visible'))
      el.querySelector('.wg-choice:enabled')?.focus({ preventScroll: true })
    if (g?.result && (document.activeElement === document.body || document.activeElement === box))
      el.querySelector('.wg-result-buttons button')?.focus({ preventScroll: true })
  }, [ready, g?.result])

  // A swipe can suppress the next native click, so pad buttons respond
  // to touch on pointer-up/down. If that changed the layout, the browser
  // can retarget its delayed click to a lamp, hint or Replay underneath.
  useEffect(() => {
    const dialog = panel.current.closest('.dialog')
    let touch
    const down = (e) => {
      if (!e.isPrimary) return
      touch = e.pointerType === 'touch' ? e.target.closest('button') : null
    }
    const click = (e) => {
      if (!touch || !e.detail) return
      const origin = touch
      touch = null
      if (!origin.contains(e.target)) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    dialog.addEventListener('pointerdown', down, true)
    dialog.addEventListener('click', click, true)
    return () => {
      dialog.removeEventListener('pointerdown', down, true)
      dialog.removeEventListener('click', click, true)
    }
  }, [])

  // N belongs to the hint even during the pause between light boards.
  // Never rely on the order in which the two window listeners were attached.
  const lightKeys = g?.kind === 'lights' && !g.result
  const shortcut = useEffectEvent((e) => {
    if (
      g?.guide ||
      g?.records ||
      g?.ranks ||
      panel.current?.closest('[inert]') ||
      !['KeyG', 'KeyM', 'KeyH', 'KeyN'].includes(e.code) ||
      e.target?.isContentEditable ||
      e.target?.closest?.('input,textarea,select,[role="textbox"]') ||
      e.repeat ||
      e.isComposing ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      (e.code === 'KeyN' ? e.shiftKey !== lightKeys : e.shiftKey) ||
      e.defaultPrevented
    )
      return
    if (e.code === 'KeyH') {
      if (playing && g.kind === 'memory') {
        e.preventDefault()
        inputRef.current?.(16)
      }
      return
    }
    e.preventDefault()
    if (e.code === 'KeyG') togglePad()
    else if (e.code === 'KeyN') music.toggle()
    else toggleSound()
  })
  useEffect(() => {
    const key = (e) => shortcut(e)
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const network = !online ? (
    <Connection {...{ status, socket, t }} />
  ) : ready ? null : retryWallet ? (
    <button
      type="button"
      className="wg-network"
      onClick={() => {
        setRetryWallet(false)
        setQuery((n) => n + 1)
      }}
    >
      <span>
        {t('Лимит неизвестен', 'Limit unavailable')}
        <b>{t('Повторить', 'Retry')}</b>
      </span>
    </button>
  ) : (
    <span className="wg-network" role="status">
      {t('Сверяем лимит…', 'Checking limit…')}
    </span>
  )
  const common = {
    network,
    pad,
    togglePad,
    sound,
    globalMuted: !enabled,
    toggleSound,
    left,
    entries,
    t,
    online: ready,
    play,
    medal,
    openGuide,
    records,
  }
  const board = { g, move, t, pad, left: g?.finishing ? left + g.coins : left, inputRef }
  return (
    <MenuGallery images={gallery} browsing={!g || !!(g.guide || g.records || g.ranks)} panel={panel}>
      <section
        ref={panel}
        className={
          'wg-games' +
          (g ? ' wg-session' : ' wg-menu') +
          (playing ? ' wg-round' : '') +
          (pad ? ' has-pad' : '')
        }
        data-game={g?.kind}
        data-medal={medal || undefined}
        onKeyDownCapture={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          // Rapid presses on the last cell must not start a new round when
          // focus transfers to Replay between the key events.
          if (
            e.repeat ||
            (g?.result &&
              g.received &&
              performance.now() - g.received < 320 &&
              e.target.closest('.wg-result-buttons'))
          )
            e.preventDefault()
        }}
      >
        {!g && <ArcadeMusicButton music={music} t={t} />}
        {!g ? (
          <Lobby
            {...common}
            openRecords={openRecords}
            openRanks={openRanks}
            changeMode={changeMode}
            lastKind={lastKind.current}
          />
        ) : g.ranks ? (
          <>
            <div className="wg-bar">
              <BackButton {...{ t, leave }} back={!!g.ranks.from} />
              <strong>{t('Лидеры', 'Rankings')}</strong>
            </div>
            <Ranks {...{ socket, online, status, lang, t, play, ready, network }} initial={g.ranks} />
          </>
        ) : g.records ? (
          <Records {...{ t, records, leave, tryPrize, online, openRanks }} />
        ) : g.guide ? (
          <Guide {...common} leave={leave} kind={g.kind} />
        ) : (
          <>
            <div className="wg-bar">
              <BackButton t={t} playing={playing && !g.finishing} leave={leave} />
              <strong>{title(g.kind, t)}</strong>
              {g.end != null && !g.result && g.kind !== 'snow' && <Clock g={g} t={t} />}
              <ArcadeMusicButton music={music} t={t} lightKeys={lightKeys} />
              <SoundButton {...{ t, sound, toggleSound }} globalMuted={!enabled} />
              <PadSwitch {...{ pad, togglePad, t }} compact />
            </div>
            <div className="wg-stage" inert={g.finishing || undefined}>
              {playing && !pad && (
                <Goal
                  kind={g.kind}
                  medal={g.medal}
                  value={roundProgress(g)?.value}
                  records={records}
                  t={t}
                />
              )}
              {g.result ? (
                <Result {...{ g, t, network, play, entries, openGuide, openRanks, records, tryPrize }} />
              ) : g.starting ? (
                <div className="wg-center wg-preparing">
                  <Preview width="68" height="68" kind={g.kind} cachedOnly />
                  <div role="status">
                    <strong>{t('Готовим поле…', 'Setting up…')}</strong>
                    <span>
                      {g.sent
                        ? t('Ждём ответ сервера…', 'Waiting for the server…')
                        : t('Таймер ещё не идёт.', 'The clock hasn’t started yet.')}
                    </span>
                  </div>
                  <p>{firstMove(g.kind, t)}</p>
                </div>
              ) : (
                <ArcadeFeedback value={audio.play}>
                  <Round {...board} />
                </ArcadeFeedback>
              )}
            </div>
          </>
        )}
      </section>
    </MenuGallery>
  )
}
