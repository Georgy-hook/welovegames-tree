import { useLayoutEffect, useRef, useState, useEffect } from 'react'
import { printConnection } from './remoteArt'
import { paintShapes } from '../../shared/paint.mjs'
import { Bauble } from './Bauble'
import './paint-preview.css'

// The native face is the only decoder. The editor and the fallback use the
// very same image that the GL preview uploads, including during a pen stroke.
export default function PaintPreview({ entry, shape, day, reduced, onReady, onFailed }) {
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
    current.current = { shape: form, day: !!day, reduced: !!reduced, source }
    update()
  }, [form, day, reduced, source])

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
      })
      .catch(() => {
        if (!events.signal.aborted) host.dataset.render = 'art'
      })
    return () => {
      events.abort()
      viewer.current?.dispose()
      viewer.current = null
    }
  }, [])
  return (
    <span ref={box} data-paint-preview="" data-render="art" aria-hidden="true">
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
      <canvas />
    </span>
  )
}

// A 30px ornament on the tree is too small to read. Open the unwrapped
// drawing in place so the full resolution is available to the viewer.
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
      <div className={original ? 'paint-flat' : undefined}>
        {visible && failure != null ? null : original ? (
          <img
            className="paint-original"
            alt={t('Рисунок на шарике', 'Original artwork')}
            src={entry.image}
            onLoad={ready}
            onError={fail}
          />
        ) : (
          <PaintPreview {...{ entry, shape, day, reduced }} onReady={ready} onFailed={fail} />
        )}
      </div>
      {visible &&
        (failure != null ? (
          <button onClick={() => failed(null)}>{t('Загрузить ещё раз', 'Retry')}</button>
        ) : (
          <button data-paint-original="" aria-pressed={original} onClick={() => unfold(!original)}>
            {original ? t('На шарике', 'On glass') : t('Рисунок', 'View art')}
          </button>
        ))}
    </div>
  )
}
