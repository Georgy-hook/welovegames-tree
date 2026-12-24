import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Shuffle, ChevronRight, MapPin, RotateCcw } from 'lucide-react'
import { art } from '../session'
import { playFx } from '../music/effects.js'
import { holdDrag } from './dragOrnament.js'
import {
  onStrand,
  pullStyle,
  shuffleTinsel,
  branchHooks,
  strandAnchors,
  tinselPath,
  withPin,
} from './tinselPath.js'
import { growth } from './growth'
import { arrangeView } from './layout.js'
import Tree from './Tree'
import { Topper, useCanopy, useSurface } from './Canopy'
import './tinsel.css'

function thread(canvas, detail) {
  canvas?.dispatchEvent(new CustomEvent('fir-thread', { detail }))
}

const chime = () => playFx('glass', { scope: 'tree', volume: 0.8, rate: 1.13 })

export function useTinselDrag({ ctx, model, tree, ref, own, selected, choosing, busy }) {
  const grip = useRef()
  const pending = useRef(false)
  useLayoutEffect(() => () => grip.current?.(), [model, own, selected, choosing, busy])
  const [guides, guide] = useState(null)
  const hints = guides?.hooks.map((p) => (
    <span
      key={p.x + '/' + p.y}
      className="tinsel-guide"
      aria-hidden="true"
      data-match={p === guides.match || undefined}
      style={{ left: p.x + '%', top: p.y + '%' }}
    />
  ))
  function start(e, glass) {
    if (!own || !tree.tinsel?.turns || pending.current || !ref.current) return false
    const box = ref.current.getBoundingClientRect()
    const canvas = ref.current.querySelector('.winter-fir canvas')
    const { clientX, clientY } = e
    if (glass) {
      if (e.pointerType === 'mouse') return false
      const r = glass.getBoundingClientRect()
      if (
        Math.hypot(clientX - r.left - r.width / 2, clientY - r.top - r.height / 2) <=
        Math.max(13, r.width / 2)
      )
        return false
    }
    if (!onStrand(canvas?.tinselPath, box, clientX, clientY)) return false
    const pinned = !!tree.tinsel.pins?.length
    const handles = pinned ? strandAnchors(canvas.tinselPath, tree.tinsel.pins) : []
    const nearest = (points, x, y) =>
      points.reduce((best, p) => {
        const d = Math.hypot(
          box.left + (p.x / 100) * box.width - x,
          box.top + (p.y / 100) * box.height - y,
        )
        return !best || d < best.d ? { d, point: p } : best
      }, null)
    const handle = nearest(handles, clientX, clientY)?.point
    const hooks = branchHooks(model, handle, handles)
    let match
    const style = (p, show = false) => {
      if (!pinned)
        return pullStyle(
          tree.tinsel,
          (p.clientX - clientX) / box.width,
          (p.clientY - clientY) / box.height,
        )
      const target = nearest(hooks, p.clientX, p.clientY)
      const next =
        target &&
        target.d <= Math.max(26, box.height * 0.12) &&
        Math.hypot(p.clientX - clientX, p.clientY - clientY) >= 6
          ? target.point
          : null
      if (show && match !== next) {
        match = next
        guide({ hooks, match })
      }
      return next ? withPin(tree.tinsel, handle.slot, next) : tree.tinsel
    }
    const reset = () => thread(canvas, null)
    grip.current = holdDrag(e, {
      onPick() {
        chime()
      },
      onMove(p) {
        thread(canvas, style(p, true))
      },
      onCancel() {
        guide(null)
        reset()
      },
      async onRelease(p) {
        guide(null)
        const { clientX: x, clientY: y } = p
        if (x < box.left - 16 || x > box.right + 16 || y < box.top - 16 || y > box.bottom + 16)
          return reset()
        if (Math.hypot(x - clientX, y - clientY) < 6) {
          reset()
          // Let the browser finish the touch gesture before placing a range
          // input under the finger. A delayed synthetic click can move it.
          const show = () => {
            if (canvas.isConnected && canvas.closest('.view[data-view="my"]')) ctx.open('tinsel')
          }
          if (p.pointerType === 'touch') setTimeout(show, 90)
          else requestAnimationFrame(show)
          return
        }
        const update = style(p)
        if (update === tree.tinsel) return reset()
        pending.current = true
        thread(canvas, update)
        try {
          await ctx.act({ type: 'tinsel', ...update })
          if (canvas.isConnected && !ref.current?.closest('[inert],[data-modal]')) chime()
        } catch {
          /* The session displays the server message. */
        } finally {
          pending.current = false
          reset()
        }
      },
    })
    return !!grip.current
  }
  return { start, hints }
}

