import { figureType, figureIds } from '../../shared/figurines.mjs'

// One WebGL work surface per page. The visible canvases retain 2D copies
// independently of the renderer, including after the GPU has been released.
const pending = new Map()
const resting = new Map()
const turning = new WeakMap()
const liveAngles = new WeakMap()
const cache = new Map()
const capacity = figureIds.length
const failedUntil = new Map()
// Physical pixels, independent of page layout and device scale factor.
export const figureSizes = {
  gnome: { width: 102, height: 252 },
  frog: { width: 210, height: 252 },
  regular: { width: 184, height: 252 },
}
let surface,
  frame,
  lightTimer,
  idle,
  users = 0,
  spins = 0,
  retryAt = 0

// Keep nearby minutes in the same bucket. A clock tick should not rebuild
// the WebGL studio for a subpixel change to a reflection.
function poseKey({ type, color, angle, day }) {
  const light = globalThis.valleyLight
  const key = [type, color, angle, day]
  if (light?.day === day)
    key.push(
      Math.round(light.daylight * 20),
      Math.round(light.dusk * 10),
      Math.round(light.keyScale * 12),
      Math.round(light.castX * 25),
    )
  return key.join(':')
}

function settleLight() {
  clearTimeout(lightTimer)
  if (document.hidden) return
  lightTimer = setTimeout(() => {
    if (document.hidden) return
    for (const [target, request] of resting) {
      if (request.key === poseKey(request)) continue
      pending.set(target, request)
    }
    if (pending.size) schedule()
  }, 260)
}

function release() {
  clearTimeout(idle)
  if (!users) cache.clear()
  if (!surface) return
  const { controller, view } = surface
  surface = null
  controller.abort()
  view?.dispose()
}

async function prepare(job) {
  const { createFigureView, prepareFigure } = await import('./figureView.js')
  if (surface !== job) return
  const { canvas, controller } = job
  const { signal } = controller
  canvas.addEventListener('webglcontextlost', () => fail(job), { signal })
  // Load each requested type independently, including on the very first frame.
  const view = await createFigureView(canvas, signal, 'field', null)
  if (signal.aborted) return view.dispose()
  job.ready = new Set()
  job.loading = new Set()
  job.prepareFigure = prepareFigure
  job.view = view
  schedule()
}

// Keep other snapshots usable while a different collection loads or fails.
async function prepareType(job, { id, type }) {
  job.loading.add(type)
  try {
    await job.prepareFigure(id)
    if (surface === job) job.ready.add(type)
  } catch {
    if (surface !== job) return
    failedUntil.set(type, performance.now() + 3000)
    for (const [target, request] of pending) {
      if (request.type !== type) continue
      pending.delete(target)
      delete target.dataset.figureAngle
      request.refresh?.()
    }
  } finally {
    job.loading.delete(type)
    if (surface === job) schedule()
  }
}

function fail(job) {
  if (surface !== job) return
  retryAt = performance.now() + 3000
  release()
  // Cached frames remain usable without WebGL, including queued copies.
  if (pending.size) schedule()
}

function copy(source, target) {
  if (target.width !== source.width) target.width = source.width
  if (target.height !== source.height) target.height = source.height
  const ctx = target.getContext('2d')
  if (!ctx || ctx.isContextLost?.()) throw Error('Missing canvas')
  ctx.globalCompositeOperation = 'copy'
  ctx.drawImage(source, 0, 0)
}

function snapshot({ id, type, angle, color, day, key }) {
  let saved = key && cache.get(key)
  if (saved) cache.delete(key)
  else {
    const { canvas, view } = surface
    delete canvas.dataset.figureReady
    view.show(id, angle, color, figureSizes[type] ?? figureSizes.regular, day)
    if (
      canvas.dataset.figureId !== id ||
      (color && canvas.dataset.gnomeColor !== color) ||
      !canvas.dataset.figureReady ||
      canvas.getContext('webgl2')?.isContextLost()
    )
      throw Error('Missing figure')
    // The target can take the current WebGL frame directly. Only committed
    // poses get a second copy, so one spin cannot evict the other pieces.
    if (!key) return canvas
    if (cache.size === capacity) {
      const oldest = cache.keys().next().value
      saved = cache.get(oldest)
      cache.delete(oldest)
    } else {
      saved = document.createElement('canvas')
      saved.addEventListener('contextlost', () => cache.clear())
    }
    copy(canvas, saved)
  }
  cache.set(key, saved)
  return saved
}

