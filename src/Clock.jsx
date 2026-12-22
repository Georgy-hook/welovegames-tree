import React, { useEffect, useState } from 'react'
import { hud, clock } from './session'

// Timers are throttled in hidden tabs and suspended in the bfcache. Re-read
// the clock on resume and schedule the next visible boundary, avoiding drift.
export function useClock(due) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    let timer
    function sync() {
      clearTimeout(timer)
      if (document.hidden) return
      const time = Date.now()
      tick(time)
      if (due === undefined) timer = setTimeout(sync, 60000 - (time % 60000) + 5)
      else if (due > time) timer = setTimeout(sync, ((due - time - 1) % 1000) + 2)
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
  }, [due])
  return now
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
      <img alt="" src={hud('gift')} />
      <span>{label}</span>
      {ready && <b className="badge">!</b>}
    </button>
  )
}

export function LocalTime({ lang, day }) {
  const date = new Date(useClock())
  return (
    <time className="date glass" dateTime={date.toISOString()}>
      <img key={String(day)} src={hud(day ? 'sun' : 'moon')} alt="" />
      <span>
        {date.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}
      </span>
      <i />
      {date.toLocaleDateString(lang, { day: 'numeric', month: 'short' })}
    </time>
  )
}
