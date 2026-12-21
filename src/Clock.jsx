import React, { useEffect, useState } from 'react'
import { art, clock } from './session'

export function Hourly({ due, gift, waiting, notify, t }) {
  const [now, tick] = useState(Date.now)
  const ready = now >= due
  useEffect(() => {
    if (ready) return
    tick(Date.now())
    const id = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(id)
  }, [due, ready])
  const left = clock(due - now)
  return (
    <button
      className={'shortcut hourly ' + (ready ? 'ready' : '')}
      onClick={() => (ready ? gift() : notify(t('Следующий подарок через ', 'Next gift in ') + left))}
      disabled={waiting}
      aria-label={t('Часовой подарок', 'Hourly gift')}
    >
      <img alt="" src={art('gift')} />
      <span>{ready ? t('Забрать', 'Claim') : left}</span>
      {ready && <b className="badge">!</b>}
    </button>
  )
}

export function LocalTime({ lang, day }) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    const id = setTimeout(() => tick(Date.now()), 60000 - (now % 60000) + 10)
    return () => clearTimeout(id)
  }, [now])
  const date = new Date(now)
  return (
    <time className="date glass" dateTime={date.toISOString()}>
      <img src={art(day ? 'sun' : 'moon')} alt="" />
      <span>{date.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
      <i />
      {date.toLocaleDateString(lang, { day: 'numeric', month: 'short' })}
    </time>
  )
}
