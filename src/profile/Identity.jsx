import React from 'react'
import { byId } from '../../shared/cosmetics.mjs'
import { FlipIcon } from '../FlipIcon'
import './identity.css'

const fox = '/hud/avatar.webp'

export const labelOf = (item, t) => t(item.ru, item.en)

export function Portrait({ player, lazy = false, interactive = false }) {
  const { portrait, frame } = player.style || {}
  const ring = byId.get(frame)
  const src = byId.get(portrait)?.image || player.avatar || fox
  return (
    <span className={'look-portrait' + (ring ? ' is-framed' : '')} aria-hidden="true">
      {interactive && src === fox ? (
        <FlipIcon className="look-photo" name="avatar" src={fox} />
      ) : (
        <img
          className="look-photo"
          alt=""
          draggable="false"
          loading={lazy ? 'lazy' : 'eager'}
          src={src}
          onError={(e) => {
            if (e.currentTarget.getAttribute('src') !== fox) e.currentTarget.src = fox
          }}
        />
      )}
      {ring && (
        <img
          className="look-ring"
          loading={lazy ? 'lazy' : 'eager'}
          draggable="false"
          src={ring.image}
          alt=""
        />
      )}
    </span>
  )
}

export function StyledName({ player, t }) {
  const { ink, badge } = player.style || {}
  const color = byId.get(ink)
  const pin = byId.get(badge)
  return (
    <span
      className="look-name"
      style={color ? { '--look-dark': color.night, '--look-light': color.day } : undefined}
    >
      <bdi>{player.name}</bdi>
      {pin && <img src={pin.image} className="look-badge" title={labelOf(pin, t)} alt="" />}
    </span>
  )
}

export function IdentityCard({ player, t, fallbackBanner }) {
  const { banner, title, ink, badge, portrait, frame } = player.style || {}
  const scene = byId.get(banner)
  const subtitle = byId.get(title)
  return (
    <div className="look-card" data-banner={banner || ''}>
      <img
        key={banner}
        draggable="false"
        alt=""
        className="look-scene"
        src={scene?.image || fallbackBanner || '/art/night.webp'}
      />
      <div className="look-face" key={[portrait, frame].join(':')}>
        <Portrait player={player} />
      </div>
      <div className="look-sign" key={[ink, badge, title].join(':')}>
        <StyledName player={player} t={t} />
        {subtitle && <span className="look-title">{labelOf(subtitle, t)}</span>}
      </div>
    </div>
  )
}
