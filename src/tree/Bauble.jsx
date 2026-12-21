import { useState } from 'react'
import { shapes } from '../../shared/baubles.mjs'
import { art, hud } from '../session'
import './bauble.css'

export const glass = (key) => art('baubles/' + key)
export const shapeNames = {
  classic: ['Оригинал', 'Original'],
  round: ['Рубин', 'Ruby'],
  drop: ['Капля', 'Teardrop'],
  facet: ['Изумруд', 'Emerald'],
  star: ['Звезда', 'Star'],
  heart: ['Сердце', 'Heart'],
  violet: ['Аметист', 'Amethyst'],
}

function Face({ entry }) {
  const [retry, fail] = useState(0)
  const source = entry?.image
  const still = entry?.staticImage || source?.replace('/animated/', '/static/')
  if (!source || retry >= 2)
    return <img alt="" className="bauble-face" draggable={false} src={art('toy1')} />
  return (
    <img
      className="bauble-face"
      draggable={false}
      alt=""
      src={retry ? still : source}
      onError={() => fail(!retry && still !== source ? 1 : 2)}
    />
  )
}

export function Bauble({ entry, shape = 'classic', size }) {
  const style = shapes.includes(shape) ? shape : 'classic'
  const framed = style !== 'classic'
  const ring = !framed && entry?.key?.startsWith('twitch_') && entry.image !== art('toy1')
  // Gingerbread, candy cane and penguin have no eyelet in their artwork.
  const bare = !framed && ['toy4', 'toy6', 'toy7'].includes(entry?.key)
  return (
    <span
      aria-hidden="true"
      className={'bauble bauble-' + style + (bare ? ' bauble-bare' : ring ? ' bauble-emote' : '')}
      style={size ? { width: size, height: size } : undefined}
    >
      {framed && <img className="bauble-glass" draggable={false} alt="" src={glass(style)} />}
      <Face key={entry?.image} entry={entry} />
      {ring && <img className="bauble-ring" alt="" draggable={false} src={hud('hanger')} />}
    </span>
  )
}
