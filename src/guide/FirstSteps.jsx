import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { prefs } from '../prefs'
import { discoveryCount, discoveryKeys, hasDiscovery } from '../../shared/discoveries.mjs'
import DuckTip from './DuckTip'
import './entry.css'

const targets = {
  feed: '.actions .emerald',
  decorate: '.actions .azure',
  shared: '.tree-tabs button:last-child',
}
const next = { feed: 'decorate', decorate: 'shared', shared: null }
const albumKey = (id) => 'duck-album-' + id
export function isTreeLink(value) {
  return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
}

function firstStep(me) {
  const saved = prefs.getItem('guide-' + me.id)
  if (saved === '1') return null
  if (Object.hasOwn(targets, saved)) return saved
  if (hasDiscovery(me, 'place') || discoveryCount(me) >= 3) return null
  return hasDiscovery(me, 'feed') ? 'decorate' : 'feed'
}

// Keep the step separate from the server ledger. Reading, skipping and replaying
// a hint must never award an item or repeat the underlying action.
export function useDuckGuide(me, stream, reduced) {
  const [{ invite, requested }] = useState(() => {
    const route = new URLSearchParams(location.search)
    return { invite: route.get('tree')?.toLowerCase(), requested: route.get('guide') === '1' }
  })
  const linked = stream || (isTreeLink(invite) && invite !== me?.id)
  const id = me?.id
  const [current, render] = useState(null)
  const [seen, markSeen] = useState(null)
  const count = discoveryCount(me)
  const complete = count === discoveryKeys.length
  const state = useRef(null)
  useLayoutEffect(() => {
    if (!id || state.current?.id === id) return
    const step = linked ? null : requested ? 'feed' : firstStep(me)
    state.current = { id, step }
    render(state.current)
    markSeen(prefs.getItem(albumKey(id)) === '1' ? id : null)
  }, [id, linked, me, requested])
  useEffect(() => {
    if (!id) return
    const sync = (event) => {
      if (event.key === albumKey(id) && event.newValue === '1') markSeen(id)
      if (event.key !== 'guide-' + id || !state.current?.step) return
      const step = event.newValue
      // Another tab can dismiss or advance an active tour, never reopen one.
      const order = ['feed', 'decorate', 'shared', '1']
      if (order.indexOf(step) <= order.indexOf(state.current.step)) return
      state.current = { id, step: step === '1' ? null : step }
      render(state.current)
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [id])

  const go = useCallback(
    (step, cheerId = null) => {
      if (!id || state.current?.id !== id) return
      state.current = { id, step, cheerId }
      prefs.setItem('guide-' + id, step || '1')
      render(state.current)
    },
    [id],
  )
  const skip = useCallback(() => {
    if (state.current?.step) go(null)
  }, [go])
  const step = current?.id === id ? current?.step : null
  // The bag and the branch picker are transient parts of the same lesson.
  // Don't persist an open dialog, a pending placement or the celebration.
  const decorateGuide = useMemo(() => {
    if (step !== 'feed' && step !== 'decorate') return null
    return {
      skip,
      reduced,
      placed(ornamentId) {
        // A late acknowledgement must not resurrect a skipped or restarted guide.
        if (state.current !== current) return false
        go('shared', ornamentId)
        return true
      },
    }
  }, [step, current, skip, reduced, go])
  useEffect(() => {
    if (!current?.cheerId) return
    const timer = setTimeout(() => {
      if (state.current !== current) return
      state.current = { id: current.id, step: current.step }
      render(state.current)
    }, 2650)
    return () => clearTimeout(timer)
  }, [current])
  function advance(expected) {
    if (expected && state.current?.step === expected) go(next[expected])
  }
  return {
    step,
    decorateGuide,
    cheerId: step === 'shared' ? current.cheerId : null,
    fed: () => advance('feed'),
    next: () => advance(step),
    skip,
    rewardReady: complete && seen !== id && current?.id === id && !stream,
    readAlbum: () => {
      if (!id || !complete) return
      markSeen(id)
      prefs.setItem(albumKey(id), '1')
    },
    replay: () => go('feed'),
  }
}

export function FirstSteps({ guide: { step, next, skip, cheerId }, t, me, world, reduced, freeFood }) {
  useEffect(() => {
    function close(e) {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        e.repeat ||
        e.isComposing ||
        e.target?.closest?.('input, textarea, [contenteditable=true]')
      )
        return
      e.preventDefault()
      skip()
    }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [skip])
  const text =
    step === 'feed'
      ? me.food
        ? t(
            'Я Утя! Подкорми ёлку. Твоя и общая вырастут на 10 см.',
            'Hi, I’m Ducky! Feed your tree. Both trees will grow 10 cm.',
          )
        : freeFood
          ? t(
              'Зажги фонарь за искру и получи подкормку!',
              'Light a lantern with a spark to get plant food!',
            )
          : me.coins >= 25
            ? t(
                'Подкормка стоит 25 монет. У тебя уже хватает!',
                'You have the 25 coins you need for plant food.',
              )
            : t(
                'Нет корма? На него можно заработать в мини-играх.',
                'Out of food? Earn coins for more in a mini-game.',
              )
      : step === 'decorate'
        ? me.items.length
          ? t(
              'Давай украсим ёлку! Нажми «Нарядить».',
              'Let’s give your tree some sparkle! Tap Decorate.',
            )
          : t(
              'Рюкзак пуст. Каждый час можно забрать игрушку в подарок.',
              'Your bag is empty. You can claim a free ornament every hour.',
            )
        : cheerId
          ? t('Ура, игрушка на ветке! Красота!', 'Hooray! Your ornament looks great up there!')
          : world.items?.length
            ? t(
                'На общей ёлке нажми на шарик и узнай, кто его повесил.',
                'Meet the chat tree! Tap an ornament to see who hung it.',
              )
            : t(
                'Отправь копию игрушки на ёлку WELOVEGAMES!',
                'Send a copy of an ornament to the WELOVEGAMES tree!',
              )
  const target =
    step === 'feed' && !me.food && !freeFood && me.coins < 25
      ? '.shortcut.games'
      : step === 'decorate' && !me.items.length
        ? '.shortcut.hourly'
        : targets[step]
  return <DuckTip {...{ t, step, target, text, next, skip, reduced, cheerId }} />
}

export function AlbumLink({ me, t, open }) {
  const total = discoveryKeys.length
  const count = discoveryCount(me)
  return (
    <button
      className="duck-album-link"
      type="button"
      data-duck-album=""
      title={t('Находки Ути', 'Ducky’s finds')}
      aria-label={t('Находки Ути', 'Ducky’s finds') + ' ' + count + '/' + total}
      onClick={() => open('discoveries')}
    >
      <img src="/guide/duck.webp" alt="" />
      <span>{t('Находки', 'Finds')}</span>
      <b>
        {count}/{total}
      </b>
    </button>
  )
}
