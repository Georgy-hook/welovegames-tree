import { getStroke } from 'perfect-freehand'
import { PAINT_MAX, PAINT_SIZE } from '../../shared/paint.mjs'
import { prefs } from '../prefs.js'

// Keep exact pixels for instant undo, including translucent edges left by
// the eraser. Fourteen 384px RGBA snapshots use less than 8 MiB in total.
const historyLimit = 14
const previewInterval = 180
const chunkSize = 192
const pngPrefix = 'data:image/png;base64,'

function snapshot(ctx) {
  const frame = ctx.getImageData(0, 0, PAINT_SIZE, PAINT_SIZE)
  for (let i = 3; i < frame.data.length; i += 4) {
    if (frame.data[i]) return frame
  }
  return null
}

function equal(a, b) {
  if (!a || !b) return a === b
  const left = new Uint32Array(a.data.buffer)
  const right = new Uint32Array(b.data.buffer)
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false
  return true
}

export function inkHistory(initial = null) {
  const entries = [initial]
  let index = 0
  return {
    get current() {
      return entries[index]
    },
    get canUndo() {
      return index > 0
    },
    get canRedo() {
      return index < entries.length - 1
    },
    step(delta) {
      if (delta !== 1 && delta !== -1) return false
      if (delta === 1 ? !this.canRedo : !this.canUndo) return false
      index += delta
      return true
    },
    push(frame) {
      // An eraser that missed the ink should not discard a valid redo.
      if (equal(entries[index], frame)) return false
      entries.splice(index + 1, Infinity, frame)
      if (entries.length > historyLimit) entries.shift()
      index = entries.length - 1
      return true
    },
  }
}

// The original PNG stays local. Only a dense drawing needs an alternative
// representation for the network, never a smaller or flattened canvas.
export function exportInk(canvas, png = canvas.toDataURL('image/png')) {
  let image = png
  if (image.length > PAINT_MAX) {
    for (const quality of [0.94, 0.8]) {
      const webp = canvas.toDataURL('image/webp', quality)
      if (!webp.startsWith('data:image/webp;base64,')) break
      if (webp.length < image.length) image = webp
      if (image.length <= PAINT_MAX) break
    }
  }
  return { image, tooLarge: image.length > PAINT_MAX }
}

// Only decode our own fixed-size, local PNGs. Ignore malformed storage,
// old sizes, and any remote URL before handing it to the browser.
export function validDraft(value, width = PAINT_SIZE, height = PAINT_SIZE) {
  if (!value?.startsWith(pngPrefix) || value.length > width * height * 6) return false
  try {
    const header = atob(value.slice(pngPrefix.length, pngPrefix.length + 32))
    const dimension = (n) => String.fromCharCode(0, 0, n >> 8, n & 255)
    return (
      header.startsWith('\x89PNG\r\n\x1a\n') &&
      header.slice(12) === 'IHDR' + dimension(width) + dimension(height)
    )
  } catch {
    return false
  }
}

function restore(ctx, frame) {
  if (frame) ctx.putImageData(frame, 0, 0)
  else ctx.clearRect(0, 0, PAINT_SIZE, PAINT_SIZE)
}

function renderStroke(ctx, line) {
  const outline = getStroke(line.points, {
    // Cover the antialiased edge too when erasing over the same stroke.
    size: line.eraser ? line.size + 2 : line.size,
    thinning: line.pen && !line.eraser ? 0.42 : 0,
    simulatePressure: false,
    streamline: 0.24,
    smoothing: 0.45,
    last: true,
  })
  restore(ctx, line.base)
  if (!outline.length) return
  ctx.globalCompositeOperation = line.eraser ? 'destination-out' : 'source-over'
  ctx.fillStyle = line.color
  ctx.beginPath()
  ctx.moveTo(...outline[0])
  for (let i = 1; i < outline.length; i++) ctx.lineTo(...outline[i])
  ctx.closePath()
  ctx.fill()
  ctx.globalCompositeOperation = 'source-over'
}

