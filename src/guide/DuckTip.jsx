import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { readyImage } from '../readyImages'
import './duck-tip.css'

const portrait = '/guide/duck.webp'
const cheer = '/guide/cheer.webp'
const steps = ['feed', 'decorate', 'shared']

// The two panels have separate lifetimes. Start decoding at the branch,
// then keep Ducky's normal face until the new artwork is ready to paint.
let cheerArt
function usePortrait(branch, cheerId) {
  const [ready, show] = useState(false)
  useEffect(() => {
    if (!branch && !cheerId) return
    cheerArt ??= readyImage(cheer, undefined, 'low').catch(() => {
      cheerArt = undefined
      return null
    })
    if (!cheerId) return
    let live = true
    cheerArt.then((image) => {
      if (live && image) show(true)
    })
    return () => {
      live = false
    }
  }, [branch, cheerId])
  return cheerId && ready ? cheer : portrait
}

const clamp = (n, min, max) => Math.max(min, Math.min(max, n))

// Aim at a free part of an edge. Reserve the tail's full travel as well:
// the growth meter often covers the middle of the two lower buttons.
function aim(anchor, screen, obstacles) {
  const size = clamp(screen.width * 0.05, 30, 47)
  let best = Infinity
  let result
  for (const [dx, dy, angle] of [
    [0, 1, 90],
    [0, -1, -90],
    [1, 0, 0],
    [-1, 0, 180],
  ]) {
    for (const length of [size, 26, 21, 17, 14]) {
      const gap = length < 25 ? 2 : 5
      for (const f of [0.5, 0.3, 0.7, 0.16, 0.84, 0.09, 0.91]) {
        const x = anchor.left + anchor.width * (dx ? (1 - dx) / 2 : f) - dx * (gap + length / 2)
        const y = anchor.top + anchor.height * (dy ? (1 - dy) / 2 : f) - dy * (gap + length / 2)
        const w = length * (dx ? 0.5 : 0.33)
        const h = length * (dy ? 0.5 : 0.33)
        const travel = length / 10
        const r = {
          left: x - w - Math.max(0, dx * travel),
          right: x + w - Math.min(0, dx * travel),
          top: y - h - Math.max(0, dy * travel),
          bottom: y + h - Math.min(0, dy * travel),
        }
        let cost = size - length + Math.abs(f - 0.5) * 13 + Math.abs(dx) * 3
        if (
          r.left < screen.left + 2 ||
          r.right > screen.right - 2 ||
          r.top < screen.top + 2 ||
          r.bottom > screen.bottom - 2
        )
          cost += 1e5
        for (const { r: b, weight } of obstacles) {
          if (
            r.right > b.left - 1 &&
            r.left < b.right + 1 &&
            r.bottom > b.top - 1 &&
            r.top < b.bottom + 1
          )
            cost += weight
        }
        if (cost < best) {
          best = cost
          result = { x, y, angle, length, r }
        }
      }
    }
  }
  return result
}

