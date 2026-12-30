import { motionAllowed } from '../motion.js'
import { publishShade } from './shadeField.js'
import { webglOptions } from '../webglOptions.js'
import { shapes } from '../../shared/baubles.mjs'
import { growth } from './growth.js'
import { arrangeView } from './layout.js'
import { seatOnNeedles, leader } from './support.js'
import { receiveGlass, recordGlass } from './glassLayer.js'
import { serveTreeImages, startTreeImages } from './treeImages.js'

// Between changes of direction or tint, a clock tick needn't wake the tree.
export function sameValleyLight(a, b) {
  return (
    a === b ||
    !!(
      a &&
      b &&
      a.day === b.day &&
      a.daylight === b.daylight &&
      a.dusk === b.dusk &&
      a.keyScale === b.keyScale &&
      a.castX === b.castX &&
      a.castY === b.castY &&
      a.keyColor === b.keyColor &&
      a.fillColor === b.fillColor &&
      a.bounce === b.bounce &&
      a.sky === b.sky &&
      a.opacity === b.opacity &&
      a.shade === b.shade
    )
  )
}

export function watchValleyLight(changed, options) {
  let previous = window.valleyLight
  const receive = ({ detail: light }) => {
    if (sameValleyLight(previous, light)) return
    previous = light
    changed(light)
  }
  window.addEventListener('valley-light', receive, options)
  return () => window.removeEventListener('valley-light', receive)
}

// The same branch layout can change dozens of times during a rush. Keep
// immutable copy metadata on the renderer. Only the changed suffix and
// current hook coordinates cross the boundary. Never rely on array length
// alone: a visitor can hide custom art or change trees between layouts.
function sameFace(a, b) {
  return (
    a.id === b.id &&
    a.shape === b.shape &&
    a.finish === b.finish &&
    (a.entry === b.entry ||
      (a.entry.key === b.entry.key &&
        a.entry.image === b.entry.image &&
        a.entry.staticImage === b.entry.staticImage))
  )
}

export function packFittings(items, previous) {
  let from = 0
  while (from < items.length && from < previous.length && sameFace(items[from], previous[from])) from++
  const points = new Float64Array(items.length * 3)
  const faces = []
  for (let i = 0; i < items.length; i++) {
    const { id, shape, finish, point, entry } = items[i]
    points[i * 3] = point.x
    points[i * 3 + 1] = point.y
    points[i * 3 + 2] = point.scale ?? NaN
    if (i >= from)
      faces.push({
        id,
        shape,
        ...(finish && { finish }),
        entry: { key: entry.key, image: entry.image, staticImage: entry.staticImage },
      })
  }
  return { from, faces, points }
}