export function inkSurface(canvas, owner, settings) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const key = owner == null ? null : 'paint-draft-' + owner
  let saved = key && prefs.getItem(key)
  let history = inkHistory()
  let line = null
  let frame = 0
  let previewTimer = 0
  let loading = null
  let disposed = false
  let state = { image: '', tooLarge: false }
  function report() {
    if (!disposed)
      settings().onChange({
        ...state,
        loading: !!loading,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        drawing: !!line,
      })
  }
  function discard() {
    // A purchase in this tab must not discard a newer draft in another.
    if (key && saved && prefs.getItem(key) === saved) prefs.removeItem(key)
    saved = null
  }
  function commit(changed) {
    const png = history.current ? canvas.toDataURL('image/png') : ''
    if (changed && key) {
      if (!png) discard()
      else if (saved !== png) {
        prefs.setItem(key, png)
        saved = png
      }
    }
    if (disposed) return
    state = exportInk(canvas, png)
    report()
  }
  function ready() {
    loading = null
    delete canvas.dataset.paintLoading
    canvas.dataset.paintReady = ''
    commit(false)
  }
  restore(ctx, null)
  if (validDraft(saved)) {
    canvas.dataset.paintLoading = ''
    loading = new Image()
    report()
    loading.onload = () => {
      if (disposed) return
      ctx.drawImage(loading, 0, 0)
      history = inkHistory(snapshot(ctx))
      ready()
    }
    loading.onerror = () => {
      discard()
      ready()
    }
    loading.src = saved
  } else ready()

  function sample(event, bounds) {
    if (!bounds.width || !bounds.height) return
    // Let captured input run beyond the edge. Clamping to the
    // canvas itself would draw an unwanted line along its border.
    const x = ((event.clientX - bounds.left) * PAINT_SIZE) / bounds.width
    const y = ((event.clientY - bounds.top) * PAINT_SIZE) / bounds.height
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    const outside = x < 0 || y < 0 || x >= PAINT_SIZE || y >= PAINT_SIZE
    if (outside !== !!canvas.dataset.pastEdge) {
      if (outside) canvas.dataset.pastEdge = '1'
      else delete canvas.dataset.pastEdge
    }
    const prev = line.points.at(-1)
    if (prev && (prev[0] - x) ** 2 + (prev[1] - y) ** 2 < 0.25) return
    const pressure = line.pen && event.pressure > 0 ? Math.min(event.pressure, 1) : (prev?.[2] ?? 0.5)
    line.points.push([x, y, pressure])
    line.dirty = true
  }
  function flush() {
    if (!line.dirty) return
    renderStroke(ctx, line)
    line.dirty = false
    // Flatten only the active line's finished segments. Undo still covers
    // the whole gesture, and frame cost stays bounded for a long scribble.
    if (line.points.length >= chunkSize) {
      line.base = snapshot(ctx)
      line.points = [line.points.at(-1)]
    }
  }
  function preview() {
    previewTimer = 0
    if (!line) return
    flush()
    const image = !line.eraser || snapshot(ctx) ? canvas.toDataURL('image/png') : ''
    state = { image, tooLarge: image.length > PAINT_MAX }
    report()
  }
  function update() {
    frame = 0
    if (!line?.dirty) return
    flush()
    // One trailing preview even when the pointer pauses or draws just a dot.
    if (!previewTimer) previewTimer = setTimeout(preview, previewInterval)
  }
  function start(e) {
    const { color, size, eraser, disabled } = settings()
    const pen = e.pointerType === 'pen'
    const penEraser = pen && e.button === 5
    if (disabled || line || loading || !e.isPrimary || (e.button !== 0 && !penEraser)) return
    const bounds = canvas.getBoundingClientRect()
    if (!bounds.width || !bounds.height || !Number.isFinite(e.clientX) || !Number.isFinite(e.clientY))
      return
    canvas.setPointerCapture(e.pointerId)
    line = {
      id: e.pointerId,
      color,
      size,
      pen,
      eraser: eraser || penEraser,
      base: history.current,
      points: [],
    }
    sample(e, bounds)
    update()
    report()
  }
  function move(e) {
    if (!line || line.id !== e.pointerId) return
    const bounds = canvas.getBoundingClientRect()
    for (const point of e.getCoalescedEvents?.() || []) sample(point, bounds)
    sample(e, bounds)
    if (!frame && line.dirty) frame = requestAnimationFrame(update)
  }
  function finish(e) {
    if (!line || (e?.pointerId != null && line.id !== e.pointerId)) return
    if (frame) cancelAnimationFrame(frame)
    if (previewTimer) clearTimeout(previewTimer)
    frame = 0
    previewTimer = 0
    if (e?.type === 'pointerup') sample(e, canvas.getBoundingClientRect())
    flush()
    const id = line.id
    delete canvas.dataset.pastEdge
    line = null
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    commit(history.push(snapshot(ctx)))
  }
  function edit(delta) {
    if (disposed || loading || line || settings().disabled) return
    if (delta ? !history.step(delta) : !history.push(null)) return
    restore(ctx, history.current)
    commit(true)
  }
  const hide = () => {
    if (document.hidden) finish()
  }
  // A fling across a touch canvas can suppress the very next tap (e.g. Undo).
  // Own the stroke from touchstart, without affecting scrolling outside the paper.
  const touch = (e) => {
    if (e.cancelable) e.preventDefault()
  }
  canvas.addEventListener('touchstart', touch, { passive: false })
  const events = {
    pointerdown: start,
    pointermove: move,
    pointerup: finish,
    pointercancel: finish,
    lostpointercapture: finish,
  }
  for (const [type, handler] of Object.entries(events)) canvas.addEventListener(type, handler)
  window.addEventListener('blur', finish)
  window.addEventListener('pagehide', finish)
  document.addEventListener('visibilitychange', hide)
  return {
    undo: () => edit(-1),
    redo: () => edit(1),
    clear: () => edit(0),
    discard,
    finish,
    dispose() {
      disposed = true
      finish()
      if (loading) loading.onload = loading.onerror = null
      // Only the comparison key and saved PNG matter to a late discard.
      history = inkHistory()
      loading = state = null
      delete canvas.dataset.paintLoading
      delete canvas.dataset.paintReady
      for (const [type, handler] of Object.entries(events)) canvas.removeEventListener(type, handler)
      canvas.removeEventListener('touchstart', touch)
      window.removeEventListener('blur', finish)
      window.removeEventListener('pagehide', finish)
      document.removeEventListener('visibilitychange', hide)
    },
  }
}
