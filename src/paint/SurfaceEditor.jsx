import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { Ban, Brush, Eraser, Hand, LocateFixed, Maximize2 } from 'lucide-react'
import { PAINT_SIZE, PAINT_WIDTH } from '../../shared/paint.mjs'
import { glassControls } from '../tree/glassControls.js'
import { surfaceDraft } from './surfaceDraft.js'
import { glassStroke, indexGlass } from './surfaceBrush.js'

const weight = (pen, pressure) => (pen && pressure > 0 ? 0.55 + 0.9 * Math.min(1, pressure) : 1)
const erasing = (tool, event) => tool.eraser || (event.pointerType === 'pen' && event.button === 5)

function bindBrush(view, texture, host, settings, draft) {
  const cursor = host.querySelector('[data-paint-cursor]')
  const scratch = {}
  const ctx = texture.getContext('2d', { willReadFrequently: true })
  let shape, index, last, stroke, pen, radius, erase
  function sample(point, pressure) {
    if (!point) {
      last = null
      return
    }
    point.radius = radius * weight(pen, pressure)
    // Do not bridge two disconnected pieces at a silhouette or a deep notch.
    stroke.line(last && last.distanceToSquared(point) < 0.0225 ? last : point, point)
    last = point
  }
  function flush(now) {
    if (stroke?.flush()) view.refresh(now)
  }
  return glassControls(host.querySelector(':scope > canvas'), view, {
    disabled: () => settings().disabled || settings().ink.loading || host.dataset.render !== '3d',
    turning: () => settings().turning,
    // Project the same world-space diameter used by glassStroke. The
    // element lives beside the canvas, never in the exported texture.
    cursor(p, inside, event, pressed) {
      if (!p) {
        if (cursor.dataset.paintCursor !== 'hidden') cursor.dataset.paintCursor = 'hidden'
        return
      }
      const tool = settings()
      const rubber = stroke ? erase : erasing(tool, event)
      const stylus = stroke ? pen : event.pointerType === 'pen' && !rubber
      const r = stroke ? radius : (tool.size + (rubber ? 2 : 0)) / PAINT_WIDTH
      cursor.style.width = (200 * r * weight(stylus, p.pressure)) / (view.span ?? 1.09) + '%'
      cursor.style.left = 100 * p.x + '%'
      cursor.style.top = 100 * p.y + '%'
      const state = inside ? 'inside' : 'outside'
      const icon = inside ? (rubber ? 'eraser' : 'brush') : pressed ? 'stop' : 'rotate'
      if (cursor.dataset.paintCursor !== state) cursor.dataset.paintCursor = state
      if (cursor.dataset.tool !== icon) cursor.dataset.tool = icon
      cursor.toggleAttribute('data-touch', event.pointerType === 'touch')
      cursor.toggleAttribute('data-below', p.y < 0.25)
      cursor.toggleAttribute('data-left', p.x > 0.8)
    },
    start(hit, p, e) {
      const current = settings()
      if (!draft.begin()) return false
      if (shape !== current.shape) {
        index = indexGlass(view.geometry, index)
        shape = current.shape
      }
      erase = erasing(current, e)
      pen = e.pointerType === 'pen' && !erase
      radius = (current.size + (erase ? 2 : 0)) / PAINT_WIDTH
      stroke = glassStroke(index, ctx, current.color, erase, draft.base, scratch)
      last = null
      sample(hit, p.pressure)
      return true
    },
    sample,
    flush,
    commit() {
      flush()
      stroke = last = null
      // flush() already requested the upload, including a final point
      // arriving between the last animation frame and pointerup.
      draft.commit({ refreshed: true })
    },
  })
}

const SurfaceEditor = forwardRef(function SurfaceEditor(props, ref) {
  const host = useRef(null),
    texture = useRef(null),
    live = useRef(null),
    settings = useRef(props)
  const { t, owner, shape, day, disabled, turning, eraser, ink, zoom, fail, unavailable } = props
  const [retry, reload] = useState(0)
  useLayoutEffect(() => {
    const prev = settings.current
    settings.current = props
    if (props.disabled || prev.shape !== props.shape || prev.turning !== props.turning)
      live.current?.controls?.finish()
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
    return {
      undo,
      redo,
      clear,
      discard,
      face(degrees) {
        const view = live.current?.viewer
        if (view) view.turn((degrees * Math.PI) / 180, view.angle.pitch)
      },
      get yaw() {
        const angle = live.current?.viewer?.angle.yaw ?? 0
        return (360 + Math.round((angle * 180) / Math.PI)) % 360
      },
    }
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
  }, [owner, retry, fail])
  useLayoutEffect(() => {
    live.current.viewer?.update({ shape, day, live: true, surface: true }, texture.current)
  }, [shape, day])
  const label = t(
    'Рисуй по стеклу. Стрелки поворачивают шарик, Home возвращает вид спереди.',
    'Paint the glass. Arrow keys turn the ornament, Home resets.',
  )
  const hint = t(
    'Чтобы повернуть шарик, потяни фон или зажми пробел либо правую кнопку мыши. На телефоне тяни двумя пальцами.',
    'To rotate, drag the background, hold Space or right-drag. On a touchscreen use two fingers.',
  )
  const reset = t('Вид спереди', 'Front view')
  const preview = t('Рассмотреть шарик', 'Enlarge preview')
  return (
    <div className="paint-room paint-stage" data-turn={turning || undefined} hidden={disabled}>
      <canvas hidden data-paint-texture="" ref={texture} width={PAINT_WIDTH} height={PAINT_SIZE} />
      <div key={retry} ref={host} data-surface-editor="" data-render="art" data-yaw="0">
        <canvas aria-label={label} aria-description={hint} tabIndex={disabled ? -1 : 0} />
        <span data-paint-cursor="hidden" aria-hidden="true" style={{ '--ink-color': props.color }}>
          <span>
            <Brush size={15} />
            <Eraser size={15} />
            <Ban size={15} />
            <Hand size={15} />
          </span>
        </span>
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
            ? t('Потяни шарик для поворота', 'Drag the ornament to rotate')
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
        className="glass-front"
        data-paint-front=""
        title={reset}
        aria-label={reset}
        disabled={ink.drawing || unavailable}
        onClick={() => live.current?.viewer?.turn(0, 0)}
      >
        <LocateFixed aria-hidden size={20} />
      </button>
    </div>
  )
})

export default SurfaceEditor
