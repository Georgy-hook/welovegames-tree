import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { Minus, Plus, RotateCcw, Upload } from 'lucide-react'
import { useServerTime } from '../Clock'
import {
  AVATAR_BASE64_LENGTH,
  AVATAR_LIMIT,
  AVATAR_SIDE,
  AVATAR_SOURCE_BYTES,
  AVATAR_SOURCE_PIXELS,
  AVATAR_WINDOW,
} from '../../shared/avatar.mjs'
import { HOUR } from '../../shared/draw.mjs'
import { photoIssue } from './photoFile.js'
import './crop.css'

const MAX_ZOOM = 4
const clamp = (n, low, high) => Math.min(high, Math.max(low, n))
const centered = { x: 0.5, y: 0.5, zoom: 1 }

const megabytes = AVATAR_SOURCE_BYTES / (1024 * 1024)
const megapixels = AVATAR_SOURCE_PIXELS / (1024 * 1024)
const hours = AVATAR_WINDOW / HOUR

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

export function PhotoUpload({
  t,
  onSelect,
  disabled,
  resets = [],
  clockOffset = 0,
  pending,
  ...buttonProps
}) {
  const input = useRef()
  const hint = useId()
  const now = useServerTime(clockOffset, resets)
  const active = resets.filter((time) => time > now)
  const left = Math.max(0, AVATAR_LIMIT - active.length)
  const locked = disabled || !left
  const next =
    !left &&
    new Date(Math.ceil((Math.min(...active) - clockOffset) / 1000) * 1000).toLocaleString(
      t('ru-RU', 'en-GB'),
      { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' },
    )
  return (
    <>
      <button
        type="button"
        {...buttonProps}
        disabled={locked}
        aria-describedby={hint}
        onClick={() => input.current.click()}
      >
        <Upload size={17} />
        {t('Загрузить фото', 'Upload photo')}
      </button>
      <input
        hidden
        ref={input}
        type="file"
        disabled={locked}
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          if (!locked && e.target.files.length === 1) onSelect(e.target.files[0])
          e.target.value = ''
        }}
      />
      <small id={hint} role="status" className="photo-limits">
        {left ? (
          <>
            <span>
              {t(
                `JPG, PNG, WebP · до ${megabytes} МБ и ${megapixels} Мп`,
                `JPG, PNG, WebP · up to ${megabytes} MB and ${megapixels} MP`,
              )}
            </span>{' '}
            <span>
              {t(
                `Осталось ${left} из ${AVATAR_LIMIT} загрузок за ${hours} ч`,
                `${left} of ${AVATAR_LIMIT} uploads left in ${hours}h`,
              )}
            </span>
          </>
        ) : (
          <>
            <span>
              {t('Следующая загрузка', 'Next upload')} · {next}
            </span>
            {pending && !disabled && (
              <span>
                {t(
                  'Отмените смену фото, чтобы сохранить остальные изменения.',
                  'Undo the photo change to save your other edits.',
                )}
              </span>
            )}
          </>
        )}
      </small>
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
    const reject = (reason) => {
      if (closed) return
      const { t, onClose, notify } = callbacks.current
      notify(
        reason === 'size'
          ? t(
              `Фото слишком большое. Выберите файл до ${megabytes} МБ.`,
              `Photo too large. Choose a file up to ${megabytes} MB.`,
            )
          : reason === 'pixels'
            ? t(
                `Уменьшите разрешение фото до ${megapixels} Мп.`,
                `Reduce the photo to ${megapixels} MP or less.`,
              )
            : t(
                'Не удалось открыть фото. Выберите JPG, PNG или WebP.',
                'Could not open this photo. Choose a JPG, PNG or WebP.',
              ),
      )
      onClose()
    }
    setLoaded(null)
    setFrame(centered)
    photo.onload = () => {
      if (closed) return
      if (!photo.naturalWidth || !photo.naturalHeight) return reject()
      if (photo.naturalWidth * photo.naturalHeight > AVATAR_SOURCE_PIXELS) return reject('pixels')
      source.current = photo
      setLoaded(file)
    }
    photo.onerror = reject
    photoIssue(file)
      .then((issue) => {
        if (closed) return
        if (issue) return reject(issue)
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
      output.width = output.height = AVATAR_SIDE
      drawCrop(output, source.current, frame)
      result = output.toDataURL('image/png')
      const prefix = 'data:image/png;base64,'
      if (!result.startsWith(prefix) || result.length > AVATAR_BASE64_LENGTH + prefix.length)
        throw Error()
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
