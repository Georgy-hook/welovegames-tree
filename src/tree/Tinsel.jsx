import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Shuffle,
  ChevronRight,
  ChevronLeft,
  RotateCcw,
  PinOff,
  SlidersHorizontal,
  EyeOff,
  Check,
  X,
} from 'lucide-react'
import { tinsels, DEFAULT_TINSEL } from '../../shared/tinsels.mjs'
import { art } from '../session'
import TinselSwatch from './TinselSwatch'
import { playFx } from '../music/effects.js'
import { holdDrag } from './dragOrnament.js'
import {
  onStrand,
  pullStyle,
  shuffleTinsel,
  branchHooks,
  distantHook,
  strandAnchors,
  tinselPath,
  withPin,
} from './tinselPath.js'
import './tinsel.css'

function thread(canvas, detail) {
  canvas?.dispatchEvent(new CustomEvent('fir-thread', { detail }))
}

const chime = () => playFx('glass', { scope: 'tree', volume: 0.8, rate: 1.13 })

export function useTinselDrag({
  ctx,
  model,
  surface,
  occupied,
  tree,
  ref,
  own,
  selected,
  choosing,
  busy,
  autoPan,
}) {
  const grip = useRef()
  const revision = useRef(null)
  const pulling = useRef(false)
  useLayoutEffect(
    () => () => {
      grip.current?.()
      revision.current = null
    },
    [
      model.treeKey,
      model.seed,
      model.height,
      model.species,
      model.crown,
      tree.tinselHidden,
      tree.tinselKey,
      own,
      selected,
      choosing,
      busy,
      ctx.threading,
    ],
  )
  const [guides, guide] = useState(null)
  const hints = guides?.hooks.map((p) => (
    <span
      key={p.x + '/' + p.y}
      className="tinsel-guide"
      data-covered={p.covered || undefined}
      aria-hidden="true"
      data-match={p === guides.match || undefined}
      style={{ left: p.x + '%', top: p.y + '%' }}
    />
  ))
  function start(e, glass) {
    // The socket can still be acknowledging the previous flick. Start
    // the next gesture at the visible resting pose, not the last round trip.
    const active = revision.current?.style ?? tree.tinsel
    if (!own || tree.tinselHidden || !active?.turns || !ref.current) return false
    const plant = ref.current
    const box = plant.getBoundingClientRect()
    const distant = !!plant.closest('.view[data-detail]')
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
    const handles =
      distant || active.pins?.length ? strandAnchors(canvas.tinselPath, active.pins, occupied) : []
    const handle = choiceAt(handles, box, e)
    const hooks = branchHooks(model, handle, handles, surface, occupied)
    let match, shown, lastPoint
    const far = distant && handle && { model, source: handle, handles, surface }
    const style = (p, current, show = false) => {
      const dx = p.clientX - clientX + box.left - current.left
      const dy = p.clientY - clientY + box.top - current.top
      if (!handle) return pullStyle(active, dx / current.width, dy / current.height)
      const next = Math.hypot(dx, dy) >= 6 ? snapAt(hooks, occupied, current, p, far) : null
      if (show && !sameHook(match, next)) {
        match = next
        guide({ hooks: withMatch(hooks, match), match })
      }
      return next ? withPin(active, handle.slot, next) : active
    }
    const reset = () => thread(canvas, null)
    const preview = (value) => thread(canvas, { ...value, key: tree.tinselKey })
    const plain = { ...active, key: tree.tinselKey }
    grip.current = holdDrag(e, {
      autoPan,
      onPick() {
        pulling.current = true
        chime()
      },
      onMove(p) {
        const current = plant.getBoundingClientRect()
        const next = style(p, current, true)
        shown = next
        lastPoint = p
        // Preview the exact pinned drape as soon as the branch lights up.
        // Free pulls stretch the cord but have no saved pose yet.
        if (!handle || match) preview(next)
        else thread(canvas, { ...plain, pull: pullTo(handle, current, p, distant) })
      },
      onCancel() {
        pulling.current = false
        guide(null)
        reset()
      },
      async onRelease(p) {
        pulling.current = false
        guide(null)
        const { clientX: x, clientY: y } = p
        const current = plant.getBoundingClientRect()
        if (
          !overField(plant, p) ||
          x < current.left - 16 ||
          x > current.right + 16 ||
          y < current.top - 16 ||
          y > current.bottom + 16
        )
          return reset()
        if (Math.hypot(x - clientX + box.left - current.left, y - clientY + box.top - current.top) < 6) {
          reset()
          // Let the browser finish the touch gesture before placing a range
          // input under the finger. A delayed synthetic click can move it.
          const show = () => {
            if (
              canvas.isConnected &&
              canvas.closest('.view[data-view="my"]') &&
              !canvas.closest('[data-modal],[data-threading]')
            )
              ctx.open('tinsel')
          }
          if (p.pointerType === 'touch') setTimeout(show, 90)
          else requestAnimationFrame(show)
          return
        }
        const update = quietLift(lastPoint, p) ? shown : style(p, current)
        if (update === active) return reset()
        const commit = (revision.current = { style: update })
        preview(update)
        try {
          await ctx.act({ type: 'tinsel', ...update })
          if (canvas.isConnected && !ref.current?.closest('[inert],[data-modal],[data-threading]'))
            chime()
        } catch {
          /* The session displays the server message. */
        } finally {
          requestAnimationFrame(() => {
            if (revision.current !== commit) return
            revision.current = null
            if (!pulling.current && !canvas.closest('[data-threading]')) reset()
          })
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
      <small>
        {me.tinsel?.turns && !me.tinselHidden ? t('Перевесить', 'Rehang') : t('Надеть', 'Add')}
      </small>
      <ChevronRight size={17} aria-hidden="true" />
    </button>
  )
}

// Keep the actual boughs and camera on the field. Edits are local until Save,
// so visitors never see the intermediate positions of a moving finger.
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
function overField(plant, p) {
  const node = document.elementFromPoint(p.clientX, p.clientY)
  return !!node && plant.closest('.view')?.contains(node)
}

function pullTo(handle, box, p, distant) {
  const x = clamp(((p.clientX - box.left) * 100) / box.width, 3, 97) - handle.x
  const y = clamp(((p.clientY - box.top) * 100) / box.height, 15, 88) - handle.y
  if (distant) return { slot: handle.slot, x: handle.x + x, y: handle.y + y, distant: true }
  const stretch = Math.min(1, 32 / Math.max(0.001, Math.hypot(x * 0.8, y)))
  return { slot: handle.slot, x: handle.x + x * stretch, y: handle.y + y * stretch }
}
function choiceAt(list, box, p, radius = Infinity) {
  let nearest = null
  for (const entry of list) {
    const d = Math.hypot(
      box.left + (entry.x * box.width) / 100 - p.clientX,
      box.top + (entry.y * box.height) / 100 - p.clientY,
    )
    if (d < radius) {
      nearest = entry
      radius = d
    }
  }
  return nearest
}

// Let the strand follow the pointer across glass. A nearby hook must
// not steal the gesture from a ball the player is trying to brush.
function snapAt(hooks, occupied, box, p, far) {
  const x = ((p.clientX - box.left) / box.width) * 80
  const y = ((p.clientY - box.top) / box.height) * 100
  if (occupied?.some((q) => Math.hypot(x - q.x * 0.8, y - q.y) < q.radius)) return null
  const near = choiceAt(hooks, box, p, clamp(box.height * 0.067, 22, 44))
  if (near || !far || Math.hypot(x - far.source.x * 0.8, y - far.source.y) < 20) return near
  return distantHook(far.model, far.source, far.handles, far.surface, occupied, { x: x / 0.8, y })
}

function sameHook(a, b) {
  return a === b || (!!a && !!b && a.x === b.x && a.y === b.y)
}

function withMatch(hooks, match) {
  return match && !hooks.some((h) => sameHook(h, match)) ? [...hooks, match] : hooks
}

// A fractional difference on pointerup can round the angle to another
// degree or select the next hook. Commit the last visible pose on a quiet lift.
function quietLift(a, b) {
  return a && Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) <= 1.5
}

function useLiveStrand(plant, style) {
  const [unavailable, fail] = useState(false)
  const latest = useRef(style)
  const node = useRef(null)
  useLayoutEffect(() => {
    latest.current = style
    thread(node.current, style)
  }, [style])
  useLayoutEffect(() => {
    const fir = plant.current.querySelector('.winter-fir')
    const sync = () => {
      const canvas = fir?.querySelector('canvas')
      if (!canvas) return
      node.current = canvas
      fail(canvas.hidden || canvas.hasAttribute('data-tinsel-error'))
      // 'fir-ready' may arrive before asynchronous decoration assets.
      if (!canvas.hidden) thread(canvas, latest.current)
    }
    const observer = new MutationObserver(sync)
    observer.observe(fir, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-tinsel-error', 'hidden', 'data-tinsel'],
    })
    fir.addEventListener('fir-ready', sync)
    fir.addEventListener('fir-thread-ready', sync, true)
    sync()
    return () => {
      fir.removeEventListener('fir-ready', sync)
      fir.removeEventListener('fir-thread-ready', sync, true)
      observer.disconnect()
      thread(node.current, null)
    }
  }, [plant])
  return { node, unavailable }
}

function Knots({
  ctx,
  plant,
  value,
  model,
  surface,
  occupied,
  slot,
  select,
  update,
  busy,
  node,
  collapse,
  autoPan,
  claim,
  reveal,
  zoomKeys,
}) {
  const { t } = ctx
  const stop = useRef()
  const [matched, match] = useState(null)
  const handles = useMemo(
    () => strandAnchors(tinselPath(model, value, surface), value.pins, occupied),
    [model, value, surface, occupied],
  )
  const picked = handles.find((h) => h.slot === slot)
  const hooks = useMemo(
    () => branchHooks(model, picked, handles, surface, occupied),
    [model, picked, handles, surface, occupied],
  )
  const callback = useRef()
  function focus(slot) {
    plant.current
      ?.querySelector('.tinsel-anchor[data-slot="' + slot + '"]')
      ?.focus({ preventScroll: true })
  }
  function attach(id, hook) {
    if (busy || !hook) return
    update(withPin(value, id, hook))
    chime()
    select(null)
    focus(id)
  }
  callback.current = function press(e) {
    if (busy || e.target.closest('.tinsel-hook') || !e.isPrimary || e.button !== 0) return
    const box = plant.current.getBoundingClientRect()
    const anchor = e.target.closest('.tinsel-anchor')
    const source = anchor
      ? handles.find((h) => h.slot === Number(anchor.dataset.slot))
      : onStrand(node.current?.tinselPath, box, e.clientX, e.clientY) && choiceAt(handles, box, e)
    if (!source) return
    const options = branchHooks(model, source, handles, surface, occupied)
    const far = !!plant.current.closest('.view[data-detail]') && { model, source, handles, surface }
    let target, ghost, lastPoint
    function drag(p) {
      lastPoint = p
      const current = plant.current.getBoundingClientRect()
      const distance = Math.hypot(
        p.clientX - e.clientX + box.left - current.left,
        p.clientY - e.clientY + box.top - current.top,
      )
      const next = distance > 5 ? snapAt(options, occupied, current, p, far) : null
      if (!sameHook(target, next)) {
        target = next
        match(next)
      }
      const pull = next || pullTo(source, current, p, !!far)
      thread(node.current, next ? withPin(value, source.slot, next) : { ...value, pull })
      if (ghost) {
        ghost.style.left = pull.x + '%'
        ghost.style.top = pull.y + '%'
      }
    }
    function finish() {
      if (ghost) {
        ghost.style.left = source.x + '%'
        ghost.style.top = source.y + '%'
        ghost.removeAttribute('data-pulling')
      }
      stop.current = null
      match(null)
    }
    stop.current = holdDrag(e, {
      autoPan,
      onPick() {
        collapse()
        select(source.slot)
        chime()
        ghost = plant.current.querySelector('.tinsel-anchor[data-slot="' + source.slot + '"]')
        ghost?.setAttribute('data-pulling', '')
      },
      onMove: drag,
      onCancel() {
        finish()
        thread(node.current, value)
      },
      onRelease(p) {
        if (!quietLift(lastPoint, p)) drag(p)
        finish()
        if (target && overField(plant.current, p)) attach(source.slot, target)
        else thread(node.current, value)
      },
    })
    if (stop.current) claim(e)
  }
  useLayoutEffect(() => {
    const el = plant.current
    const down = (e) => callback.current(e)
    el.addEventListener('pointerdown', down)
    return () => {
      el.removeEventListener('pointerdown', down)
      stop.current?.()
    }
  }, [plant, model, value, busy])
  function moveFocus(e) {
    if (!['ArrowLeft', 'ArrowUp', 'ArrowDown', 'ArrowRight'].includes(e.key)) return zoomKeys(e)
    const list = Array.from(
      plant.current.querySelectorAll(
        e.target.closest('.tinsel-hook') ? '.tinsel-hook' : '.tinsel-anchor',
      ),
    )
    e.preventDefault()
    const next = list.indexOf(e.currentTarget) + (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1)
    list[(next + list.length) % list.length]?.focus({ preventScroll: true })
  }
  return createPortal(
    <>
      {handles.map((h, i) => (
        <button
          type="button"
          className="tinsel-anchor"
          key={h.slot}
          data-slot={h.slot}
          disabled={busy}
          data-fixed={h.pinned || undefined}
          data-covered={h.covered || undefined}
          aria-label={
            t('Крепление ', 'Anchor ') + (i + 1) + (h.pinned ? t(', закреплено', ', pinned') : '')
          }
          style={{ left: h.x + '%', top: h.y + '%' }}
          aria-pressed={h.slot === slot}
          onFocus={(e) => {
            if (!stop.current && e.currentTarget.matches(':focus-visible')) reveal(h.y / 100, h.x / 100)
          }}
          onKeyDown={moveFocus}
          onClick={(e) => {
            collapse()
            select(h.slot === slot ? null : h.slot)
            if (!e.detail && h.slot !== slot)
              requestAnimationFrame(() =>
                plant.current?.querySelector('.tinsel-hook')?.focus({ preventScroll: true }),
              )
          }}
        />
      ))}
      {withMatch(hooks, matched).map((p, i) => (
        <button
          type="button"
          key={p.x + '/' + p.y}
          onFocus={(e) => {
            if (!stop.current && e.currentTarget.matches(':focus-visible')) reveal(p.y / 100, p.x / 100)
          }}
          data-x={p.x}
          data-y={p.y}
          disabled={busy}
          data-match={(p.x === matched?.x && p.y === matched?.y) || undefined}
          className="tinsel-hook"
          data-covered={p.covered || undefined}
          aria-label={t('Закрепить на ветке ', 'Attach on branch ') + (i + 1)}
          style={{ left: p.x + '%', top: p.y + '%' }}
          onKeyDown={moveFocus}
          onClick={() => attach(slot, p)}
        />
      ))}
    </>,
    plant.current,
  )
}
export function TinselEditor({
  ctx,
  model,
  surface,
  plant,
  occupied,
  autoPan,
  claim,
  reveal,
  zoomKeys,
}) {
  const { me, t, lang, threadKey, act, open } = ctx
  const owned = useMemo(
    () => tinsels.filter((s) => s.key === DEFAULT_TINSEL || me.tinsels?.includes(s.key)),
    [me.tinsels],
  )
  const [value, set] = useState(() => ({
    ...(me.tinsel?.turns ? me.tinsel : shuffleTinsel(me)),
    key: owned.find((s) => s.key === threadKey)?.key || me.tinselKey || DEFAULT_TINSEL,
  }))
  const [undo, remember] = useState([])
  const [slot, select] = useState(null)
  const [pattern, expand] = useState(false)
  const [busy, wait] = useState(false)
  const pending = useRef(false)
  const live = useRef(false)
  const title = useRef()
  const { node, unavailable } = useLiveStrand(plant, value)
  const pinned = !!value.pins?.length
  const fixed = value.pins?.some((p) => p.slot === slot)
  const entry = owned.find((s) => s.key === value.key) || owned[0]
  const index = owned.indexOf(entry)
  const visible = !!me.tinsel?.turns && !me.tinselHidden
  function update(next) {
    remember((old) => [...old.slice(-19), value])
    select(null)
    set(next)
  }
  function change(delta) {
    const choice = owned[(index + delta + owned.length) % owned.length]
    update({ ...value, key: choice.key })
    chime()
  }
  function back() {
    if (!undo.length || busy) return
    select(null)
    set(undo.at(-1))
    remember(undo.slice(0, -1))
  }
  useLayoutEffect(() => {
    live.current = true
    title.current.focus({ preventScroll: true })
    return () => {
      live.current = false
    }
  }, [])
  useLayoutEffect(() => {
    function key(e) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.repeat ||
        busy ||
        plant.current?.hasAttribute('data-holding')
      )
        return
      if (e.key === 'Escape') {
        e.preventDefault()
        if (pattern) expand(false)
        else if (slot !== null) {
          if (e.target.closest?.('.tinsel-hook'))
            plant.current
              ?.querySelector('.tinsel-anchor[aria-pressed="true"]')
              ?.focus({ preventScroll: true })
          select(null)
        } else open(null)
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        back()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  async function save(remove = false) {
    if (pending.current) return
    pending.current = true
    wait(true)
    try {
      await act(remove ? { type: 'hideTinsel' } : { type: 'tinsel', ...value })
      if (live.current) {
        chime()
        open(null)
      }
    } catch {
      pending.current = false
      wait(false)
    }
  }
  const bookmark = useRef(null)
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
          onChange={(e) => {
            if (bookmark.current !== name) remember((old) => [...old.slice(-19), value])
            bookmark.current = name
            set({ ...value, [name]: e.target.valueAsNumber })
          }}
          onBlur={() => {
            bookmark.current = null
          }}
          onPointerUp={() => {
            bookmark.current = null
            chime()
          }}
          onKeyUp={() => {
            bookmark.current = null
          }}
        />
      </label>
    )
  }
  const help = unavailable
    ? t(
        '3D недоступно. Узор можно сохранить без примерки.',
        '3D is unavailable. You can still save the pattern.',
      )
    : slot !== null
      ? t('Выберите подсвеченную ветку', 'Choose a glowing branch')
      : pattern && pinned
        ? t('Снимите крепления для нового узора', 'Clear the anchors to change the pattern')
        : pattern
          ? t('Выберите число витков и провисание', 'Set the number of loops and the drape')
          : t('Потяните за огонёк или нажмите на него', 'Drag or tap a light on the tinsel')
  return (
    <>
      {!pattern && !unavailable && plant.current && (
        <Knots
          {...{
            ctx,
            model,
            plant,
            value,
            surface,
            occupied,
            slot,
            select,
            update,
            busy,
            node,
            autoPan,
            claim,
            reveal,
            zoomKeys,
          }}
          collapse={() => expand(false)}
        />
      )}
      <section
        className="tinsel-editor"
        aria-label={t('Мишура на моей ёлке', 'Tinsel on my tree')}
        aria-busy={busy}
        data-pattern={pattern || undefined}
      >
        <div className="tinsel-intro">
          <div className="tinsel-label">
            {owned.length > 1 && (
              <button
                type="button"
                className="thread-arrow"
                aria-label={t('Предыдущая мишура', 'Previous tinsel')}
                disabled={busy}
                onClick={() => change(-1)}
              >
                <ChevronLeft />
              </button>
            )}
            <div className="thread-title" ref={title} tabIndex={-1}>
              <TinselSwatch entry={entry} />
              <span>
                <small>
                  {t('Мишура', 'Tinsel')}
                  {owned.length > 1 ? ' · ' + (index + 1) + ' / ' + owned.length : ''}
                </small>
                <b aria-live="polite">{entry[lang]}</b>
              </span>
            </div>
            {owned.length > 1 && (
              <button
                type="button"
                className="thread-arrow"
                aria-label={t('Следующая мишура', 'Next tinsel')}
                disabled={busy}
                onClick={() => change(1)}
              >
                <ChevronRight />
              </button>
            )}
          </div>
          <p role={unavailable ? 'status' : undefined} aria-live="polite">
            {help}
          </p>
        </div>
        {pattern && (
          <div className="tinsel-settings">
            {range('turns', t('Витки', 'Loops'), 5)}
            {range('sag', t('Провисание', 'Drape'), 100, '%')}
            {range('phase', t('Поворот', 'Rotation'), 359, '°')}
            {pinned ? (
              <button
                type="button"
                className="thread-reset"
                disabled={busy}
                onClick={() => update({ ...value, pins: [] })}
              >
                <PinOff size={16} />
                {t('Сбросить крепления', 'Clear anchors')}
              </button>
            ) : (
              <button
                type="button"
                className="tinsel-shuffle"
                disabled={busy}
                onClick={() => update({ ...shuffleTinsel(me, value), key: value.key })}
              >
                <Shuffle size={17} />
                {t('Случайный узор', 'Shuffle pattern')}
              </button>
            )}
          </div>
        )}
        <div className="thread-tools">
          <button
            type="button"
            className="tinsel-pattern"
            aria-expanded={pattern}
            disabled={busy}
            onClick={() => {
              select(null)
              expand(!pattern)
            }}
          >
            <SlidersHorizontal size={17} />
            {pattern ? t('Готово', 'Done') : t('Узор', 'Pattern')}
          </button>
          <button
            type="button"
            className="tinsel-undo"
            title={t('Шаг назад', 'Undo')}
            aria-label={t('Шаг назад', 'Undo')}
            disabled={busy || !undo.length}
            onClick={back}
          >
            <RotateCcw size={18} />
          </button>
          {fixed ? (
            <button
              type="button"
              disabled={busy}
              className="tinsel-unpin"
              onClick={() => update(withPin(value, slot, null))}
            >
              <PinOff size={16} />
              {t('Открепить', 'Unpin')}
            </button>
          ) : (
            visible && (
              <button className="tinsel-remove" type="button" disabled={busy} onClick={() => save(true)}>
                <EyeOff size={17} />
                {t('Снять', 'Remove')}
              </button>
            )
          )}
        </div>
        <div className="tinsel-actions">
          <button type="button" className="tinsel-cancel" disabled={busy} onClick={() => open(null)}>
            <X size={17} />
            {t('Отмена', 'Cancel')}
          </button>
          <button type="button" className="tinsel-save" disabled={busy} onClick={() => save()}>
            <Check size={19} />
            {busy ? t('Сохраняем…', 'Saving…') : t('Сохранить', 'Save')}
          </button>
        </div>
      </section>
    </>
  )
}
