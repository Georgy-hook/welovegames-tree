import { memo, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { hud, meter } from '../session.js'
import { motionAllowed } from '../motion.js'
import { plantedBounds } from './bounds.js'
import { guidePosition, nextReading } from './growthGuide.js'
import './growth-mark.css'

const avoid = [
  '.duck-tip',
  '.duck-arrow',
  '.toast:not(.sr-only)',
  '.stage-banner',
  '.gramophone',
  '.chat-dock',
  '.chat-button',
  '.growth',
  '.hourly',
  '.rail .shortcut',
  '.actions button',
  '.parade-remote',
  '.soundtrack',
  '.date',
  '.tree-tabs',
  '.fir-steps',
  '.clearing-open',
].join(',')

function obstacles(host) {
  const boxes = []
  for (const el of host.querySelectorAll(avoid)) {
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) continue
    // The prize starts at half size. Reserve its settled ribbon and the
    // crown that pops above it long before the entry animation finishes.
    if (el.matches('.stage-banner, .toast')) {
      const stage = el.matches('.stage-banner')
      const w = Math.max(el.offsetWidth * 1.07, rect.width)
      const h = Math.max(el.offsetHeight * 1.07, rect.height)
      const x = rect.left + rect.width / 2
      const y = rect.top + rect.height / 2
      boxes.push({
        left: x - w / 2,
        right: x + w / 2,
        top: y - h / 2 - (stage ? w * 0.18 + 13 : 3),
        bottom: y + h / 2 + (stage ? 0 : 16),
      })
    } else if (el.matches('.chat-dock')) {
      boxes.push({ left: rect.left - 42, top: rect.top, right: rect.right, bottom: rect.bottom })
    } else boxes.push(rect)
  }
  return boxes
}

function watchSpace(node, reading) {
  const view = node.parentElement
  const host = view.parentElement
  const plant = view.querySelector('.plant')
  const label = node.querySelector('b')
  const values = node.querySelector('small')
  let pending
  function place() {
    pending = 0
    if (view.hasAttribute('data-camera') || performance.now() >= reading.until) return
    const box = plantedBounds(plant)
    const tree = {
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
      detail: view.hasAttribute('data-detail'),
      topper: plant.querySelector('.winter-star')?.dataset.top,
    }
    const w = label.offsetWidth,
      h = label.offsetHeight
    const labels = [
      { w: Math.max(w, values.offsetWidth), h: h + values.offsetHeight, mid: h / 2 },
      { w, h, mid: h / 2, compact: true },
    ]
    const spot = guidePosition(view.getBoundingClientRect(), tree, reading, labels, obstacles(host))
    if (!spot) {
      delete node.dataset.side
      return
    }
    node.dataset.side = spot.side
    node.toggleAttribute('data-compact', !!spot.compact)
    node.toggleAttribute('data-rising', spot.rise > 4)
    node.style.left = spot.x + 'px'
    node.style.top = spot.y + 'px'
    node.style.setProperty('--step', spot.rise + 'px')
  }
  function request() {
    if (!pending && !view.hasAttribute('data-camera')) pending = requestAnimationFrame(place)
  }
  const size = new ResizeObserver(request)
  for (const el of [label, values, view, plant]) size.observe(el)
  const changes = new MutationObserver(request)
  changes.observe(host, { childList: true })
  changes.observe(view, { attributeFilter: ['data-camera', 'data-detail', 'data-page'] })
  const tip = host.querySelector('.duck-tip')
  if (tip) {
    size.observe(tip)
    changes.observe(tip, { attributeFilter: ['style'] })
  }
  // Wait for the camera, guide and stage reward to finish their layout
  // effects together. No polling of any of the tree's animated descendants.
  request()
  return () => {
    cancelAnimationFrame(pending)
    size.disconnect()
    changes.disconnect()
  }
}

