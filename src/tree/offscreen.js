import { motionAllowed } from '../motion.js'
import { webglOptions } from '../webglOptions.js'
import { shapes } from '../../shared/baubles.mjs'
import { growth } from './growth.js'
import { arrangeView } from './layout.js'
import { seatOnNeedles, leader } from './support.js'
import { receiveGlass, recordGlass } from './glassLayer.js'
import { serveTreeImages, startTreeImages } from './treeImages.js'

export function treeTap(event, plant, canvas) {
  if (event.target !== plant || !event.detail || plant.hasAttribute('data-panning')) return
  const box = canvas.getBoundingClientRect()
  if (!box.width || !box.height) return
  return {
    x: ((event.clientX - box.left) / box.width - 0.5) * 80,
    y: ((box.bottom - event.clientY) / box.height) * 100,
  }
}

export function connectFirWorker(url, canvas, fail, ready, capture, presents) {
  const root = canvas.closest('.plant')
  const glass = receiveGlass(root)
  const worker = new Worker(url, { type: 'module', name: 'weloveyolki-fir' })
  const stopImages = serveTreeImages(worker)
  const events = new AbortController()
  const listen = { signal: events.signal }
  const narrow = matchMedia('(max-aspect-ratio: 2/3)')
  const gifts = new Map()
  const started = performance.timeOrigin
  let disposed = false,
    model,
    input,
    copies,
    hanging,
    batch = 0,
    revision = 0,
    token = 0,
    cue,
    timeout,
    booting = true
  // A GPU fence can stall even after the first frame was presented. Give new
  // gifts a local, depth-free layout in that case, without discarding a good
  // visible tree. Continuous contributions cannot restart this deadline.
  let pendingLayout = false,
    deadline
  function guardLayout() {
    clearTimeout(deadline)
    if (pendingLayout && !document.hidden)
      deadline = setTimeout(() => {
        pendingLayout = false
        if (!disposed) capture(null)
      }, 2200)
  }
  function guard() {
    guardLayout()
    clearTimeout(timeout)
    if (booting && !document.hidden) timeout = setTimeout(fallback, 20000)
  }
  // Events may outpace the main thread while a busy room is decoding
  // new art. Present the newest absolute pose per button on each paint.
  let frame = 0
  let latest
  function commitGlass() {
    frame = 0
    const data = latest
    latest = null
    if (!disposed) glass.apply({ ...data, poses: data.poses.values(), labels: data.labels.values() })
  }
  function queueGlass(data) {
    if (!latest) latest = { poses: new Map(), labels: new Map() }
    if (data.top !== undefined) latest.top = data.top
    if (data.cover) latest.cover = data.cover
    for (const label of data.labels) {
      latest.labels.set(label[0], label)
      if (!label[1]) latest.poses.delete(label[0])
    }
    for (const pose of data.poses) latest.poses.set(pose[0], pose)
    frame ||= requestAnimationFrame(commitGlass)
  }
  const send = (msg) => {
    if (!disposed) worker.postMessage(msg)
  }
  function options() {
    return {
      hidden: document.hidden,
      motion: motionAllowed(),
      narrow: narrow.matches,
      dpr: devicePixelRatio,
      height: canvas.clientHeight,
    }
  }
  const prefer = () => send({ type: 'options', ...options() })
  const media = new MutationObserver(prefer)
  const size = new ResizeObserver(prefer)
  function dispose() {
    if (disposed) return
    disposed = true
    if (frame) cancelAnimationFrame(frame)
    clearTimeout(deadline)
    clearTimeout(timeout)
    events.abort()
    size.disconnect()
    media.disconnect()
    cue?.abort()
    for (const button of gifts.values()) button.removeAttribute('data-rocking')
    gifts.clear()
    glass.clear()
    stopImages()
    worker.terminate()
    delete canvas.dataset.worker
  }
  function fallback() {
    if (disposed) return
    dispose()
    fail()
  }

  const loaded = new Set()
  const hasGlass = (shape) => !disposed && loaded.has(shape)
  worker.addEventListener(
    'message',
    ({ data }) => {
      if (disposed) return
      switch (data.type) {
        case 'ready':
          booting = false
          clearTimeout(timeout)
          ready()
          break
        case 'error':
          fallback()
          break
        case 'loaded':
          for (const shape of data.shapes) loaded.add(shape)
          break
        case 'glass':
          queueGlass(data)
          break
        case 'presents':
          presents(data.value)
          break
        case 'still':
          gifts.get(data.index)?.removeAttribute('data-rocking')
          gifts.delete(data.index)
          break
        case 'surface': {
          // An older layout may have finished while the room was adding gifts.
          if (data.revision !== revision || (data.points && data.batch !== batch)) break
          pendingLayout = false
          clearTimeout(deadline)
          if (!data.points) return capture(null)
          if (data.points.length !== hanging.length) return fallback()
          const positions = data.points.map((point, i) => ({ point, item: hanging[i] }))
          capture({
            model,
            leader: data.leader,
            layout: { positions, diameter: data.diameter, hanging },
            revision,
            hasGlass,
          })
          break
        }
      }
    },
    listen,
  )
  worker.addEventListener('error', fallback, listen)
  worker.addEventListener('messageerror', fallback, listen)
  root.addEventListener(
    'click',
    (event) => {
      const point = treeTap(event, root, canvas)
      if (point) send({ type: 'tap', point })
    },
    listen,
  )
  root.addEventListener(
    'fir-present',
    (event) => {
      if (!motionAllowed()) return
      const { index, direction } = event.detail
      gifts.set(index, event.target)
      event.target.dataset.rocking = ''
      send({ type: 'gift', index, direction })
    },
    listen,
  )
  root.addEventListener(
    'fir-cue',
    ({ detail }) => {
      const { signal, x, y, power, kind, color } = detail
      if (signal?.aborted) return
      cue?.abort()
      cue = new AbortController()
      signal?.addEventListener('abort', () => send({ type: 'stop' }), { once: true, signal: cue.signal })
      send({ type: 'cue', x, y, power, kind, color })
    },
    listen,
  )
  root.addEventListener(
    'fir-swing',
    ({ detail }) => {
      const { motion, angles, id } = detail
      const ticket = ++token
      const start = started + performance.now() - (motion.currentTime ?? 0)
      send({ type: 'swing', id, angles, token: ticket, start })
      motion.addEventListener('cancel', () => send({ type: 'swing', id, token: ticket }), { once: true })
    },
    listen,
  )
  document.addEventListener('visibilitychange', prefer, listen)
  document.addEventListener('visibilitychange', guard, listen)
  guard()
  narrow.addEventListener('change', prefer, listen)
  window.addEventListener('resize', prefer, listen)
  // Images and models are fetched by the window. Its connection events
  // must also wake failed print requests in a dedicated rendering thread.
  for (const type of ['offline', 'online']) {
    window.addEventListener(type, () => send({ type }), listen)
  }
  media.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] })
  size.observe(canvas)
  try {
    const setup = { type: 'init', ...options(), graphics: webglOptions }
    const offscreen = canvas.transferControlToOffscreen()
    canvas.dataset.worker = ''
    worker.postMessage({ ...setup, canvas: offscreen }, [offscreen])
  } catch (error) {
    dispose()
    throw error
  }
  return {
    dispose,
    render(seed, next, day, snow, color, secondary, items) {
      if ((next !== model || copies !== items) && !pendingLayout) {
        pendingLayout = true
        guardLayout()
      }
      if (next !== model) {
        model = next
        const { height, species, treeKey } = model
        input = { height, seed, species, color, secondary, treeKey }
        revision++
      }
      // Only public anchor coordinates are needed. Never copy full profiles or
      // image URLs into the per-height placement job.
      let anchors
      if (items !== copies) {
        copies = items
        // Older saves can still include unplaced inventory entries.
        hanging = copies.filter((item) => item.x != null)
        anchors = hanging.map(({ x, y, placedHeight }) => ({ x, y, placedHeight }))
        batch++
      }
      send({ type: 'render', revision, input, day, snow, batch, anchors })
    },
    decorate(next) {
      if (!next || next.treeKey !== 'world') return
      glass.collect(next)
      const { topper, diameter, crowded, surface } = next
      const items = next.items.map(({ id, shape, point, entry }) => ({
        id,
        shape,
        point: { x: point.x, y: point.y, scale: point.scale },
        entry: { key: entry.key, image: entry.image, staticImage: entry.staticImage },
      }))
      send({
        type: 'decorate',
        items,
        topper,
        diameter,
        crowded,
        surface: surface?.revision,
        parade: !!document.querySelector('.parade[data-scene]'),
      })
    },
  }
}