export function TinselButton({ ctx }) {
  const { t, me, open } = ctx
  return (
    <button type="button" className="tinsel-open" onClick={() => open('tinsel')}>
      <img alt="" width="34" height="34" src={art('ribbon')} />
      <span>{t('Мишура', 'Tinsel')}</span>
      <small>{me.tinsel?.turns ? t('Перевесить', 'Rehang') : t('Надеть', 'Add')}</small>
      <ChevronRight size={17} aria-hidden="true" />
    </button>
  )
}

function Preview({ ctx, value, pinsMode, slot, select, update, busy, unavailable, fail }) {
  const { me, day, snow, lookup, t } = ctx
  const root = useRef()
  const initial = useRef(value)
  const { seed, height, species, crown, color, secondary, tips, items, topper } = me
  // Keep the 3D canopy, lamps and fitted glass intact while the sliders move.
  const model = useMemo(
    () => ({
      ...growth({ seed, height, species, crown, color, secondary, tips, tinsel: initial.current }),
      treeKey: 'my',
    }),
    [seed, height, species, crown, color, secondary, tips],
  )
  const { surface, capture } = useSurface(model)
  const { positions, diameter } = useMemo(() => arrangeView(items, model), [items, model])
  const { mounted } = useCanopy(surface, positions, diameter)
  const decorations = useMemo(
    () => ({
      topper: topper || 'gold',
      items: mounted.map(({ item, point }) => ({
        id: item.id,
        shape: item.shape || 'classic',
        entry: lookup(item),
        point,
      })),
      diameter,
      surface,
    }),
    [topper, lookup, mounted, diameter, surface],
  )
  useLayoutEffect(() => {
    const renderer = root.current.querySelector('.winter-fir')
    if (!renderer) return
    const sync = () => {
      const canvas = renderer.querySelector('canvas')
      if (!canvas || canvas.hasAttribute('data-tinsel-error') || canvas.hidden) fail(true)
      else if (canvas.hasAttribute('data-tinsel')) {
        fail(false)
        thread(canvas, value)
      }
    }
    const observer = new MutationObserver(sync)
    observer.observe(renderer, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-tinsel-error', 'data-tinsel', 'hidden'],
    })
    sync()
    return () => observer.disconnect()
  }, [value, fail])
  const handles = useMemo(
    () => (pinsMode ? strandAnchors(tinselPath(model, value, surface), value.pins) : []),
    [model, value, surface, pinsMode],
  )
  const picked = handles.find((h) => h.slot === slot)
  const hooks = branchHooks(model, picked, handles)
  function attach(hook) {
    update(withPin(value, slot, hook))
    chime()
    select(null)
    root.current
      .querySelector('.tinsel-anchor[data-slot="' + slot + '"]')
      ?.focus({ preventScroll: true })
  }
  return (
    <div className="fir-portrait tinsel-preview" ref={root}>
      <div>
        <Tree
          tree={me}
          model={model}
          day={day}
          snow={snow}
          decorations={decorations}
          onSurface={capture}
        />
        <Topper surface={surface} value={topper || 'gold'} t={t} interactive={false} />
        {!unavailable &&
          handles.map((h, i) => (
            <button
              type="button"
              className="tinsel-anchor"
              key={h.slot}
              data-slot={h.slot}
              disabled={busy}
              data-fixed={h.pinned || undefined}
              aria-label={
                t('Крепление ', 'Anchor ') + (i + 1) + (h.pinned ? t(', закреплено', ', pinned') : '')
              }
              style={{ left: h.x + '%', top: h.y + '%' }}
              aria-pressed={h.slot === slot}
              onClick={() => select(slot === h.slot ? null : h.slot)}
            >
              <span aria-hidden="true">{i + 1}</span>
            </button>
          ))}
        {!unavailable &&
          hooks.map((p, i) => (
            <button
              type="button"
              key={p.x + '/' + p.y}
              data-x={p.x}
              data-y={p.y}
              disabled={busy}
              className="tinsel-hook"
              aria-label={t('Закрепить на ветке ', 'Attach on branch ') + (i + 1)}
              style={{ left: p.x + '%', top: p.y + '%' }}
              onClick={() => attach(p)}
            >
              <span aria-hidden="true">+</span>
            </button>
          ))}
      </div>
      {unavailable && (
        <small role="status">
          {t(
            '3D-просмотр недоступен. Настройки можно сохранить.',
            '3D preview unavailable. You can still save your settings.',
          )}
        </small>
      )}
    </div>
  )
}