// The existing lamp cascade starts at the roots and reaches the star at
// 660 ms. Release a few of the village's actual snowflakes along that path.
// Their origins stay in tree space, even with a pinned close-up camera.
const LampSnow = memo(function LampSnow({ root }) {
  const light = useRef(null)
  useLayoutEffect(() => {
    const lamps = root.querySelectorAll('.winter-bulb:not([data-covered])')
    const flakes = light.current.children
    const count = Math.min(lamps.length, flakes.length)
    for (let i = 0; i < count; i++) {
      const lamp = lamps[Math.floor(((i + 0.5) * lamps.length) / count)]
      const flake = flakes[i]
      flake.dataset.lit = ''
      flake.style.left = lamp.style.left
      flake.style.top = lamp.style.top
      flake.style.setProperty('--drift', Number(lamp.dataset.x) < 50 ? '-106%' : '106%')
      flake.style.animationDelay = Math.max(0, (90 - Number(lamp.dataset.y)) * 8.25) + 'ms'
    }
  }, [root])
  return createPortal(
    <div ref={light} className="growth-glow" aria-hidden="true">
      {Array.from({ length: 6 }, (_, index) => (
        <i key={index} style={{ backgroundImage: 'url(/hud/flakes/' + index + '.webp)' }} />
      ))}
    </div>,
    root,
  )
})

function Reading({ reading, to, lang, reduced }) {
  const mark = useRef(null)
  const { from, at, root } = reading
  const t = (ru, en) => (lang === 'ru' ? ru : en)
  const before = meter(from, t)
  const after = meter(to, t)
  // Grouped heights use the unit once, except across the cm → m boundary.
  const unit = after.slice(after.lastIndexOf(' '))
  useLayoutEffect(() => watchSpace(mark.current, reading), [reading])
  return (
    <>
      {!reduced && root && <LampSnow root={root} />}
      <div
        className="growth-mark"
        ref={mark}
        data-from={from}
        data-to={to}
        aria-hidden="true"
        style={{ '--hold': reading.until - at + 'ms' }}
      >
        <div>
          <b>
            <img src={hud('ruler')} alt="" />+{meter(to - from, t)}
          </b>
          <small>
            <span>{before.endsWith(unit) ? before.slice(0, -unit.length) : before}</span>
            <span>→</span>
            {after}
          </small>
        </div>
      </div>
    </>
  )
}

export default function GrowthMark({ treeKey, height, ownHeight, lang, reduced, blocked, plant }) {
  const previous = useRef(null)
  const [reading, show] = useState(null)
  useLayoutEffect(() => {
    function clear() {
      const state = previous.current
      if (state) previous.current = { ...state, reading: undefined, pending: 0 }
      show(null)
    }
    document.addEventListener('visibilitychange', clear)
    return () => document.removeEventListener('visibilitychange', clear)
  }, [])
  useLayoutEffect(() => {
    if (blocked || document.hidden || (treeKey !== 'my' && treeKey !== 'world')) {
      previous.current = blocked ? null : { treeKey, height, ownHeight }
      show(null)
      return
    }
    const now = performance.now()
    const old = previous.current
    const state = nextReading(old, treeKey, height, now, ownHeight)
    previous.current = state
    const next = state.reading
    // Additional world packets only refresh the text in the current render.
    // Avoid a synchronous second commit or restarting the lamp animation.
    if (next?.at === old?.reading?.at) return
    show(
      next && now < next.until
        ? { ...next, treeKey, root: motionAllowed() && !reduced ? plant?.current : null }
        : null,
    )
  }, [treeKey, height, ownHeight, blocked, plant])
  const until = reading?.until
  useLayoutEffect(() => {
    if (!until) return
    const timer = setTimeout(() => show(null), Math.max(0, until - performance.now()))
    return () => clearTimeout(timer)
  }, [until])
  if (blocked || !reading || reading.treeKey !== treeKey || height <= reading.from) return null
  return <Reading key={reading.at} reading={reading} to={height} lang={lang} reduced={reduced} />
}
