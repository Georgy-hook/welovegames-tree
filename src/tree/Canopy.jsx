import { useCallback, useMemo, useState } from 'react'
import { art, hud } from '../session'
import { attach, leader, seatOnNeedles } from './support'
import { sameTree } from './growth'
import { seatY, topperHeight } from './mounts'
import { backupImage } from './ornamentPictures'
import { tapTopper } from './ornament-motion'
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

export function Topper({ surface, value, shared, anchor, toggle, reveal, t, expanded, interactive }) {
  const base = useMemo(() => leader(surface), [surface])
  const name = shared ? 'community' : value
  const height = Math.min(base.y - 0.002, topperHeight(name) / 100)
  const solidHeight = topperHeight(name)
  const size = height * 125
  // Keep the mounted glass target when placement or strand editing starts.
  // Only the static portrait omits interactive and never needs a button.
  const Root = interactive === undefined ? 'span' : 'button'
  const label = toggle
    ? t('Сменить верхушку', 'Change topper')
    : shared
      ? t('Коснуться звезды WELOVEGAMES', 'Tap the WELOVEGAMES star')
      : t('Коснуться верхушки', 'Tap the topper')
  const controls = interactive
    ? {
        ref: anchor,
        type: 'button',
        'aria-haspopup': toggle ? 'dialog' : undefined,
        'aria-expanded': toggle ? expanded : undefined,
        'aria-controls': expanded ? 'topper-picker' : undefined,
        'aria-label': label,
        title: label,
        onFocus: (e) => {
          if (e.currentTarget.matches(':focus-visible')) reveal()
        },
        onClick: (event) => {
          tapTopper(event.currentTarget)
          toggle?.()
        },
      }
    : interactive === false
      ? { inert: true, type: 'button' }
      : {}
  return (
    <Root
      {...controls}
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
        alt=""
        key={name}
        draggable={false}
        {...(shared && backupImage(art('top-community')))}
        src={name === 'gold' ? hud('top-gold') : art('top-' + name)}
      />
    </Root>
  )
}
