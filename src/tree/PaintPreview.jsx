import { useLayoutEffect, useRef, useState, useEffect } from 'react'
import { Rotate3D } from 'lucide-react'
import { glassControls } from './glassControls.js'
import { printConnection } from './remoteArt'
import { paintShapes } from '../../shared/paint.mjs'
import { Bauble } from './Bauble'
import './paint-preview.css'

// The native face is the only decoder. The editor and the fallback use the
// very same image that the GL preview uploads, including during a pen stroke.
export default function PaintPreview({ entry, shape, day, reduced, onReady, onFailed, t }) {
  const surface = !!entry?.surface
  const rotate = surface && !!entry.image
  const [front, setFront] = useState(true)
  const controls = useRef(null)
  const box = useRef(null)
  const viewer = useRef(null)
  const current = useRef(null)
  const form = shape === 'classic' || paintShapes.includes(shape) ? shape : 'round'
  const source = entry?.image || ''
  const update = (event) => {
    const node = box.current
    if (!node || !viewer.current) return
    const face = node.querySelector('.bauble-face')
    if (event?.type === 'error' || face?.hasAttribute('data-print-error')) {
      viewer.current.update({ ...current.current, source: '' }, null)
      return
    }
    const image = face?.complete && face.naturalWidth ? face : null
    if (image && image.getAttribute('src') !== current.current.source) return
    viewer.current.update(current.current, image)
  }
  useLayoutEffect(() => {
    current.current = { shape: form, day: !!day, reduced: !!reduced, source, surface, onFront: setFront }
    update()
  }, [form, day, reduced, source, surface])

  useLayoutEffect(() => {
    const host = box.current
    if (!globalThis.WebGL2RenderingContext || globalThis.wlgSurface === null) return
    const events = new AbortController()
    import('./paintGlass.js')
      .then(({ preparePreview }) => preparePreview(host, events.signal))
      .then((preview) => {
        if (!preview) return
        if (events.signal.aborted) return preview.dispose()
        viewer.current = preview
        update()
        if (surface) controls.current = glassControls(host.querySelector(':scope > canvas'), preview)
      })
      .catch(() => {
        if (!events.signal.aborted) host.dataset.render = 'art'
      })
    return () => {
      events.abort()
      controls.current?.dispose()
      controls.current = null
      viewer.current?.dispose()
      viewer.current = null
    }
  }, [surface])
  const flip =
    rotate && (front ? t?.('Показать обратную сторону', 'Show back') : t?.('Вид спереди', 'Front view'))
  return (
    <>
      <div className="paint-model">
        <span
          ref={box}
          data-paint-preview=""
          data-render="art"
          data-orbit={rotate || undefined}
          data-yaw="0"
          aria-hidden={!rotate || undefined}
        >
          <Bauble
            entry={entry}
            shape={form}
            onPaintLoad={(e) => {
              update(e)
              onReady?.()
            }}
            onPaintError={(e) => {
              update(e)
              onFailed?.()
            }}
          />
          <canvas
            tabIndex={rotate ? 0 : undefined}
            aria-label={
              rotate
                ? t?.(
                    'Поверни шарик мышью, пальцем или стрелками. Home вернёт вид спереди.',
                    'Drag or use arrows to rotate. Press Home for the front view.',
                  )
                : undefined
            }
          />
        </span>
      </div>
      {rotate && (
        <button
          className="glass-reset"
          data-view-front={front ? undefined : ''}
          data-view-back={front ? '' : undefined}
          title={flip}
          aria-label={flip}
          onClick={() => viewer.current?.turn(front ? Math.PI : 0, 0)}
        >
          <Rotate3D aria-hidden size={18} />
          {front ? t?.('Сзади', 'Show back') : t?.('Спереди', 'Front')}
        </button>
      )}
    </>
  )
}

// Keep the full resolution available even if 3D is unavailable.
export function Painting({ ctx: { t, day, reduced }, entry, shape, onPreview }) {
  const [flat, unfold] = useState(false)
  const [failure, failed] = useState(null)
  const visible = !!entry.image
  const ready = () => onPreview?.(entry.key)
  const fail = () => {
    onPreview?.(null)
    failed(printConnection.attempt().revision)
  }
  useLayoutEffect(() => () => onPreview?.(null), [entry.key, onPreview])
  useEffect(() => {
    if (failure != null) return printConnection.recover(failure, () => failed(null))
  }, [failure])
  const original = flat && visible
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
          {...{ entry, shape, day, reduced, t }}
          onReady={ready}
          onFailed={fail}
        />
      )}
      {visible &&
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
