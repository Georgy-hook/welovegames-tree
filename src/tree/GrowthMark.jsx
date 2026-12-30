import { memo, startTransition, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { hud, meter } from '../session.js'
import { motionAllowed } from '../motion.js'
import { plantedBounds } from './bounds.js'
import { glassMount } from './hitPose.js'
import { glassBounds, guidePosition, nextReading, visitChanged, visitHold } from './growthGuide.js'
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
  '[data-visit-replay]',
  '.hourly',
  '.rail .shortcut',
  '.actions button',
  '.parade-remote',
  '.soundtrack',
  '.time-open',
  '.time-case',
  '.time-skies',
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
  const stacked = node.querySelector('.growth-stack')
  function place() {
    if (view.hasAttribute('data-camera') || performance.now() >= reading.until) return
    const box = plantedBounds(plant)
    const tree = {
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
      detail: view.hasAttribute('data-detail'),
      landscape: host.fieldCamera?.landscape,
      topper: plant.querySelector('.winter-star')?.dataset.top,
    }
    const w = label.offsetWidth,
      h = label.offsetHeight
    const labels = [
      { w: Math.max(w, values.offsetWidth), h: h + values.offsetHeight, mid: h / 2 },
      { w, h, mid: h / 2, compact: true },
    ]
    if (stacked) {
      labels.splice(1, 0, {
        w: Math.max(w, stacked.offsetWidth),
        h: h + stacked.offsetHeight,
        mid: h / 2,
        stacked: true,
      })
    }
    const frame = view.getBoundingClientRect()
    const keepClear = obstacles(host)
    if (reading.visit) {
      // Only a few hooks can reach the possible rows beside the crest.
      // Their physical mounts also cover the non-WebGL fallback.
      const ceiling = Math.max(frame.top + 0.06 * frame.height, box.top + 0.11 * box.height)
      for (const toy of plant.querySelectorAll('.hanging[data-ornament]:not(.preview)')) {
        const seat = glassMount(toy)
        if (!seat) continue
        const rect = glassBounds(box, seat, toy.hasAttribute('data-new-ornament'))
        if (rect.top < ceiling + labels[0].h + 108) keepClear.push(rect)
      }
    }
    const spot = guidePosition(frame, tree, reading, labels, keepClear)
    if (!spot) {
      delete node.dataset.side
      return
    }
    if (node.dataset.side !== spot.side) node.dataset.side = spot.side
    node.toggleAttribute('data-stacked', !!spot.stacked)
    node.toggleAttribute('data-compact', !!spot.compact)
    node.toggleAttribute('data-rising', spot.rise > 4)
    node.style.left = spot.x + 'px'
    node.style.top = spot.y + 'px'
    node.style.setProperty('--step', spot.rise + 'px')
  }
  // ResizeObserver runs after layout. Reading the label in the next RAF
  // used to force layout of up to 150 moving buttons a second time. An
  // obstacle or page change can move the mark without changing its size,
  // so request a fresh delivery even then. The mark is absolutely
  // positioned and neither overlay mode resizes the measured text.
  const size = new ResizeObserver(place)
  function request() {
    if (view.hasAttribute('data-camera')) return
    size.unobserve(view)
    size.observe(view)
  }
  for (const el of [label, values, view, plant]) size.observe(el)
  if (stacked) size.observe(stacked)
  const changes = new MutationObserver(request)
  changes.observe(host, { childList: true })
  if (reading.visit) changes.observe(plant, { childList: true })
  changes.observe(view, { attributeFilter: ['data-camera', 'data-detail', 'data-page'] })
  const tip = host.querySelector('.duck-tip')
  if (tip) {
    size.observe(tip)
    changes.observe(tip, { attributeFilter: ['style'] })
  }
  return () => {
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
        data-visit-growth={reading.visit || undefined}
        data-resumed={(reading.visit && reading.until - at < visitHold - 1) || undefined}
        data-from={from}
        data-to={to}
        aria-hidden="true"
        style={{ '--hold': reading.until - at + 'ms' }}
      >
        <div>
          <b>
            <img src={hud('ruler')} alt="" />+{meter(to - from, t)}
          </b>
          <small className="growth-compare">
            <span>{before.endsWith(unit) ? before.slice(0, -unit.length) : before}</span>
            <span>→</span>
            {after}
          </small>
          {reading.visit && (
            <small className="growth-stack">
              <span>
                {t('Было ', 'Was ')}
                {before}
              </span>
              <strong>
                {t('Стало ', 'Now ')}
                {after}
              </strong>
            </small>
          )}
        </div>
      </div>
    </>
  )
}