export function unpackFittings({ from, faces, points }, previous) {
  if (from > previous.length || points.length !== (from + faces.length) * 3) return null
  const items = new Array(from + faces.length)
  for (let i = 0; i < items.length; i++) {
    const { id, shape, finish, entry } = i < from ? previous[i] : faces[i - from]
    const scale = points[i * 3 + 2]
    items[i] = {
      id,
      shape,
      ...(finish && { finish }),
      entry,
      point: { x: points[i * 3], y: points[i * 3 + 1], scale: Number.isNaN(scale) ? undefined : scale },
    }
  }
  return items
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
    lastItems = [],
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
        if (!disposed) resetHooks()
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
  const send = (msg, transfer) => {
    if (!disposed) worker.postMessage(msg, transfer)
  }
  // Scale one shared frame while zooming. Keep the GL back buffer at
  // the projected resolution even when its CSS layout box is constant.
  const game = root.closest?.('.game')
  const shared = root.parentElement?.dataset.view === 'world'
  const projectedHeight = () =>
    shared && game?.fieldCamera ? Math.round(game.fieldCamera.plant.height) : null
  let lastHeight
  function options(height = projectedHeight() ?? canvas.clientHeight) {
    lastHeight = height
    return {
      hidden: document.hidden,
      motion: motionAllowed(),
      narrow: narrow.matches,
      dpr: devicePixelRatio,
      height,
    }
  }
  const prefer = () => send({ type: 'options', ...options() })
  const media = new MutationObserver(prefer)
  function resize(height) {
    if (height && height !== lastHeight) send({ type: 'options', ...options(height) })
  }
  const size = new ResizeObserver(([entry]) => {
    resize(projectedHeight() ?? Math.round(entry.contentRect.height))
  })
  if (shared) game?.addEventListener('field-camera', () => resize(projectedHeight()), listen)
  function dispose() {
    if (disposed) return
    disposed = true
    if (frame) cancelAnimationFrame(frame)
    if (pendingHooks != null) cancelAnimationFrame(pendingHooks)
    clearTimeout(deadline)
    clearTimeout(timeout)
    events.abort()
    size.disconnect()
    if (shared) delete root.dataset.fieldScale
    media.disconnect()
    cue?.abort()
    for (const button of gifts.values()) button.removeAttribute('data-rocking')
    gifts.clear()
    glass.clear()
    stopImages()
    worker.terminate()
    delete canvas.dataset.worker
    if (shared && canvas.dispatchEvent) publishShade(canvas, null)
  }
  function fallback() {
    if (disposed) return
    dispose()
    fail()
  }

  // Mounting a whole row of ornaments can cost several frames of
  // style/layout on a phone. Keep every existing handle, then append new
  // groups in branch order. Refit and turn messages still use exact IDs.
  let shown = 0,
    pendingHooks
  function resetHooks() {
    if (pendingHooks != null) cancelAnimationFrame(pendingHooks)
    pendingHooks = undefined
    shown = 0
    capture(null)
  }
  function mountHooks(sample, items) {
    if (pendingHooks != null) cancelAnimationFrame(pendingHooks)
    pendingHooks = undefined
    const { points, diameter, leader } = sample
    const positions = points.map((point, i) => ({ point, item: items[i] }))
    const stamp = { model, leader, revision, hasGlass }
    let pending = 0
    function reveal() {
      pendingHooks = undefined
      if (disposed) return
      // A transition can still be rendering the previous strip when the
      // next animation frame arrives. Do not accumulate multiple strips in
      // that commit while the player is steering the camera.
      const phone = shared && narrow.matches && items.length >= 60
      if (phone && shown < items.length && shown > (lastItems?.length ?? 0) && pending++ < 3) {
        pendingHooks = requestAnimationFrame(reveal)
        return
      }
      pending = 0
      shown = Math.min(items.length, shown + (phone ? 12 : 20))
      const complete = shown === items.length
      capture({
        ...stamp,
        layout: {
          positions: complete ? positions : positions.slice(0, shown),
          diameter,
          hanging: complete ? items : items.slice(0, shown),
        },
      })
      if (!complete) pendingHooks = requestAnimationFrame(reveal)
    }
    reveal()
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
        case 'gift-light':
          if (shared) root.dispatchEvent(new CustomEvent('gift-light', { detail: data.detail }))
          break
        case 'shadow':
          if (shared && data.revision === revision) publishShade(canvas, data.shade)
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
          if (!data.points) return resetHooks()
          if (data.points.length !== hanging.length) return fallback()
          mountHooks(data, hanging)
          break
        }
      }
    },
    listen,
  )
  worker.addEventListener('error', fallback, listen)
  worker.addEventListener('messageerror', fallback, listen)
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
  // A changing sky has no bearing on the placement revision or hook count.
  // Only the light rig crosses this boundary, even with 150 ornaments.
  if (shared) watchValleyLight((light) => send({ type: 'valley-light', light }), listen)
  async function panorama() {
    const snapshot = window.valleyPreview
    let image
    try {
      if (snapshot) image = await createImageBitmap(snapshot.image)
      if (disposed || snapshot !== window.valleyPreview) return image?.close()
      send({ type: 'valley-panorama', image }, image ? [image] : [])
    } catch {
      image?.close()
    }
  }
  // Images and models are fetched by the window. Its connection events
  // must also wake failed print requests in a dedicated rendering thread.
  for (const type of ['offline', 'online']) {
    window.addEventListener(type, () => send({ type }), listen)
  }
  media.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] })
  size.observe(canvas)
  try {
    const setup = {
      type: 'init',
      ...options(),
      graphics: webglOptions,
      pageOrigin: started,
      light: shared ? window.valleyLight : undefined,
    }
    const offscreen = canvas.transferControlToOffscreen()
    canvas.dataset.worker = ''
    if (shared) {
      root.dataset.fieldScale = ''
      if (game?.fieldCamera)
        game.dispatchEvent(new CustomEvent('field-camera', { detail: game.fieldCamera }))
    }
    worker.postMessage({ ...setup, canvas: offscreen }, [offscreen])
    if (shared) {
      window.addEventListener('valley-panorama', panorama, listen)
      if (window.valleyPreview) panorama()
    }
  } catch (error) {
    dispose()
    throw error
  }
  return {
    dispose,
    render(seed, next, day, snow, color, secondary, items, palette) {
      if ((next !== model || copies !== items) && !pendingLayout) {
        pendingLayout = true
        guardLayout()
      }
      if (next !== model) {
        if (shared && model && model.treeKey !== next.treeKey && canvas.dispatchEvent)
          publishShade(canvas, null)
        model = next
        const { height, species, treeKey, crown, tips } = model
        input = { height, seed, species, color, secondary, treeKey, crown, tips }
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
      send({ type: 'render', revision, input, day, snow, batch, anchors, palette })
    },
    cover(tiers, gifts) {
      // One small packet, independent of the hook map, placement or item count.
      send({ type: 'snow-cover', tiers, gifts })
    },
    turn(rows) {
      send({ type: 'turn', rows })
    },
    decorate(next) {
      if (!next || next.treeKey !== 'world') return
      glass.collect(next)
      const { topper, diameter, crowded, surface } = next
      const packed = packFittings(next.items, lastItems)
      lastItems = next.items
      send(
        {
          type: 'decorate',
          ...packed,
          topper,
          diameter,
          crowded,
          surface: surface?.revision,
          parade: !!document.querySelector('.parade[data-scene]'),
        },
        [packed.points.buffer],
      )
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
    giftLight(detail) {
      if (!failed) scope.postMessage({ type: 'gift-light', detail }, [detail.pixels.buffer])
    },
    shade: (shade) => {
      if (!failed) scope.postMessage({ type: 'shadow', revision, shade }, [shade.pixels.buffer])
    },
  }
  function fail() {
    // Render and decorate can already be in the queue when context creation
    // fails. Stop immediately, before the window mounts its replacement canvas.
    if (failed) return
    failed = true
    scope.postMessage({ type: 'error' })
    scope.close()
  }
  let view, model, revision, surface, previous, cue, anchors, batch, daylight, snow, measured, palette
  let fittings = []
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
        scope.valleyLight = data.light
        settings(data)
        // The bulbs use the document timeline. Worker RAF starts later.
        host.timeOffset = data.pageOrigin ? performance.timeOrigin - data.pageOrigin : 0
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
      case 'valley-light':
        scope.valleyLight = data.light
        view.schedule()
        break
      case 'valley-panorama': {
        const old = scope.valleyPreview
        scope.valleyPreview = data.image ? { image: data.image } : undefined
        host.connection.dispatchEvent(new Event('valley-panorama'))
        old?.image.close()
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
        if (changed || daylight !== data.day || snow !== data.snow || palette !== data.palette) {
          palette = data.palette
          daylight = data.day
          snow = data.snow
          view.render(model.seed, model, daylight, snow, palette)
        }
        break
      case 'decorate':
        fittings = unpackFittings(data, fittings)
        if (!fittings) return fail()
        host.parade = data.parade
        // Button coordinates refer to the readback acknowledged by React.
        // Another height may already have reached the worker in the meantime.
        view.decorate({
          items: fittings,
          topper: data.topper,
          crowded: data.crowded,
          diameter: data.diameter,
          treeKey: 'world',
          surface:
            data.surface === surface?.revision
              ? surface
              : data.surface === previous?.revision
                ? previous
                : (surface ?? previous ?? null),
        })
        break
      case 'gift':
        view.gift(data)
        break
      case 'snow-cover':
        view.cover(data.tiers, data.gifts)
        break
      case 'cue':
        cue = new AbortController()
        view.cue({ ...data, signal: cue.signal })
        break
      case 'stop':
        cue?.abort()
        break
      case 'turn':
        view.turn(data.rows)
        break
      case 'swing':
        view.swing({ ...data, start: data.start - performance.timeOrigin })
        break
    }
  })
}
