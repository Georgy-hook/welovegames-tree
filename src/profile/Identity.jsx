import React from 'react'
import { byId } from '../../shared/cosmetics.mjs'
import { FlipIcon } from '../FlipIcon'
import { motionAllowed } from '../motion.js'
import TwitchMark from './TwitchMark'
import './identity.css'
import './identity-motion.css'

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

export function StyledName({ player, t, profile = false }) {
  const { ink, badge } = player.style || {}
  const color = byId.get(ink)
  const pin = byId.get(badge)
  return (
    <span
      className="look-name"
      style={color ? { '--look-dark': color.night, '--look-light': color.day } : undefined}
    >
      {profile && !!player.twitch && (
        <span className="look-twitch" role="img" aria-label={t('Twitch привязан', 'Twitch linked')}>
          <TwitchMark />
        </span>
      )}
      <bdi title={profile ? player.name : undefined}>{player.name}</bdi>
      {pin && <img src={pin.image} className="look-badge" title={labelOf(pin, t)} alt="" />}
    </span>
  )
}

// Use negative delays so each preview opens with snow already in flight.
const snowDelays = [-3.6, -1.1, -6.4, -2.7, -5.8, -0.5, -4.4, -7, -3.2, -1.8, -5.2, -2.1]

function greet(event) {
  if (!event.isPrimary || !motionAllowed()) return
  const sign = event.currentTarget.querySelector('.look-sign')
  if (sign) sign.dataset.greeting = ''
}

function finishGreeting(event) {
  if (event.target === event.currentTarget) delete event.currentTarget.dataset.greeting
}

export function IdentityCard({ player, t, fallbackBanner, profile = false }) {
  const { banner, title, ink, badge, portrait, frame } = player.style || {}
  const scene = byId.get(banner)
  const subtitle = byId.get(title)
  return (
    <div
      className="look-card"
      data-banner={banner || ''}
      data-profile={profile || undefined}
      onPointerEnter={profile ? greet : undefined}
      onPointerDown={profile ? greet : undefined}
    >
      <img
        key={banner}
        draggable="false"
        alt=""
        className="look-scene"
        src={scene?.image || fallbackBanner || '/art/night.webp'}
      />
      {profile && (
        <span className="look-snow" aria-hidden="true">
          {snowDelays.map((delay) => (
            <i key={delay} style={{ animationDelay: delay + 's' }} />
          ))}
        </span>
      )}
      <div className="look-face" key={[portrait, frame].join(':')}>
        <Portrait player={player} />
      </div>
      <div
        className="look-sign"
        key={[ink, badge, title].join(':')}
        onAnimationEnd={profile ? finishGreeting : undefined}
      >
        <StyledName player={player} t={t} profile={profile} />
        {subtitle && <span className="look-title">{labelOf(subtitle, t)}</span>}
      </div>
    </div>
  )
}
