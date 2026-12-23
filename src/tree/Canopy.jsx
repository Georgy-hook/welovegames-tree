import { useCallback, useMemo, useState } from 'react'
import { art, hud } from '../session'
import { attach, leader, seatOnNeedles } from './support'
import { sameTree } from './growth'
import { seatY, topperHeight } from './mounts'
import { backupImage } from './ornamentPictures'
import './canopy.css'

export function useSurface(model) {
  const [sample, capture] = useState(null)
  // During growth the established leader remains attached until a newer
  // measurement is available. Never reuse another tree's map.
  const surface = sameTree(sample?.model, model) ? sample : null
  if (sample && !surface) capture(null)
  return { surface, capture }
}

export function useCanopy(surface, positions, diameter) {
  const mounted = useMemo(
    () =>
      surface?.layout?.positions === positions ? positions : seatOnNeedles(surface, positions, diameter),
    [surface, positions, diameter],
  )
  const locate = useCallback(
    (point) =>
      attach(
        surface,
        point,
        diameter,
        mounted.map((p) => p.point),
      ),
    [surface, mounted, diameter],
  )
  return { mounted, locate }
}

export function Topper({ surface, value, shared, anchor, toggle, reveal, t, expanded }) {
  const base = useMemo(() => leader(surface), [surface])
  const name = shared ? 'community' : value
  const height = Math.min(base.y - 0.002, topperHeight(name) / 100)
  const solidHeight = topperHeight(name)
  const size = height * 125
  const Root = toggle ? 'button' : 'span'
  const label = shared
    ? t('Звезда WELOVEGAMES', 'WELOVEGAMES star')
    : t('Сменить верхушку', 'Change topper')
  const interactive = toggle
    ? {
        ref: anchor,
        type: 'button',
        'aria-haspopup': 'dialog',
        'aria-expanded': expanded,
        'aria-controls': expanded ? 'topper-picker' : undefined,
        'aria-label': label,
        title: label,
        onFocus: (e) => {
          if (e.currentTarget.matches(':focus-visible')) reveal()
        },
        onClick: toggle,
      }
    : {}
  return (
    <Root
      {...interactive}
      className={'winter-star' + (toggle ? ' replace-star' : '')}
      data-top={name}
      style={{
        '--socket-top': 100 - seatY - solidHeight + '%',
        '--socket-width': solidHeight * 1.25 + '%',
        '--socket-height': solidHeight + '%',
        '--anchor-top': (base.y - height) * 100 + '%',
        '--anchor-x': base.x * 100 + '%',
        '--anchor-width': size + '%',
        '--anchor-height': height * 100 + '%',
      }}
    >
      <img
        className="topper-art"
        alt={shared ? label : ''}
        key={name}
        draggable={false}
        {...(shared && backupImage(art('top-community')))}
        src={name === 'gold' ? hud('top-gold') : art('top-' + name)}
      />
    </Root>
  )
}