function FeedMark({ treeKey, height, ownHeight, lang, reduced, blocked, plant }) {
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
    if (blocked || document.hidden) {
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
    const mark =
      next && now < next.until
        ? { ...next, treeKey, root: motionAllowed() && !reduced ? plant?.current : null }
        : null
    // A spectator can receive the first 100 ornaments in the same frame.
    // The label may yield to a touch without postponing the live reading.
    if (treeKey === 'world' && mark) startTransition(() => show(mark))
    else show(mark)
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

// A return visit gets one presentation, even when only toys changed. The
// WebGL tree and the low-end fallback both clear data-waiting after paint.
function VisitPulse({ visit, lang, plant, reduced, blocked, onVisitPulse }) {
  const pulse = useRef(onVisitPulse)
  const latest = useRef(visit.to)
  const remaining = useRef(visitHold)
  const [reading, show] = useState(null)
  const { id, from, to } = visit
  useLayoutEffect(() => {
    pulse.current = onVisitPulse
    latest.current = to
  }, [onVisitPulse, to])
  useLayoutEffect(() => {
    if (blocked || !remaining.current) {
      show(null)
      return
    }
    const root = plant.current
    const view = root.parentElement
    let frame, timer, start
    let disposed = false
    const changes = new MutationObserver(request)
    function pause() {
      cancelAnimationFrame(frame)
      frame = 0
      if (start == null) return
      clearTimeout(timer)
      remaining.current = Math.max(0, remaining.current - (performance.now() - start))
      start = null
    }
    function finish() {
      pause()
      remaining.current = 0
      show(null)
      dispose()
    }
    function dispose() {
      disposed = true
      pause()
      changes.disconnect()
      document.removeEventListener('visibilitychange', visibility)
    }
    function visibility() {
      if (!document.hidden) return request()
      pause()
      show(null)
    }
    function request() {
      if (!frame && !disposed && start == null && !document.hidden && remaining.current)
        frame = requestAnimationFrame(begin)
    }
    function begin() {
      frame = 0
      if (
        disposed ||
        document.hidden ||
        view.dataset.view !== id ||
        view.hasAttribute('data-camera') ||
        !root.querySelector('.winter-fir:not([data-waiting])')
      )
        return
      // Switching from a different owner can leave the plant mid-resize.
      // Wait for that transition without measuring every frame of the zoom.
      const settling = root
        .getAnimations?.()
        .filter(
          (a) =>
            a.playState === 'running' &&
            ['width', 'height', 'bottom', 'translate'].includes(a.transitionProperty),
        )
      if (settling?.length) {
        Promise.allSettled(settling.map((a) => a.finished)).then(request)
        return
      }
      start = performance.now()
      const until = start + remaining.current
      show({
        visit: true,
        arrival: latest.current,
        from,
        last: from,
        at: start,
        until,
        root: remaining.current === visitHold && motionAllowed() ? root : null,
      })
      timer = setTimeout(finish, remaining.current)
    }
    document.addEventListener('visibilitychange', visibility)
    changes.observe(view, { attributeFilter: ['data-camera'] })
    const fir = root.querySelector('.winter-fir')
    if (fir) changes.observe(fir, { attributeFilter: ['data-waiting'] })
    request()
    return dispose
  }, [id, from, plant, blocked])
  useLayoutEffect(() => {
    if (!reading || blocked) return
    pulse.current?.(true)
    return () => pulse.current?.(false)
  }, [reading, blocked])

  // Leave the live region mounted before announcing the numeric comparison.
  // Refreshes and ornament-only visits must not repeat this announcement.
  if (blocked || to <= from) return null
  const t = (ru, en) => (lang === 'ru' ? ru : en)
  const before = meter(from, t),
    after = meter(reading?.arrival ?? to, t),
    gain = meter((reading?.arrival ?? to) - from, t)
  return (
    <>
      <span className="sr-only" role="status" aria-atomic="true">
        {reading &&
          t(
            'С прошлого визита ёлка выросла на ' + gain + '. Было ' + before + ', теперь ' + after + '.',
            'Since your last visit the tree has grown by ' +
              gain +
              ', from ' +
              before +
              ' to ' +
              after +
              '.',
          )}
      </span>
      {reading && <Reading reading={reading} to={to} lang={lang} reduced={reduced} />}
    </>
  )
}

export default function GrowthMark(props) {
  const { treeKey, height, visit, replay } = props
  if (treeKey === 'my' || treeKey === 'world') return <FeedMark {...props} />
  if (!visitChanged(treeKey, height, visit)) return null
  // Keep the same pulse for incoming snapshots and an explicit replay
  // always gets a fresh six seconds, including while a previous one ran.
  const key = JSON.stringify([treeKey, visit.from, visit.to > visit.from, replay])
  return <VisitPulse key={key} {...props} />
}