// The controls live in screen space, independent of snow, zoom and pan.
// Score the gaps between them first, then prefer a clear view of the sapling.
function position(tip, button) {
  const host = tip.parentElement
  if (!host || !button.isConnected) return
  const screen = host.getBoundingClientRect()
  const header = host.querySelector(':scope > .top')?.getBoundingClientRect()
  const view = host.querySelector(':scope > .view').getBoundingClientRect()
  const { width, height } = tip.getBoundingClientRect()
  const branch = tip.hasAttribute('data-duck-branch')
  if (branch && getComputedStyle(tip).position !== 'absolute') {
    tip.style.removeProperty('left')
    tip.style.removeProperty('top')
    return
  }
  const anchor = button.getBoundingClientRect()
  const left = view.left + 4
  const right = (header?.right ?? screen.right) - width - 4
  const top = view.top + 3
  // Placing hides the growth meter. A narrow or zoomed view can now
  // borrow the space above the shape buttons to keep a hook in reach.
  const toolbar = branch && host.querySelector(':scope > .place-help')
  const bottom = (toolbar ? toolbar.getBoundingClientRect().top - 4 : view.bottom) - height - 3
  const cx = (anchor.left + anchor.right - width) / 2
  const cy = branch ? top : clamp((anchor.top + anchor.bottom - height) / 2, top, bottom)
  const xs = [cx, left, right]
  const ys = [cy, top, bottom]
  const obstacles = []
  const avoid = [
    ['.chat-dock, .hourly, .parade-remote, .growth, .rail .shortcut', 500],
    ['.time-open, .time-case, .time-skies', 500],
    ['.toast:not(.sr-only), .stage-banner', 24],
    ['.gramophone', 12],
    ['.clearing-open', 12],
    ['.plant', 6],
    ['.winter-star', 500],
  ]
  if (branch) {
    avoid.push(['.chat-button', 500], ['.shape-picker, .hanging.preview, .duck-perch-arrow', 3000])
  }
  if (tip.dataset.duckCheer)
    avoid.push(['[data-ornament="' + CSS.escape(tip.dataset.duckCheer) + '"]', 3000])
  for (const [selector, weight] of avoid) {
    for (const el of host.querySelectorAll(selector)) {
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) continue
      obstacles.push({ r, weight })
      xs.push(r.left - width - 7, r.right + 7)
      ys.push(r.top - height - 7, r.bottom + 7)
    }
  }
  // Inside the picker the arrow belongs to the moving ornament itself.
  let arrow
  if (!branch) {
    const controls = host.querySelectorAll('.top button, .top .brand, .actions button, .chat-button')
    const guards = [...obstacles]
    for (const el of controls) {
      const r = el.getBoundingClientRect()
      if (r.width && r.height) guards.push({ r, weight: 500 })
    }
    // On a very short screen leave room for both the bubble and the meter.
    // Prefer an exposed end of the tab when the middle would cover the text.
    if (view.height < height + 48 || (anchor.bottom <= view.top && view.height < height * 4)) {
      guards.push({
        r: { left: left + 10, right: right + width - 10, top, bottom: top + height },
        weight: 67,
      })
    }
    arrow = aim(anchor, screen, guards)
    obstacles.push({ r: arrow.r, weight: 320 })
    xs.push(arrow.r.left - width - 7, arrow.r.right + 7)
    ys.push(arrow.r.top - height - 7, arrow.r.bottom + 7)
  }
  let best = Infinity
  let x, y
  for (const px of xs) {
    const a = clamp(px, left, right)
    for (const py of ys) {
      const b = clamp(py, top, bottom)
      let cost = Math.abs(cx - a) + Math.abs(cy - b)
      for (const { r, weight } of obstacles) {
        const w = Math.min(r.right + 4, a + width) - Math.max(r.left - 4, a)
        const h = Math.min(r.bottom + 4, b + height) - Math.max(r.top - 4, b)
        if (w > 0 && h > 0) cost += (weight * w * h) / 48
      }
      if (cost < best) {
        best = cost
        x = a
        y = b
      }
    }
  }
  tip.style.left = Math.round(x - screen.left) + 'px'
  tip.style.top = Math.round(y - screen.top) + 'px'
  if (branch)
    return [y - screen.top, screen.right - x - width, screen.bottom - y - height, x - screen.left]
  tip.style.setProperty('--aim-x', arrow.x - Math.round(x) + 'px')
  tip.style.setProperty('--aim-y', arrow.y - Math.round(y) + 'px')
  tip.style.setProperty('--aim-angle', arrow.angle + 'deg')
  tip.style.setProperty('--aim-max', arrow.length + 'px')
}

