import React, { useEffect, useState } from 'react'
import { HOURLY_COINS } from '../shared/draw.mjs'
import { hud, clock } from './session'
import { FlipIcon } from './FlipIcon'

// A hidden tab or a page in the back-forward cache can miss a whole hour.
// On resume, read the current time and only schedule the next visible change.
function watchClock(update) {
  let timer
  function sync() {
    clearTimeout(timer)
    if (document.hidden) return
    const delay = update(Date.now())
    if (delay > 0) timer = setTimeout(sync, delay)
  }
  sync()
  document.addEventListener('visibilitychange', sync)
  window.addEventListener('pageshow', sync)
  window.addEventListener('focus', sync)
  return () => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', sync)
    window.removeEventListener('pageshow', sync)
    window.removeEventListener('focus', sync)
  }
}

export function useClock(due) {
  const [now, tick] = useState(Date.now)
  useEffect(
    () =>
      watchClock((time) => {
        tick(time)
        if (due === undefined) return 60000 - (time % 60000) + 5
        if (due > time) return ((due - time - 1) % 1000) + 2
      }),
    [due],
  )
  return now
}

// Only visible countdowns need a tick every second. A badge can sleep until
// the first deadline, then pick the next one from the latest server state.
export function useServerTime(offset = 0, deadlines) {
  const [, wake] = useState(0)
  const now = Date.now() + offset
  const next = Math.min(...deadlines.filter((time) => time > now))
  useEffect(() => {
    if (!Number.isFinite(next)) return
    return watchClock((time) => {
      const left = next - offset - time
      if (left > 0) return left + 1
      wake((n) => n + 1)
    })
  }, [next, offset])
  return now
}

export function ShopButton({ ctx, preload }) {
  const { me, clockOffset, status, t, open } = ctx
  const { coinsAt = 0, lotteryAt = 0 } = me
  const now = useServerTime(clockOffset, [coinsAt, lotteryAt])
  const coins = status === 'online' && coinsAt <= now
  const ticket = status === 'online' && lotteryAt <= now
  const count = Number(coins) + Number(ticket)
  const hint =
    coins && ticket
      ? t(
          `Заберите ${HOURLY_COINS} монет и откройте бесплатный лотерейный билет`,
          `Claim ${HOURLY_COINS} coins and open a free lottery ticket`,
        )
      : coins
        ? t(`Заберите ${HOURLY_COINS} монет бесплатно`, `Claim ${HOURLY_COINS} free coins`)
        : ticket
          ? t('Откройте бесплатный лотерейный билет', 'Open a free lottery ticket')
          : undefined
  const label = t('Магазин', 'Shop')
  return (
    <button
      className="btn market"
      onPointerEnter={preload}
      onFocus={preload}
      onClick={() => open('shop')}
      aria-label={label}
      aria-description={hint}
      title={hint}
    >
      <FlipIcon name="shop" src={hud('shop')} />
      <span>{label}</span>
      {count > 0 && (
        <b
          key={count}
          className="shop-reward-badge"
          data-ready={coins && ticket ? 'both' : coins ? 'coins' : 'lottery'}
          aria-hidden="true"
        >
          {count}
        </b>
      )}
    </button>
  )
}

export function RetryButton({ due, retry, t }) {
  const now = useClock(due)
  return (
    <button className="btn" onClick={retry} disabled={now < due}>
      {now < due
        ? t('Повторить через ', 'Retry in ') + clock(due - now)
        : t('Повторить подключение', 'Reconnect')}
    </button>
  )
}

export function Hourly({ due, gift, waiting, notify, t }) {
  const now = useClock(due)
  const ready = now >= due
  const label = ready ? t('Забрать', 'Claim') : clock(due - now)
  function claim() {
    const remaining = due - Date.now()
    if (remaining <= 0) gift()
    else notify(t('Следующий подарок через ', 'Next gift in ') + clock(remaining))
  }
  return (
    <button
      className={'shortcut hourly ' + (ready ? 'ready' : '')}
      onClick={claim}
      disabled={waiting}
      aria-label={label + ' · ' + t('Часовой подарок', 'Hourly gift')}
    >
      <FlipIcon name="gift" src={hud('gift')} />
      <span>{label}</span>
      {ready && <b className="badge">!</b>}
    </button>
  )
}

export const LocalTime = React.memo(function LocalTime({ lang, now, selected }) {
  const { time, today, label, stamp } = React.useMemo(() => {
    const date = new Date(now)
    const time = date.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    const today = date.toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'short' })
    const label = date.toLocaleDateString(lang, { dateStyle: 'full' }) + ', ' + time
    return {
      time,
      today: today[0].toLocaleUpperCase(lang) + today.slice(1),
      label,
      stamp: date.toISOString(),
    }
  }, [lang, now])
  return (
    <div className="time-value" data-manual={selected !== null || undefined}>
      {selected !== null && <strong>{selected}</strong>}
      <time className="date" dateTime={stamp} title={label} aria-label={label}>
        {selected !== null && (lang === 'ru' ? 'Сейчас ' : 'Now ')}
        <b>{time}</b>
        {selected === null && <span>{today}</span>}
      </time>
    </div>
  )
})
