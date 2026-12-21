import { useState, useEffect, memo, useMemo } from 'react'
import { Silhouette } from '../tree/Tree'
import { growth } from '../tree/growth'

export function Art({ name, size = 27 }) {
  return <img alt="" className="soc-art" width={size} height={size} src={'/art/' + name + '.webp'} />
}

export const Mini = memo(function Mini({ seed, height, species, color, secondary }) {
  const model = useMemo(
    () => growth({ seed, height, species, color, secondary }),
    [seed, height, species, color, secondary],
  )
  return (
    <div className="soc-mini" aria-hidden="true">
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
  const fallback = '/art/avatar.webp'
  return (
    <span className="soc-avatar">
      <img
        alt=""
        loading="lazy"
        src={player.avatar || fallback}
        onError={(e) => {
          if (e.currentTarget.getAttribute('src') !== fallback) e.currentTarget.src = fallback
        }}
      />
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

export function Timer({ until }) {
  const [now, setNow] = useState(Date.now)
  const left = Math.max(0, Math.ceil((until - now) / 1000))
  useEffect(() => {
    if (!left) return
    const id = setTimeout(() => setNow(Date.now()), 1000)
    return () => clearTimeout(id)
  }, [left, now])
  const parts = [Math.floor(left / 60) % 60, left % 60]
  if (left >= 3600) parts.unshift(Math.floor(left / 3600))
  return parts.map((n) => String(n).padStart(2, '0')).join(':')
}
