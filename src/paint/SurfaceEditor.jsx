import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { Rotate3D, ScanLine, Maximize2 } from 'lucide-react'
import { PAINT_SIZE, PAINT_WIDTH } from '../../shared/paint.mjs'
import { glassControls } from '../tree/glassControls.js'
import { surfaceDraft } from './surfaceDraft.js'
import { glassStroke, indexGlass } from './surfaceBrush.js'

function bindBrush(view, texture, host, settings, draft) {
  const ctx = texture.getContext('2d', { willReadFrequently: true })
  let shape, index, last, stroke, pen, radius
  function sample(point, pressure) {
    if (!point) {
      last = null
      return
    }
    const weight = pen && pressure > 0 ? 0.55 + 0.9 * Math.min(1, pressure) : 1
    point.radius = radius * weight
    // Do not bridge two disconnected pieces at a silhouette or a deep notch.
    stroke.line(last && last.distanceToSquared(point) < 0.0225 ? last : point, point)
    last = point
  }
  function flush(now) {
    if (stroke?.flush()) view.refresh(now)
  }
  return glassControls(host.querySelector(':scope > canvas'), view, {
    disabled: () => settings().disabled || host.dataset.render !== '3d',
    turning: () => settings().turning,
    start(hit, p, e) {
      const current = settings()
      if (!draft.begin()) return false
      if (shape !== current.shape) {
        index = indexGlass(view.geometry)
        shape = current.shape
      }
      const erase = current.eraser || (e.pointerType === 'pen' && e.button === 5)
      pen = e.pointerType === 'pen' && !erase
      radius = (current.size + (erase ? 2 : 0)) / PAINT_WIDTH
      stroke = glassStroke(index, ctx, current.color, erase)
      last = null
      sample(hit, p.pressure)
      flush()
      return true
    },
    sample,
    flush,
    commit() {
      flush()
      stroke = last = null
      draft.commit()
    },
  })
}

const SurfaceEditor = forwardRef(function SurfaceEditor(props, ref) {
  const host = useRef(null),
    texture = useRef(null),
    live = useRef(null),
    settings = useRef(props)
  const { t, owner, shape, day, disabled, turning, turn, eraser, ink, zoom } = props
  const [unavailable, fail] = useState(false)
  const [retry, reload] = useState(0)
  useLayoutEffect(() => {
    const prev = settings.current
    settings.current = props
    if (props.disabled || prev.shape !== props.shape) live.current?.controls?.finish()
  })
  useLayoutEffect(() => {
    const canvas = texture.current
    const session = {
      draft: surfaceDraft(
        canvas,
        owner,
        (s) => settings.current.onChange(s),
        () => live.current?.viewer?.refresh(),
      ),
    }
    live.current = session
    return () => {
      live.current = null
      session.controls?.finish()
      session.draft.dispose()
    }
  }, [owner])
  useImperativeHandle(ref, () => {
    const { undo, redo, clear, discard } = live.current.draft
    return { undo, redo, clear, discard }
  }, [owner])
  useLayoutEffect(() => {
    const session = live.current
    const root = host.current
    const canvas = texture.current
    const events = new AbortController()
    const failed = () => {
      if (events.signal.aborted) return
      session.controls?.dispose()
      session.controls = null
      session.viewer?.dispose()
      session.viewer = null
      fail(true)
    }
    import('../tree/paintGlass.js')
      .then(({ preparePreview }) => preparePreview(root, events.signal, failed))
      .then((view) => {
        if (events.signal.aborted) return view?.dispose()
        if (!view) return failed()
        session.viewer = view
        const { shape, day } = settings.current
        view.update({ shape, day, live: true, surface: true }, canvas)
        session.controls = bindBrush(view, canvas, root, () => settings.current, session.draft)
      })
      .catch(failed)
    return () => {
      events.abort()
      session.controls?.dispose()
      session.viewer?.dispose()
      session.viewer = session.controls = null
    }
  }, [owner, retry])
  useLayoutEffect(() => {
    live.current.viewer?.update({ shape, day, live: true, surface: true }, texture.current)
  }, [shape, day])
  const label = t(
    'Рисуй по стеклу. Стрелки поворачивают шарик, Home возвращает к виду спереди.',
    'Paint the glass. Use the arrow keys to rotate and Home for the front view.',
  )
  const reset = t('Вид спереди', 'Front view')
  const preview = t('Рассмотреть шарик', 'Enlarge preview')
  return (
    <div className="paint-room paint-stage" data-turn={turning || undefined} hidden={disabled}>
      <canvas hidden data-paint-texture="" ref={texture} width={PAINT_WIDTH} height={PAINT_SIZE} />
      <div key={retry} ref={host} data-surface-editor="" data-render="art" data-yaw="0">
        <canvas aria-label={label} tabIndex={disabled ? -1 : 0} />
      </div>
      {unavailable ? (
        <div className="paint-retry" role="status">
          <span>
            {t(
              'Не удалось открыть 3D. Можно рисовать на бумаге.',
              '3D is unavailable. You can still paint on paper.',
            )}
          </span>
          <button
            onClick={() => {
              fail(false)
              reload((n) => n + 1)
            }}
          >
            {t('Попробовать ещё раз', 'Try again')}
          </button>
        </div>
      ) : (
        <span className="glass-tip" aria-live="polite">
          {turning
            ? t('Поверни и выбери кисть', 'Turn, then pick the brush')
            : eraser
              ? t('Проведи по краске', 'Drag to erase')
              : t('Рисуй прямо на шарике', 'Paint right on the glass')}
        </span>
      )}
      <button
        className="paint-zoom"
        data-paint-zoom=""
        title={preview}
        aria-label={preview}
        disabled={ink.loading || ink.drawing || unavailable}
        onClick={zoom}
      >
        <Maximize2 size={16} aria-hidden />
      </button>
      <button
        className="glass-turn"
        data-paint-turn=""
        aria-pressed={turning}
        disabled={ink.drawing || unavailable}
        onClick={() => turn(!turning)}
        title={t(
          'Крути шарик мышью или пальцем. Можно зажать пробел.',
          'Drag to rotate. You can also hold Space.',
        )}
      >
        <Rotate3D aria-hidden size={20} />
        {t('Крутить', 'Rotate')}
      </button>
      <button
        className="glass-front"
        data-paint-front=""
        title={reset}
        aria-label={reset}
        disabled={ink.drawing || unavailable}
        onClick={() => live.current?.viewer?.turn(0, 0)}
      >
        <ScanLine aria-hidden size={18} />
        {t('Спереди', 'Front')}
      </button>
    </div>
  )
})

export default SurfaceEditor
