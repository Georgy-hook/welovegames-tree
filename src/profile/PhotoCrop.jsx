import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Minus, Plus, RotateCcw, Upload } from 'lucide-react'
import './crop.css'

const MAX_ZOOM = 4
const clamp = (n, low, high) => Math.min(high, Math.max(low, n))
const centered = { x: 0.5, y: 0.5, zoom: 1 }

async function isPhoto(file) {
  if (!file?.size || file.size > 10 * 1024 * 1024) return false
  // Check the header as well as the declared MIME before creating a local URL.
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const header = String.fromCharCode(...bytes)
  // Some mobile pickers and WebKit return an empty type for a real WebP.
  const formats = {
    'image/png': header.startsWith('\x89PNG\r\n\x1a\n'),
    'image/jpeg': bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
    'image/webp': header.startsWith('RIFF') && header.slice(8) === 'WEBP',
  }
  if (!file.type || file.type === 'application/octet-stream') return Object.values(formats).some(Boolean)
  return formats[file.type] === true
}

// Coordinates are fractions of the original, EXIF-oriented photo. Resizing or
// rotating the device must never change the area that will be sent to the profile.
function cropRect(image, { x, y, zoom }) {
  const width = image.naturalWidth,
    height = image.naturalHeight
  const side = Math.min(width, height) / zoom
  const left = clamp(x * width - side / 2, 0, width - side)
  const top = clamp(y * height - side / 2, 0, height - side)
  return { left, top, side, width, height }
}

function drawCrop(canvas, image, frame) {
  const { left, top, side } = cropRect(image, frame)
  const context = canvas.getContext('2d')
  context.imageSmoothingQuality = 'high'
  context.globalCompositeOperation = 'copy'
  context.drawImage(image, left, top, side, side, 0, 0, canvas.width, canvas.height)
}

function gesture(points) {
  const [a, b] = points.values()
  if (!b) return { ...a, distance: 0 }
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) }
}

export function PhotoUpload({ t, onSelect, ...buttonProps }) {
  const input = useRef()
  return (
    <>
      <button type="button" {...buttonProps} onClick={() => input.current.click()}>
        <Upload size={17} />
        {t('Загрузить фото', 'Upload photo')}
      </button>
      <input
        hidden
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          onSelect(e.target.files[0] || null)
          e.target.value = ''
        }}
      />
    </>
  )
}