function flush() {
  frame = null
  for (const [target, request] of pending) {
    // The light can change while an archive is being fetched.
    if (request.key) request.key = poseKey(request)
    if (!cache.has(request.key) && !surface?.view) {
      if (performance.now() < retryAt) {
        pending.delete(target)
        delete target.dataset.figureAngle
        request.refresh?.()
        continue
      }
      if (!surface) {
        const job = { canvas: document.createElement('canvas'), controller: new AbortController() }
        surface = job
        prepare(job).catch(() => fail(job))
      }
      continue
    }
    if (!cache.has(request.key) && !surface.ready.has(request.type)) {
      if (performance.now() < (failedUntil.get(request.type) ?? 0)) {
        pending.delete(target)
        delete target.dataset.figureAngle
        request.refresh?.()
      } else if (!surface.loading.has(request.type)) prepareType(surface, request)
      continue
    }
    pending.delete(target)
    try {
      copy(snapshot(request), target)
      target.dataset.figureAngle = String(request.angle)
    } catch {
      delete target.dataset.figureAngle
    }
    request.refresh?.()
  }
  if (surface?.view) {
    clearTimeout(idle)
    if (!spins && !pending.size) idle = setTimeout(release, 3000)
  }
}

function schedule() {
  frame ??= requestAnimationFrame(flush)
}

// A pointer can move before React mounts the preview. Keep only the latest
// sample for that button; subsequent samples update the same queued job.
export function turnFigure(button, degrees) {
  if (!button || !Number.isFinite(degrees)) return
  const angle = degrees >= 0 && degrees < 360 ? degrees : ((degrees % 360) + 360) % 360
  button.dataset.angle = String(angle)
  liveAngles.set(button, angle)
  turning.get(button)?.(angle)
}

export function endFigureTurn(button) {
  liveAngles.delete(button)
}

export function requestFigure(target, id, angle, color, live = false, { day = false, refresh } = {}) {
  users++
  const button = target.parentElement
  const type = figureType(id)
  const request = {
    id,
    type,
    color,
    angle,
    day,
    refresh,
    key: null,
  }
  function queue() {
    pending.set(target, request)
    schedule()
  }
  function update(next) {
    if (request.angle === next && target.dataset.figureAngle === String(next)) return
    request.angle = next
    queue()
  }
  function lost() {
    delete target.dataset.figureAngle
    refresh?.()
  }
  target.addEventListener('contextlost', lost)
  target.addEventListener('contextrestored', queue)
  if (live) {
    spins++
    clearTimeout(idle)
    turning.set(button, update)
    request.angle = liveAngles.get(button) ?? angle
    button.dataset.angle = String(request.angle)
  } else {
    endFigureTurn(button)
    request.key = poseKey(request)
    if (!resting.size) {
      globalThis.addEventListener?.('valley-light', settleLight)
      document.addEventListener?.('visibilitychange', settleLight)
    }
    resting.set(target, request)
  }
  queue()
  return () => {
    target.removeEventListener('contextlost', lost)
    target.removeEventListener('contextrestored', queue)
    if (live) {
      spins--
      turning.delete(button)
    } else if (resting.get(target) === request) {
      resting.delete(target)
      if (!resting.size) {
        clearTimeout(lightTimer)
        globalThis.removeEventListener?.('valley-light', settleLight)
        document.removeEventListener?.('visibilitychange', settleLight)
      }
    }
    if (pending.get(target) === request) pending.delete(target)
    // A changed pose immediately resubscribes the same canvas. Leave its
    // previous frame visible during that handoff, even on a slow device.
    if (--users === 0 || (live && spins === 0))
      queueMicrotask(() => {
        if (spins || pending.size) return
        if (users || live) {
          clearTimeout(idle)
          idle = setTimeout(release, 3000)
          return
        }
        if (frame != null) cancelAnimationFrame(frame)
        frame = null
        release()
      })
  }
}
