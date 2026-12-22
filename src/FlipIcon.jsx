import { useState } from 'react'
import { motionAllowed } from './motion'
import './flip-icon.css'

// Closing is the same action everywhere, including the detached playlist.
// Always keep the red button and its white cross visible.
export function CloseIcon() {
  return <img className="close-icon" alt="" src="/hud/close.webp" draggable={false} />
}

// One request per icon. Each strip has five poses. In the last gamepad
// and gift poses the moving part clears the base, so the two can move
// independently at display refresh rate using the same decoded image.
export function FlipIcon({ name, src, ...props }) {
  const [failed, fail] = useState()
  if (name === failed) return <img alt="" {...props} src={src} />
  const sheet = '/hud/motion/' + name + '.webp'
  const image = { alt: '', src: sheet, draggable: false, onError: () => fail(name) }
  if (name === 'games' || name === 'gift') {
    return (
      <i {...props} className="flip-parts" data-flip={name} aria-hidden="true">
        <img {...image} />
        <img {...image} />
      </i>
    )
  }
  return <img {...props} {...image} data-flip={name} />
}

// The two music buttons play the original five steps out and back, with
// one extra beat at the top. Do not layer a second tap over a running one.
const playerPoses = [0, 1, 2, 3, 4, 4, 3, 2, 1, 0].map((pose) => ({
  objectPosition: pose * 25 + '% 50%',
}))

// A tap gives the same CSS transitions a short head start. Repeated taps
// extend the pose or reverse the return in place, never restart at frame zero.
const presses = new WeakMap()

export function touchIcon(event) {
  if (event.pointerType === 'mouse' || !event.isPrimary) return
  const control = event.target.closest('button, .product')
  if (!control) return
  const target = control.closest('.product') || control
  const action = target.matches('.product') ? target.querySelector('button') : control
  if (
    !action?.matches(':enabled:not([aria-disabled="true"])') ||
    !target.querySelector('[data-flip]') ||
    !motionAllowed()
  )
    return
  if (target.matches('.music-toggle, .music-library')) {
    for (const img of target.querySelectorAll('img[data-flip]')) {
      if (img.getAnimations?.().some((a) => a.id === 'player-tap')) continue
      img.animate?.(playerPoses, { id: 'player-tap', duration: 540, easing: 'steps(9, end)' })
    }
    return
  }
  clearTimeout(presses.get(target))
  target.setAttribute('data-icon-press', '')
  presses.set(
    target,
    setTimeout(
      () => {
        presses.delete(target)
        target.removeAttribute('data-icon-press')
      },
      target.closest('.menu-layout') ? 205 : 165,
    ),
  )
}
