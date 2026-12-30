import { useLayoutEffect, useRef, useState, useEffect } from 'react'
import { LocateFixed } from 'lucide-react'
import { glassControls } from './glassControls.js'
import { printConnection } from './remoteArt'
import { paintShapes } from '../../shared/paint.mjs'
import { defaultLook } from '../../shared/baubles.mjs'
import { motif } from './mounts.js'
import { Bauble } from './Bauble'
import './paint-preview.css'

// Only the current inspection card has a GL context. Thumbnails keep their
// native decoder and the editor never exports a bitmap just to rotate it.
export default function PaintPreview({
  entry,
  shape,
  finish,
  day,
  reduced,
  onReady,
  onFailed,
  t,
  initialYaw = 0,
  onYaw,
}) {
  const box = useRef(null)
  const viewer = useRef(null)
  const current = useRef(null)
  const angle = useRef(initialYaw)
  const form = shape === 'classic' || paintShapes.includes(shape) ? shape : 'round'
  const source = motif(entry) || ''
  const separate =
    !!source && source !== entry.image && form === 'classic' && (!finish || finish === 'original')
  const update = (event) => {
    const node = box.current
    if (!node || !viewer.current || !current.current) return
    const face = node.querySelector(current.current.separate ? '[data-preview-source]' : '.bauble-face')
    if (event?.type === 'error' || face?.hasAttribute('data-print-error')) {
      viewer.current.update({ ...current.current, source: '' }, null)
      return
    }
    const image = face?.complete && face.naturalWidth ? face : null
    if (image && image.getAttribute('src') !== current.current.source && current.current.painted) return
    // A native, non-CORS retry can still display the artwork. Never send
    // it to the GL texture sampler or upload it at every rotation.
    const src = image?.getAttribute('src')
    if (src && /^https?:/.test(src) && !image.crossOrigin) {
      // Keep the viewer available for a successful online retry.
      viewer.current.update({ ...current.current, source: '', native: true }, null)
      return
    }
    viewer.current.update(src ? { ...current.current, source: src } : current.current, image)
  }
  useLayoutEffect(() => {
    current.current = {
      shape: form,
      finish,
      day: !!day,
      reduced,
      source,
      separate,
      key: entry.key,
      onYaw,
      surface: !!entry.surface,
      painted: !!entry.painted,
    }
    update()
  }, [form, finish, day, reduced, source, separate, entry.key, entry.surface, entry.painted, onYaw])

  useLayoutEffect(() => {
    const host = box.current
    if (!globalThis.WebGL2RenderingContext || globalThis.wlgSurface === null) return
    const events = new AbortController()
    let controls
    import('./paintGlass.js')
      .then(({ preparePreview }) => preparePreview(host, events.signal))
      .then((preview) => {
        if (!preview) return
        if (events.signal.aborted) return preview.dispose()
        viewer.current = preview
        update()
        if (!viewer.current) return
        if (angle.current) preview.turn((angle.current * Math.PI) / 180, 0)
        controls = glassControls(host.querySelector(':scope > canvas'), preview)
      })
      .catch(() => {
        if (!events.signal.aborted) host.dataset.render = 'art'
      })
    return () => {
      events.abort()
      controls?.dispose()
      viewer.current?.dispose()
      viewer.current = null
    }
  }, [])
  const reset = t('Вид спереди', 'Front view')
  return (
    <>
      <div className="paint-model">
        <span
          ref={box}
          data-paint-preview=""
          data-render="art"
          data-orbit=""
          data-yaw="0"
          onLoadCapture={(e) => {
            if (!entry.painted && !separate && e.target.classList.contains('bauble-face')) update(e)
          }}
        >
          <Bauble
            entry={entry}
            shape={form}
            finish={finish}
            readable
            onPaintLoad={(e) => {
              update(e)
              onReady?.()
            }}
            onPaintError={(e) => {
              update(e)
              onFailed?.()
            }}
          />
          {separate && (
            <img alt="" hidden data-preview-source="" src={source} onLoad={update} onError={update} />
          )}
          <canvas
            tabIndex={0}
            aria-label={t(
              'Поверни шарик мышью, пальцем или стрелками. Home вернёт вид спереди.',
              'Drag or use arrows to rotate. Press Home for the front view.',
            )}
          />
        </span>
      </div>
      {entry.key?.startsWith('twitch_') && (
        <span className="emote-unavailable" role="status">
          {t('Смайлик временно недоступен', 'Emote temporarily unavailable')}
        </span>
      )}
      <button
        type="button"
        className="glass-reset"
        data-view-front=""
        title={reset}
        aria-label={reset}
        onClick={() => viewer.current?.turn(0, 0)}
      >
        <LocateFixed aria-hidden size={20} />
      </button>
    </>
  )
}

// Keep the full resolution available even if 3D is unavailable.
export function Painting({
  ctx: { t, day, reduced, turns },
  entry,
  shape,
  finish,
  onPreview,
  item,
  editing,
}) {
  const [flat, unfold] = useState(false)
  const [failure, failed] = useState(null)
  const look = defaultLook(item ?? entry)
  const visible = !!entry.painted && !!entry.image
  const ready = () => onPreview?.(entry.key)
  const fail = () => {
    onPreview?.(null)
    failed(printConnection.attempt().revision)
  }
  useLayoutEffect(() => () => onPreview?.(null), [entry.key, onPreview])
  useEffect(() => {
    if (failure != null) return printConnection.recover(failure, () => failed(null))
  }, [failure])
  const original = flat && visible && !editing
  return (
    <div className="paint-room">
      {visible && failure != null ? null : original ? (
        <div className={entry.surface ? 'paint-flat paint-wrap' : 'paint-flat'}>
          <img
            className="paint-original"
            alt={t('Рисунок на шарике', 'Original artwork')}
            src={entry.image}
            onLoad={ready}
            onError={fail}
          />
        </div>
      ) : (
        <PaintPreview
          key={entry.key}
          initialYaw={item?.bagYaw ?? (item && turns?.target(item.id))}
          {...{ entry, day, reduced, t }}
          shape={shape ?? look.shape}
          finish={finish ?? look.finish}
          onReady={ready}
          onFailed={fail}
        />
      )}
      {visible &&
        (!editing || failure != null) &&
        (failure != null ? (
          <button onClick={() => failed(null)}>{t('Загрузить ещё раз', 'Retry')}</button>
        ) : (
          <button data-paint-original="" aria-pressed={original} onClick={() => unfold(!original)}>
            {original
              ? t('На шарике', 'On glass')
              : entry.surface
                ? t('Развёртка', 'Unwrap')
                : t('Рисунок', 'View art')}
          </button>
        ))}
    </div>
  )
}
