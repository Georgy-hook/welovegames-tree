import { createContext, memo, useContext, useEffect, useState } from 'react'
import {
  Backpack,
  Gamepad2,
  Gift,
  Heart,
  House,
  ListMusic,
  Menu,
  MessageCircle,
  Moon,
  Pause,
  Play,
  SkipForward,
  Sprout,
  Store,
  Sun,
  Trophy,
  UserRound,
  X,
} from 'lucide-react'
import { iconPose } from './iconPose'
import { motionAllowed } from './motion'
import './flip-icon.css'

// Keep the main controls recognisable while a sheet is loading, even if
// the original drawing is offline. Reuse Lucide without extra requests.
const hints = {
  menu: Menu,
  play: Play,
  pause: Pause,
  next: SkipForward,
  list: ListMusic,
  shop: Store,
  avatar: UserRound,
  chat: MessageCircle,
  moon: Moon,
  sun: Sun,
  games: Gamepad2,
  joystick: Gamepad2,
  cup: Trophy,
  bag: Backpack,
  gift: Gift,
  food: Sprout,
  'heart-toy': Heart,
  home: House,
  profile: UserRound,
}
// CSS hides these in the compact layout. Let the browser request them
// when they first become visible, e.g. after a change of orientation.
const collapsible = new Set(['my-tree', 'forest', 'next', 'frame'])

// On a warm cache the image is often ready at commit, but its load event
// arrives after the next paint. Don't flash a substitute on each play/pause.
const showCached = (show) => (img) => {
  if (img?.complete && img.naturalWidth && img.currentSrc === img.src) show()
}

export function CloseIcon() {
  const [ready, setReady] = useState(false)
  const reveal = () => setReady(true)
  return (
    <>
      {!ready && <X className="icon-hint" aria-hidden="true" />}
      <img
        className="close-icon"
        alt=""
        src="/hud/close.webp"
        data-icon-pending={!ready || undefined}
        ref={ready ? undefined : showCached(reveal)}
        onLoad={reveal}
        fetchPriority="high"
        draggable={false}
      />
    </>
  )
}

export const StillIcons = createContext(false)
// Only the covered HUD opts in. Controls inside the dialog load normally.
export const PausedIcons = createContext(false)

// A live update to a tree, score or chat doesn't change an icon.
export const FlipIcon = memo(function FlipIcon({ name, src, ...props }) {
  const reduced = useContext(StillIcons)
  const paused = useContext(PausedIcons)
  const split = iconPose(name) === 4
  const [painted, setPainted] = useState()
  const pending = painted?.name !== name
  // Keep the full sheet when motion is turned off mid-session. The two
  // split icons only need their open cell, even when animated.
  const [canUsePose, setCanUsePose] = useState(import.meta.env.PROD && (reduced || split))
  const [keepPose, setKeepPose] = useState()
  const [failed, fail] = useState()
  useEffect(() => {
    if (!failed && !keepPose) return
    const retry = () => {
      fail(undefined)
      setKeepPose(undefined)
    }
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [failed, keepPose])
  const original = name === failed
  const still = canUsePose && (reduced || split || keepPose === name)
  const upgrading = canUsePose && !still
  const requested = original ? src : (still ? '/hud/still/' : '/hud/motion/') + name + '.webp'
  // Low priority alone still competes for connections. Release unfinished
  // requests on both halves of a split icon, keeping the button, its size,
  // and either the loaded artwork or the existing accessible fallback.
  const source = paused ? (pending ? undefined : painted.src) : requested
  function reveal() {
    if (!source || paused) return
    if (pending || painted.src !== source) setPainted({ name, src: source })
    // A user can enable motion offline. Keep the existing pose until the
    // sheet actually loads, then reuse it for both motion preferences.
    if (!original && upgrading) setCanUsePose(false)
  }
  const image = {
    alt: '',
    src: source,
    draggable: false,
    // Both layers of a split image use the same file. Wait for the bottom
    // rows as well: some browsers paint strips of a WebP before load.
    'data-icon-pending': pending || undefined,
    loading: collapsible.has(name) ? 'lazy' : undefined,
    // Above-the-fold images otherwise inherit high priority and can hold
    // all six HTTP/1 connections ahead of an explicitly selected activity.
    fetchPriority: name === 'menu' ? 'auto' : 'low',
    ref: pending ? showCached(reveal) : undefined,
    onLoad: reveal,
    onError() {
      if (paused) return
      if (original) setPainted(undefined)
      else if (upgrading) setKeepPose(name)
      else if (still && keepPose !== name) setCanUsePose(false)
      else fail(name)
    },
  }
  const Hint = pending && hints[name]
  return (
    <>
      {Hint && <Hint className="icon-hint" aria-hidden="true" />}
      {split && !original ? (
        <i {...props} className="flip-parts" data-flip={name} aria-hidden="true">
          <img {...image} />
          <img {...image} />
        </i>
      ) : (
        <img {...props} {...image} data-flip={original ? undefined : name} />
      )}
    </>
  )
})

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
  // Give even a short tap a beat in the final pose before settling back.
  const hold = target.closest('.menu-layout')
    ? 270
    : target.closest('.shortcut, .actions, .chat-button, .square, .market, .tree-tabs')
      ? 230
      : 165
  presses.set(
    target,
    setTimeout(() => {
      presses.delete(target)
      target.removeAttribute('data-icon-press')
    }, hold),
  )
}
