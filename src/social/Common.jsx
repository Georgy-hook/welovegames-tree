import { useState, useEffect, memo, useMemo } from 'react'
import { Silhouette } from '../tree/Tree'
import { growth } from '../tree/growth'
import { Portrait } from '../profile/Identity'

export function Art({ name, size = 27 }) {
  return <img alt="" className="soc-art" width={size} height={size} src={'/art/' + name + '.webp'} />
}

export const Mini = memo(function Mini({ seed, height, species, color, secondary, preview }) {
  const model = useMemo(
    () => growth({ seed, height, species, color, secondary }),
    [seed, height, species, color, secondary],
  )
  return (
    <div className="soc-mini" data-preview={preview} aria-hidden="true">
      <Silhouette model={model} day />
    </div>
  )
})

export function Lookup({ query, search, t, focus = false }) {
  const label = t('Найти по нику', 'Find a player')
  return (
    <label className="soc-search">
      <Art name="find" size={28} />
      <input
        className="field"
        type="search"
        autoFocus={focus}
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        maxLength={40}
        value={query}
        onChange={(e) => search(e.target.value)}
      />
    </label>
  )
}

export function Avatar({ player, t }) {
  return (
    <span className="soc-avatar">
      <Portrait player={player} lazy />
      {player.online && <i role="img" aria-label={t('В сети', 'Online')} />}
    </span>
  )
}

export function Genes({ tree, t }) {
  const species = { fir: t('Пихта', 'Fir'), spruce: t('Ель', 'Spruce'), pine: t('Сосна', 'Pine') }
  const colors = {
    green: t('зелёная', 'green'),
    orange: t('оранжевая', 'orange'),
    violet: t('фиолетовая', 'violet'),
    blue: t('голубая', 'blue'),
  }
  if (t(true, false) === false) {
    const color = colors[tree.color]
    const tone = color[0].toUpperCase() + color.slice(1)
    return (
      <span className="soc-genes">
        {tone}
        {tree.secondary && ' + ' + colors[tree.secondary]} <b>{species[tree.species].toLowerCase()}</b>
      </span>
    )
  }
  return (
    <span className="soc-genes">
      <b>{species[tree.species]}</b> {colors[tree.color]}
      {tree.secondary && <> + {colors[tree.secondary]}</>}
    </span>
  )
}

// Use the same server clock as the hourly reward. Only the visible countdown
// needs one update per second. Parent views wake at the next state transition.
export function useServerTime(offset, deadlines) {
  const [, wake] = useState(0)
  const now = Date.now() + offset
  const next = Math.min(...deadlines.filter((time) => time > now))
  useEffect(() => {
    if (!Number.isFinite(next)) return
    const id = setTimeout(() => wake((n) => n + 1), Math.max(1, next - offset - Date.now()))
    return () => clearTimeout(id)
  }, [next, offset])
  return now
}

export function Timer({ until, offset }) {
  const [, wake] = useState(0)
  const left = Math.max(0, Math.ceil((until - Date.now() - offset) / 1000))
  useEffect(() => {
    if (!left) return
    const id = setInterval(() => wake((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [until, offset, left > 0])
  const parts = [Math.floor(left / 60) % 60, left % 60]
  if (left >= 3600) parts.unshift(Math.floor(left / 3600))
  return parts.map((n) => String(n).padStart(2, '0')).join(':')
}