export default function PhotoCrop({ file, t, onClose, onApply, notify }) {
  const root = useRef()
  const hint = useId()
  useEffect(() => {
    const dialog = root.current.closest('.dialog')
    const cancel = (e) => {
      e.preventDefault()
      callbacks.current.onClose()
    }
    dialog.addEventListener('cancel', cancel)
    return () => dialog.removeEventListener('cancel', cancel)
  }, [])
  const preview = useRef(null)
  const canvas = useRef(null)
  const source = useRef(null)
  const pointers = useRef(new Map())
  const callbacks = useRef()
  callbacks.current = { t, onClose, notify }
  const [loaded, setLoaded] = useState(null)
  const [frame, setFrame] = useState(centered)
  const ready = !!file && loaded === file

  useEffect(() => {
    let closed = false,
      url
    const photo = new Image()
    const reject = () => {
      if (closed) return
      const { t, onClose, notify } = callbacks.current
      notify(
        t('Выберите фото PNG, JPG или WebP до 10 МБ.', 'Choose a PNG, JPG or WebP photo up to 10 MB.'),
      )
      onClose()
    }
    setLoaded(null)
    setFrame(centered)
    photo.onload = () => {
      if (closed) return
      if (!photo.naturalWidth || !photo.naturalHeight) return reject()
      source.current = photo
      setLoaded(file)
    }
    photo.onerror = reject
    isPhoto(file)
      .then((valid) => {
        if (closed) return
        if (!valid) return reject()
        url = URL.createObjectURL(file)
        photo.src = url
      })
      .catch(reject)
    return () => {
      closed = true
      pointers.current.clear()
      source.current = null
      photo.onload = photo.onerror = null
      photo.removeAttribute('src')
      if (url) URL.revokeObjectURL(url)
    }
  }, [file])

  useLayoutEffect(() => {
    if (!ready) return
    try {
      drawCrop(canvas.current, source.current, frame)
    } catch {
      const { t, onClose, notify } = callbacks.current
      notify(
        t(
          'Не удалось открыть фото. Выберите файл поменьше.',
          'Could not open this photo. Try a smaller image.',
        ),
      )
      onClose()
    }
  }, [frame, ready])
  useEffect(() => {
    if (ready) {
      preview.current.closest('.dialog')?.scrollTo(0, 0)
      preview.current.focus({ preventScroll: true })
    }
  }, [ready])

  // Hold the original pixel under the pointer while zooming. Pinching also
  // translates the crop when the midpoint of the two touches moves.
  function transform(targetZoom, start = { x: 0.5, y: 0.5 }, end = start) {
    const photo = source.current
    if (!photo) return
    setFrame((last) => {
      const current = cropRect(photo, last)
      const zoom = clamp(
        typeof targetZoom === 'function' ? targetZoom(last.zoom) : (targetZoom ?? last.zoom),
        1,
        MAX_ZOOM,
      )
      const side = (current.side * last.zoom) / zoom
      const center = (offset, from, to, length) =>
        (clamp(offset + from * current.side - to * side, 0, length - side) + side / 2) / length
      return {
        x: center(current.left, start.x, end.x, current.width),
        y: center(current.top, start.y, end.y, current.height),
        zoom,
      }
    })
  }
  function position(e) {
    const box = preview.current.getBoundingClientRect()
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height }
  }
  useEffect(() => {
    const node = preview.current
    if (!ready) return
    function wheel(e) {
      if (e.ctrlKey || e.metaKey || !e.deltaY) return
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 120 : 1)
      if ((delta > 0 && frame.zoom === 1) || (delta < 0 && frame.zoom === MAX_ZOOM)) return
      e.preventDefault()
      transform((zoom) => zoom * Math.exp(-clamp(delta, -200, 200) * 0.002), position(e))
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [ready, frame.zoom])

  // Captured touch coordinates become invalid when the frame rotates/resizes.
  useEffect(() => {
    if (!ready) return
    const resize = () => pointers.current.clear()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [ready])
  function down(e) {
    if (e.button !== 0 || pointers.current.size >= 2) return
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, position(e))
  }
  function move(e) {
    const points = pointers.current
    if (!points.has(e.pointerId)) return
    const from = gesture(points)
    points.set(e.pointerId, position(e))
    const to = gesture(points)
    transform(
      from.distance > 0.01 ? (zoom) => (zoom * to.distance) / from.distance : undefined,
      from,
      to,
    )
  }
  function release(e) {
    pointers.current.delete(e.pointerId)
  }
  function key(e) {
    if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return
    const step = e.shiftKey ? 0.1 : 0.025
    const offset = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[e.key]
    if (offset) transform(undefined, { x: 0, y: 0 }, { x: offset[0], y: offset[1] })
    else if (e.key === 'Home') setFrame(centered)
    else if (e.key === '+' || e.key === '=') transform(frame.zoom + 0.1)
    else if (e.key === '-') transform(frame.zoom - 0.1)
    else return
    e.preventDefault()
  }
  function apply() {
    if (!ready || !source.current) return
    let result
    try {
      // The server stores 128px WebP. A single lossless 128px RGBA frame
      // preserves alpha and fits its 128 KiB input budget even for noisy photos.
      const output = document.createElement('canvas')
      output.width = output.height = 128
      drawCrop(output, source.current, frame)
      result = output.toDataURL('image/png')
      if (!result.startsWith('data:image/png;base64,') || result.length > 174786) throw Error()
    } catch {
      notify(
        t(
          'Не удалось подготовить фото. Выберите другой файл.',
          'Could not crop the photo. Choose another file.',
        ),
      )
      return
    }
    onApply(result)
    onClose()
  }
  return (
    <div
      ref={root}
      className="photo-crop"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          onClose()
        }
      }}
    >
      {ready ? (
        <button
          type="button"
          ref={preview}
          className="photo-crop-frame"
          aria-label={t(
            'Кадр аватара. Стрелки перемещают фото, плюс и минус меняют масштаб.',
            'Avatar crop. Use arrow keys to move the photo and plus or minus to zoom.',
          )}
          aria-describedby={hint}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
          onKeyDown={key}
          onClick={(e) => {
            if (e.detail === 0) apply()
          }}
        >
          <canvas ref={canvas} width="512" height="512" aria-hidden="true" />
        </button>
      ) : (
        <div className="photo-crop-frame" role="status">
          {t('Открываем фото…', 'Opening photo…')}
        </div>
      )}
      <div className="photo-crop-controls">
        <p id={hint}>{t('Перетащите фото внутри круга', 'Drag the photo inside the circle')}</p>
        <div className="photo-crop-tools">
          <span>
            {t('Масштаб', 'Zoom')} {Math.round(frame.zoom * 100)}%
          </span>
          <button type="button" disabled={!ready} onClick={() => setFrame(centered)}>
            <RotateCcw size={16} />
            {t('Сброс', 'Reset')}
          </button>
        </div>
        <div className="photo-crop-range">
          <button
            type="button"
            disabled={!ready || frame.zoom <= 1}
            aria-label={t('Уменьшить', 'Zoom out')}
            onClick={() => transform(frame.zoom - 0.25)}
          >
            <Minus size={20} />
          </button>
          <input
            type="range"
            min={100}
            max={MAX_ZOOM * 100}
            value={Math.round(frame.zoom * 100)}
            aria-label={t('Масштаб', 'Zoom')}
            aria-valuetext={Math.round(frame.zoom * 100) + '%'}
            disabled={!ready}
            onChange={(e) => transform(Number(e.target.value) / 100)}
          />
          <button
            type="button"
            disabled={!ready || frame.zoom >= MAX_ZOOM}
            aria-label={t('Увеличить', 'Zoom in')}
            onClick={() => transform(frame.zoom + 0.25)}
          >
            <Plus size={20} />
          </button>
        </div>
        <div className="photo-crop-actions">
          <button type="button" className="btn soft" onClick={onClose}>
            {t('Отмена', 'Cancel')}
          </button>
          <button type="button" className="btn" disabled={!ready} onClick={apply}>
            {t('Применить', 'Apply')}
          </button>
        </div>
      </div>
    </div>
  )
}
