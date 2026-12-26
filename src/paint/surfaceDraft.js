import { PAINT_SIZE, PAINT_WIDTH } from '../../shared/paint.mjs'
import { prefs } from '../prefs.js'
import { exportInk, validDraft } from './ink.js'

// Keep one unpacked frame. A reversible byte delta works in either direction
// and includes both sides of the wrap seam, even on a translucent stroke.
const maxSteps = 24
const maxBytes = 10 * 1024 * 1024
const words = ({ data }) => new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4)

function delta(before, after) {
  const a = words(before)
  const b = words(after)
  let start = 0
  let end = a.length
  while (start < end && a[start] === b[start]) start++
  if (start === end) return null
  while (a[end - 1] === b[end - 1]) end--
  const diff = new Uint32Array(end - start)
  for (let i = 0; i < diff.length; i++) diff[i] = a[start + i] ^ b[start + i]
  return { start, diff }
}

function visible({ data }) {
  for (let i = 3; i < data.length; i += 4) if (data[i]) return true
  return false
}

function bytes(entry) {
  const urls = entry.png.length + (entry.png === entry.image ? 0 : entry.image.length)
  return urls * 2 + (entry.change?.diff.byteLength ?? 0)
}

export function surfaceDraft(canvas, owner, onChange, onTexture) {
  const key = owner == null ? null : 'paint-surface-' + owner
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const read = () => ctx.getImageData(0, 0, PAINT_WIDTH, PAINT_SIZE)
  ctx.clearRect(0, 0, PAINT_WIDTH, PAINT_SIZE)
  let frame = read()
  let saved = key && prefs.getItem(key)
  const entries = [{ png: '', image: '', tooLarge: false }]
  let index = 0
  let drawing = false
  let loading = null
  let disposed = false

  function report() {
    if (disposed) return
    const { image, tooLarge } = entries[index]
    onChange({
      surface: true,
      image,
      tooLarge,
      drawing,
      loading: !!loading,
      canUndo: index > 0,
      canRedo: index < entries.length - 1,
    })
  }

  function discard() {
    // A delayed purchase acknowledgement must not erase a newer tab's work.
    if (key && saved && prefs.getItem(key) === saved) prefs.removeItem(key)
    saved = null
    // The receipt can arrive before decoding finishes after a reload.
    if (loading) {
      loading.onload = loading.onerror = null
      loading = null
      report()
    }
  }

  function persist(png) {
    if (!key || png === saved) return
    if (!png) discard()
    else {
      prefs.setItem(key, png)
      saved = png
    }
  }

  function begin() {
    if (disposed || drawing || loading) return false
    drawing = true
    report()
    return true
  }

  function commit({ refreshed = false } = {}) {
    if (disposed || !drawing) return false
    drawing = false
    const next = read()
    const change = delta(frame, next)
    if (change) {
      const png = visible(next) ? canvas.toDataURL('image/png') : ''
      frame = next
      entries.splice(index + 1, Infinity, { change, png, ...exportInk(canvas, png) })
      // Include cached URLs in the budget. Retain at least one undo even
      // after clearing a particularly dense drawing.
      let total = entries.reduce((n, entry) => n + bytes(entry), 0)
      while (entries.length > 2 && (entries.length > maxSteps + 1 || total > maxBytes)) {
        total -= bytes(entries.shift())
        total -= entries[0].change.diff.byteLength
        entries[0].change = null
      }
      index = entries.length - 1
      persist(png)
    }
    if (!refreshed) onTexture()
    report()
    return !!change
  }

  function move(direction) {
    if (disposed || drawing || loading || !entries[index + direction]) return false
    const { start, diff } = entries[direction > 0 ? index + 1 : index].change
    const data = words(frame)
    for (let i = 0; i < diff.length; i++) data[start + i] ^= diff[i]
    index += direction
    ctx.putImageData(frame, 0, 0)
    persist(entries[index].png)
    onTexture()
    report()
    return true
  }

  function clear() {
    if (disposed || drawing || loading || !entries[index].png) return false
    ctx.clearRect(0, 0, PAINT_WIDTH, PAINT_SIZE)
    drawing = true
    return commit()
  }

  function dispose() {
    if (disposed) return
    disposed = true
    if (loading) loading.onload = loading.onerror = null
    if (drawing) {
      const last = read()
      if (delta(frame, last)) persist(visible(last) ? canvas.toDataURL('image/png') : '')
    }
    frame = loading = null
    entries.length = 0
  }

  if (validDraft(saved, PAINT_WIDTH)) {
    const image = new Image()
    loading = image
    image.onload = () => {
      if (disposed || loading !== image) return
      loading = null
      ctx.drawImage(image, 0, 0)
      frame = read()
      if (visible(frame)) entries[0] = { png: saved, ...exportInk(canvas, saved) }
      else discard()
      onTexture()
      report()
    }
    image.onerror = () => {
      if (disposed || loading !== image) return
      loading = null
      discard()
      onTexture()
      report()
    }
    image.src = saved
  }
  onTexture()
  report()
  return {
    begin,
    commit,
    undo: () => move(-1),
    redo: () => move(1),
    clear,
    discard,
    dispose,
    // Source pixels are read-only and valid only during the gesture.
    get base() {
      return drawing ? frame : null
    },
  }
}