export default function DuckTip({ t, step, target, text, next, skip, reduced, cheerId }) {
  const box = useRef(null)
  const description = useId()
  const branch = step === 'branch'
  const index = steps.indexOf(step) + 1
  const face = usePortrait(branch, cheerId)
  useLayoutEffect(() => {
    const tip = box.current
    const host = tip.parentElement
    const button = host.querySelector(target)
    if (!button) return
    const previous = button.getAttribute('aria-describedby')
    button.setAttribute('aria-describedby', [previous, description].filter(Boolean).join(' '))
    if (!branch) button.dataset.duckTarget = step
    let crossing, margin
    const place = () => {
      const insets = position(tip, button)
      if (!insets) return
      // Only move the speech bubble if a hook or its pointer enters it.
      // No DOM measurements in the mouse, camera or animation handlers.
      const bounds = insets.map((n) => 2 - Math.round(n) + 'px').join(' ')
      if (bounds === margin) return
      margin = bounds
      crossing?.disconnect()
      crossing = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) place()
        },
        { root: host, rootMargin: bounds },
      )
      for (const el of host.querySelectorAll('.hanging.preview, .duck-perch-arrow')) crossing.observe(el)
    }
    const resize = new ResizeObserver(place)
    if (!branch) resize.observe(button)
    for (const el of [
      tip,
      host,
      ...host.querySelectorAll(':scope > .view, :scope > .chat-dock, :scope > .place-help'),
    ])
      resize.observe(el)
    // Keep availability checks off the tree's animation path.
    const dock = new MutationObserver((changes) => {
      for (const { addedNodes, removedNodes } of changes) {
        for (const node of [...addedNodes, ...removedNodes]) {
          if (!node.matches?.('.chat-dock, .parade-remote, .stage-banner, .shape-picker')) continue
          if (node.isConnected) resize.observe(node)
          else resize.unobserve(node)
          place()
          return
        }
      }
    })
    dock.observe(host, { childList: true })
    const picker = branch && host.querySelector('.place-help')
    if (picker) dock.observe(picker, { childList: true })
    const settle = (e) => {
      if (e.target.matches('.tree-tabs, .chat-dock, .hourly, .actions .gamebtn')) place()
    }
    host.addEventListener('animationend', settle)
    place()
    return () => {
      host.removeEventListener('animationend', settle)
      dock.disconnect()
      crossing?.disconnect()
      resize.disconnect()
      if (!branch) delete button.dataset.duckTarget
      if (previous) button.setAttribute('aria-describedby', previous)
      else button.removeAttribute('aria-describedby')
    }
  }, [target, step, description, branch, cheerId])
  function finish(callback) {
    // A keyboard user's focus should return to a playable control after
    // dismissal, never jump away from chat when the duck first appears.
    const tip = box.current
    if (tip.contains(document.activeElement))
      tip.parentElement.querySelector(target)?.focus({ preventScroll: true })
    callback()
  }
  return (
    <aside
      ref={box}
      className="duck-tip"
      data-duck-tip={branch ? undefined : step}
      data-duck-branch={branch || undefined}
      data-duck-cheer={cheerId || undefined}
      data-still={reduced || undefined}
      aria-label={t('Подсказка от Ути', 'Ducky’s tip')}
    >
      <img
        key={step}
        className="duck-medal"
        alt=""
        width="409"
        height="424"
        draggable={false}
        src={face}
      />
      <p id={description} role="status" aria-atomic="true">
        {text}
      </p>
      {!branch && (
        <span
          className="duck-step"
          aria-label={t('Шаг ', 'Step ') + index + t(' из ', ' of ') + steps.length}
        >
          {index} / {steps.length}
        </span>
      )}
      <div className="duck-buttons">
        <button type="button" data-duck-skip onClick={() => finish(skip)}>
          {t('Пропустить', 'Skip')}
        </button>
        {!branch && (
          <button
            type="button"
            data-duck-next
            onClick={() => (index === steps.length ? finish(next) : next())}
          >
            {index === steps.length ? t('Готово', 'Done') : t('Дальше', 'Next')}
          </button>
        )}
      </div>
      {!branch && (
        <img
          className="duck-arrow"
          alt=""
          width="423"
          height="273"
          draggable={false}
          src="/guide/pointer.webp"
        />
      )}
    </aside>
  )
}
