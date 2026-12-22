import { useState } from 'react'
import { motionAllowed } from './motion'
import './flip-icon.css'

// A five-pose strip is a single download. Preserve the original artwork as
// the fallback for a missing asset (for example during a rolling update).
export function FlipIcon({ name, src, ...props }) {
  const [failed, fail] = useState()
  if (name === failed) return <img alt="" {...props} src={src} />
  return (
    <img
      alt=""
      {...props}
      data-flip={name}
      src={'/hud/motion/' + name + '.webp'}
      draggable={false}
      onError={() => fail(name)}
    />
  )
}

// Touch has no hover or keyboard focus. Let even a brief tap complete one
// stroke without delaying clicks, capturing the pointer or hijacking scroll.
const poses = [0, 1, 2, 3, 4, 4, 3, 2, 1, 0].map((pose) => ({
  objectPosition: pose * 25 + '% 50%',
}))

export function touchIcon(event) {
  if (event.pointerType === 'mouse' || !event.isPrimary || !motionAllowed()) return
  const control = event.target.closest('button, .search-toys, .product')
  if (!control || control.matches(':disabled,[aria-disabled="true"]')) return
  for (const img of (control.closest('.product') || control).querySelectorAll('img[data-flip]')) {
    img.animate?.(poses, { duration: 540, easing: 'steps(9, end)' })
  }
}