export function TinselEditor({ ctx }) {
  const { t, me, act, open } = ctx
  const [value, set] = useState(() => (me.tinsel?.turns ? me.tinsel : shuffleTinsel(me)))
  const [busy, wait] = useState(false)
  const [pinsMode, pin] = useState(false)
  const [unavailable, fail] = useState(false)
  const [slot, select] = useState(null)
  const [undo, remember] = useState([])
  const pinned = !!value.pins?.length
  function update(next) {
    remember((old) => [...old.slice(-19), value])
    set(next)
  }
  async function save(next) {
    if (busy) return
    wait(true)
    try {
      await act({ type: 'tinsel', ...next })
      chime()
      open(null)
    } catch {
      wait(false)
    }
  }
  function range(name, label, max, unit = '') {
    return (
      <label className="tinsel-range">
        <span>{label}</span>
        <b aria-hidden="true">
          {value[name]}
          {unit}
        </b>
        <input
          type="range"
          name={name}
          min={name === 'turns' ? 1 : 0}
          max={max}
          value={value[name]}
          aria-valuetext={value[name] + unit}
          disabled={busy || (pinned && name !== 'sag')}
          onChange={(e) => set({ ...value, [name]: e.target.valueAsNumber })}
          onPointerUp={chime}
        />
      </label>
    )
  }
  return (
    <div className="tinsel-editor" data-pins={pinsMode || undefined}>
      <Preview
        ctx={ctx}
        value={value}
        pinsMode={pinsMode}
        slot={slot}
        select={select}
        update={update}
        busy={busy}
        unavailable={unavailable}
        fail={fail}
      />
      <div className="tinsel-controls">
        <button
          type="button"
          className="btn soft tinsel-pins"
          aria-pressed={pinsMode}
          disabled={busy || (unavailable && !pinsMode && !pinned)}
          onClick={() => {
            select(null)
            pin(!pinsMode)
          }}
        >
          <MapPin size={17} aria-hidden="true" />
          {pinsMode ? t('К узору', 'Pattern') : t('Точки крепления', 'Anchor points')}
        </button>
        {pinsMode ? (
          <div className="tinsel-tools">
            <button
              type="button"
              className="btn soft"
              disabled={busy || !undo.length}
              onClick={() => {
                set(undo.at(-1))
                remember(undo.slice(0, -1))
                select(null)
              }}
            >
              <RotateCcw size={16} />
              {t('Отменить', 'Undo')}
            </button>
            <button
              type="button"
              className="btn soft"
              disabled={busy || !pinned}
              onClick={() => {
                update(
                  value.pins.some((p) => p.slot === slot)
                    ? withPin(value, slot, null)
                    : { ...value, pins: [] },
                )
                select(null)
              }}
            >
              {value.pins?.some((p) => p.slot === slot)
                ? t('Открепить', 'Unpin')
                : t('Сбросить все', 'Clear pins')}
            </button>
          </div>
        ) : (
          <>
            {range('turns', t('Витки', 'Loops'), 5)}
            {range('sag', t('Провисание', 'Drape'), 100, '%')}
            {range('phase', t('Поворот', 'Rotation'), 359, '°')}
            <button
              type="button"
              className="btn soft tinsel-shuffle"
              disabled={busy}
              onClick={() => update(shuffleTinsel(me, value))}
            >
              <Shuffle size={17} aria-hidden="true" />
              {t('Случайный узор', 'Shuffle pattern')}
            </button>
          </>
        )}
      </div>
      <p aria-live="polite">
        {unavailable
          ? t(
              'Чтобы выбрать ветки, откройте ёлку в браузере с поддержкой WebGL 2 или повторите попытку позже.',
              'To choose branches, use a browser with WebGL 2 or try again later.',
            )
          : pinsMode
            ? slot
              ? t(
                  'Выберите ветку с плюсом. Остальные крепления останутся на месте.',
                  'Choose a branch marked +. The other anchors stay in place.',
                )
              : t(
                  'Нажмите на номер, затем на ветку с плюсом. Зелёным отмечены ваши крепления.',
                  'Pick a number, then a branch marked +. Your pins are green.',
                )
            : pinned
              ? t(
                  'Чтобы изменить витки и поворот, сбросьте крепления. Случайный узор тоже заменит их.',
                  'Clear your pins to adjust loops and rotation. Shuffling also replaces them.',
                )
              : t(
                  'Потяните мишуру на своей ёлке, чтобы перевесить её. Удерживайте на месте, чтобы открыть настройки.',
                  'Drag the tinsel on your tree to rearrange it. Press and hold to edit the pattern.',
                )}
      </p>
      <div className="tinsel-actions">
        {me.tinsel?.turns > 0 && (
          <button
            type="button"
            className="btn soft tinsel-remove"
            disabled={busy}
            onClick={() => save({ ...value, turns: 0 })}
          >
            {t('Снять', 'Remove')}
          </button>
        )}
        <button type="button" className="btn tinsel-save" disabled={busy} onClick={() => save(value)}>
          {t('Сохранить', 'Save')}
        </button>
      </div>
    </div>
  )
}
