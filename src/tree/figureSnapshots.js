// One WebGL work surface per page. The visible canvases retain 2D copies
// independently of the renderer, including after the GPU has been released.
const pending = new Map()
const cache = new Map()
const capacity = 12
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

async function prepare(job) {
  const { createFigureView } = await import('./figureView.js')
  if (surface !== job) return
  const { canvas, controller } = job
  const { signal } = controller
  // createFigureView applies DPR itself. Keep the actual backing store
  // near 184 x 252 even on a high-density phone.
  const ratio = window.devicePixelRatio || 1
  Object.assign(canvas.style, {
    position: 'fixed',
    visibility: 'hidden',
    pointerEvents: 'none',
    left: '0',
    top: '0',
    width: Math.round(184 / ratio) + 'px',
    height: Math.round(252 / ratio) + 'px',
  })
  canvas.addEventListener('webglcontextlost', () => fail(job), { signal })
  // The viewer sets a CSS floor position on its parent. Keep it local.
  const host = document.createElement('div')
  host.style.position = 'fixed'
  host.append(canvas)
  document.body.append(host)
  const view = await createFigureView(canvas, signal, 'field')
  if (signal.aborted) return view.dispose()
  job.view = view
  schedule()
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

function snapshot({ id, angle, key }) {
  let saved = cache.get(key)
  if (saved) cache.delete(key)
  else {
    const { canvas, view } = surface
    delete canvas.dataset.figureReady
    view.show(id, angle)
    if (
      canvas.dataset.figureId !== id ||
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
        prepare(job).catch(() => fail(job))
      }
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
    idle = setTimeout(release, 3000)
  }
}

function schedule() {
  frame ??= requestAnimationFrame(flush)
}

export function requestFigure(target, id, angle) {
  users++
  pending.set(target, { id, angle, key: id + ':' + angle })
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
