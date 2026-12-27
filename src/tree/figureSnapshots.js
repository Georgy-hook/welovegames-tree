import { figureType, figureIds } from '../../shared/figurines.mjs'

// One WebGL work surface per page. The visible canvases retain 2D copies
// independently of the renderer, including after the GPU has been released.
const pending = new Map()
const cache = new Map()
const capacity = figureIds.length
let surface,
  frame,
  idle,
  users = 0,
  retryAt = 0

function release() {
  clearTimeout(idle)
  if (!surface) return
  const { controller, canvas, view } = surface
  surface = null
  controller.abort()
  canvas.parentElement?.remove()
  view?.dispose()
}

async function prepare(job, { id, type }) {
  const { createFigureView, prepareFigure } = await import('./figureView.js')
  if (surface !== job) return
  const { canvas, controller } = job
  const { signal } = controller
  // createFigureView applies DPR itself. Aim for 252 pixels in height
  // even on a high-density phone. The width follows the footprint.
  const ratio = window.devicePixelRatio || 1
  Object.assign(canvas.style, {
    position: 'fixed',
    visibility: 'hidden',
    pointerEvents: 'none',
    left: '0',
    top: '0',
    height: Math.round(252 / ratio) + 'px',
  })
  canvas.addEventListener('webglcontextlost', () => fail(job), { signal })
  // The viewer sets a CSS floor position on its parent. Keep it local.
  const host = document.createElement('div')
  host.style.position = 'fixed'
  host.append(canvas)
  document.body.append(host)
  const view = await createFigureView(canvas, signal, 'field', id)
  if (signal.aborted) return view.dispose()
  job.ready = new Set([type])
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
    for (const [target, request] of pending) {
      if (request.type !== type) continue
      pending.delete(target)
      delete target.dataset.figureAngle
    }
  } finally {
    job.loading.delete(type)
    if (surface === job) schedule()
  }
}

function fail(job) {
  if (surface !== job) return
  retryAt = performance.now() + 3000
  for (const canvas of pending.keys()) delete canvas.dataset.figureAngle
  pending.clear()
  release()
}

function copy(source, target) {
  if (target.width !== source.width) target.width = source.width
  if (target.height !== source.height) target.height = source.height
  const ctx = target.getContext('2d')
  if (!ctx || ctx.isContextLost?.()) throw Error('Missing canvas')
  ctx.globalCompositeOperation = 'copy'
  ctx.drawImage(source, 0, 0)
}

function snapshot({ id, type, angle, color, key }) {
  let saved = cache.get(key)
  if (saved) cache.delete(key)
  else {
    const { canvas, view } = surface
    // Match the narrow coat and the frog's wide stance at every azimuth.
    const width = type === 'gnome' ? 102 : type === 'frog' ? 210 : 184
    canvas.style.width = Math.round(width / (window.devicePixelRatio || 1)) + 'px'
    delete canvas.dataset.figureReady
    view.show(id, angle, color)
    if (
      canvas.dataset.figureId !== id ||
      (color && canvas.dataset.gnomeColor !== color) ||
      !canvas.dataset.figureReady ||
      canvas.getContext('webgl2')?.isContextLost()
    )
      throw Error('Missing figure')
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
    if (!cache.has(request.key) && !surface?.view) {
      if (performance.now() < retryAt) {
        pending.delete(target)
        delete target.dataset.figureAngle
        continue
      }
      if (!surface) {
        const job = { canvas: document.createElement('canvas'), controller: new AbortController() }
        surface = job
        prepare(job, request).catch(() => fail(job))
      }
      continue
    }
    if (!cache.has(request.key) && !surface.ready.has(request.type)) {
      if (!surface.loading.has(request.type)) prepareType(surface, request)
      continue
    }
    pending.delete(target)
    try {
      copy(snapshot(request), target)
      target.dataset.figureAngle = String(request.angle)
    } catch {
      delete target.dataset.figureAngle
    }
  }
  if (surface?.view) {
    clearTimeout(idle)
    if (!pending.size) idle = setTimeout(release, 3000)
  }
}

function schedule() {
  frame ??= requestAnimationFrame(flush)
}

export function requestFigure(target, id, angle, color) {
  users++
  const type = figureType(id)
  pending.set(target, { id, type, color, angle, key: [type, color, angle].join(':') })
  schedule()
  return () => {
    pending.delete(target)
    // A changed angle immediately resubscribes the same canvas. Leave its
    // previous frame visible during that handoff, even on a slow device.
    if (--users === 0)
      queueMicrotask(() => {
        if (users) return
        if (frame != null) cancelAnimationFrame(frame)
        frame = null
        // Keep the warm renderer when a gesture crosses zero (the baked
        // front view). Never create a WebGL context per turn of the dial.
        if (document.querySelector('.figure-tools')) {
          clearTimeout(idle)
          idle = setTimeout(release, 3000)
          return
        }
        release()
        cache.clear()
      })
  }
}