// The browser presents the same multisampled buffer. The full picking map
// stays with the renderer; the main thread only needs the final hooks.
export function runFirWorker(createView, scope = self) {
  startTreeImages(scope)
  let failed = false
  const send = (message) => {
    if (!failed) scope.postMessage(message)
  }
  const host = {
    portrait: { matches: false },
    connection: new EventTarget(),
    animate: () => !host.hidden && host.motion,
    glass: recordGlass(send, () => host.height),
    loaded: (library) =>
      send({ type: 'loaded', shapes: shapes.filter((s) => library.getObjectByName('Orb_' + s)) }),
    releaseGift: (index) => send({ type: 'still', index }),
  }
  function fail() {
    // Render and decorate can already be in the queue when context creation
    // fails. Stop immediately, before the window mounts its replacement canvas.
    if (failed) return
    failed = true
    scope.postMessage({ type: 'error' })
    scope.close()
  }
  let view, model, revision, surface, previous, cue, anchors, batch, daylight, snow, measured
  function settings(data) {
    const previous = host.hidden
    const moved = host.height !== data.height || host.dpr !== data.dpr
    const changed = host.portrait.matches !== data.narrow || host.motion !== data.motion
    host.hidden = data.hidden
    host.motion = data.motion
    host.portrait.matches = data.narrow
    host.dpr = data.dpr
    host.height = data.height
    if (view) {
      if (host.hidden !== previous) view.visibility()
      else if (moved) view.resize()
      if (changed) view.schedule()
    }
  }
  function placement() {
    if (!surface) return send({ type: 'surface', revision, batch })
    const { positions, diameter } = arrangeView(anchors, model)
    const points = seatOnNeedles(surface, positions, diameter).map(({ point }) => point)
    send({ type: 'surface', revision, batch, points, diameter, leader: leader(surface) })
  }
  function capture(sample) {
    if (sample && sample.model !== model) return
    previous = surface
    measured = revision
    surface = sample && { ...sample, revision }
    placement()
  }
  scope.addEventListener('message', ({ data }) => {
    if (failed) return
    switch (data.type) {
      case 'init': {
        if (typeof scope.requestAnimationFrame !== 'function') return fail()
        settings(data)
        try {
          const gl = data.canvas.getContext('webgl2', data.graphics)
          if (!gl) return fail()
          data.canvas.addEventListener('webglcontextlost', fail)
          view = createView(
            data.canvas,
            gl,
            fail,
            () => send({ type: 'ready' }),
            capture,
            (value) => send({ type: 'presents', value }),
            fail,
            host,
          )
        } catch {
          fail()
        }
        break
      }
      case 'online':
      case 'offline':
        host.connection.dispatchEvent(new Event(data.type))
        break
      case 'options':
        settings(data)
        break
      case 'render':
        if (data.anchors) {
          anchors = data.anchors
          batch = data.batch
        }
        const changed = revision !== data.revision
        if (changed) {
          revision = data.revision
          model = { ...growth(data.input), treeKey: data.input.treeKey }
        } else if (data.anchors && measured === revision) placement()
        if (changed || daylight !== data.day || snow !== data.snow) {
          daylight = data.day
          snow = data.snow
          view.render(model.seed, model, daylight, snow)
        }
        break
      case 'decorate':
        host.parade = data.parade
        // Button coordinates refer to the readback acknowledged by React.
        // Another height may already have reached the worker in the meantime.
        view.decorate({
          ...data,
          treeKey: 'world',
          surface:
            data.surface === surface?.revision
              ? surface
              : data.surface === previous?.revision
                ? previous
                : (surface ?? previous ?? null),
        })
        break
      case 'tap':
        view.tap(data.point)
        break
      case 'gift':
        view.gift(data)
        break
      case 'cue':
        cue = new AbortController()
        view.cue({ ...data, signal: cue.signal })
        break
      case 'stop':
        cue?.abort()
        break
      case 'swing':
        view.swing({ ...data, start: data.start - performance.timeOrigin })
        break
    }
  })
}
