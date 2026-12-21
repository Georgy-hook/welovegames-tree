import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, ArrowDown, ChevronLeft, ChevronRight, Scan, ZoomIn } from 'lucide-react'
import Tree from './tree/Tree'
import { anchor, reach } from './tree/attachments'
import { arrange, visiblePosition } from './tree/layout'
import { art, hud, meter } from './session'
import { growth } from './tree/growth'
import { stageFor, stages } from './tree/stages'
import { useCamera, usePanGesture, limit } from './tree/camera'
import { nudge } from './tree/sway'
import { Bauble } from './tree/Bauble'
import Shapes from './tree/Shapes'

function styleFor(p, diameter) {
  return {
    left: p.x * 100 + '%',
    top: p.y * 100 + '%',
    width: 'clamp(3px,' + diameter * (p.scale ?? 1) + '%,88px)',
  }
}

// Chromium sometimes drops the synthetic click immediately after a flick.
// Finish a short touch on pointer-up, and consume only its matching click.
// Keyboard, assistive tech, pen and mouse still use ordinary button activation.
function CameraButton({ onClick, ...props }) {
  const tap = useRef(null)
  return (
    <button
      type="button"
      {...props}
      onPointerDown={(e) => {
        if (e.isPrimary && e.pointerType === 'touch') e.preventDefault()
        tap.current =
          e.isPrimary && e.pointerType === 'touch'
            ? { id: e.pointerId, x: e.clientX, y: e.clientY }
            : null
      }}
      onPointerCancel={() => {
        tap.current = null
      }}
      onPointerUp={(e) => {
        const start = tap.current
        if (start?.id !== e.pointerId || props.disabled) return
        start.done = true
        const rect = e.currentTarget.getBoundingClientRect()
        if (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        )
          return
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 12) onClick()
      }}
      onClick={(e) => {
        if (tap.current?.done && e.detail > 0) {
          tap.current = null
          return
        }
        onClick()
      }}
    />
  )
}

function Scene({ ctx }) {
  const {
    me,
    world,
    open,
    day,
    act,
    lookup,
    shared,
    guest,
    selected,
    choose,
    t,
    notify,
    tree,
    snow,
    lang,
  } = ctx
  const { height, seed, species, color, secondary } = tree
  const model = useMemo(
    () => growth({ height, seed, species, color, secondary }),
    [height, seed, species, color, secondary],
  )
  const key = guest?.id || (shared ? 'world' : 'my')
  const view = useRef(null)
  const ref = useRef()
  const [cursor, aim] = useState({ x: 0.5, y: 0.55 })
  const [shape, reshape] = useState('classic')
  const [busy, wait] = useState(false)
  const { detail, page, move, size, edge, reveal, side, travel, toggle, panTo, style } = useCamera(
    view,
    height,
    key,
  )
  const touch = usePanGesture(detail && !selected, side, travel, panTo, move)
  const showSpot = useRef(reveal)
  showSpot.current = reveal
  const openBag = useRef(open)
  openBag.current = open
  const placing = useRef(null)
  const pending = useRef(false)
  const activeSelection = useRef({ selected })
  if (activeSelection.current.selected?.id !== selected?.id) activeSelection.current = { selected }

  function focusPicker() {
    placing.current?.focus({ preventScroll: true })
  }
  function changePage(next) {
    move(next)
    panTo(0.5)
    if (selected) {
      const y = next ? Math.min(cursor.y, edge) : Math.max(cursor.y, 1 - edge)
      aim({ x: limit(cursor.x, 0.5 - reach(y), 0.5 + reach(y)), y })
      focusPicker()
    }
  }
  const { positions, diameter, nearest, start } = useMemo(
    () => arrange(tree.items, height, selected, model),
    [tree.items, height, selected, model],
  )
  function target(point) {
    return nearest(
      visiblePosition(point, size, page, detail),
      (p) => !detail || (page ? p.y <= edge : p.y >= 1 - edge),
    )
  }
  const preview = selected ? target(cursor) : null
  const own = !guest && !shared
  const ornaments = useMemo(
    () =>
      positions.map(({ item: i, point }) => {
        const e = lookup(i)
        const attrs = {
          className: 'hanging',
          style: styleFor(point, diameter),
          'data-shape': i.shape || 'classic',
          'data-ornament': i.id,
          title: e.name,
          onPointerEnter: (event) => {
            if (event.pointerType === 'mouse') nudge(event.currentTarget, point.x < 0.5 ? -1.35 : 1.35)
          },
        }
        const bauble = <Bauble entry={e} shape={i.shape} />
        return own && !selected ? (
          <button
            {...attrs}
            key={i.id}
            type="button"
            onFocus={(event) => {
              if (event.currentTarget.matches(':focus-visible')) showSpot.current(point.y, point.x)
            }}
            onClick={() => openBag.current('bag', i.id)}
            aria-label={e.name}
          >
            {bauble}
          </button>
        ) : (
          <span {...attrs} key={i.id}>
            {bauble}
          </span>
        )
      }),
    [positions, lookup, diameter, own, !!selected],
  )
  // Wake the pendulums only on an impulse. The rest of the scene stays still.
  const lastTree = useRef({ key, height })
  useEffect(() => {
    const old = lastTree.current
    lastTree.current = { key, height }
    if (key !== old.key || height <= old.height || !own || selected) return
    ref.current?.querySelectorAll('.hanging').forEach((el, i) => {
      if (i < 45) nudge(el, i % 2 ? 0.65 : -0.8)
    })
  }, [height, key])
  const previous = useRef(me)
  useEffect(() => {
    const earlier = previous.current
    if (
      earlier.id === me.id &&
      (earlier.color !== me.color ||
        earlier.species !== me.species ||
        earlier.secondary !== me.secondary)
    ) {
      const colors = {
        green: t('зелёная', 'green'),
        blue: t('голубая', 'blue'),
        orange: t('оранжевая', 'orange'),
        violet: t('фиолетовая', 'violet'),
      }
      const species = { spruce: t('Ель', 'Spruce'), fir: t('Пихта', 'Fir'), pine: t('Сосна', 'Pine') }
      const timer = setTimeout(
        () =>
          notify(
            species[me.species] +
              ' · ' +
              colors[me.color] +
              (me.secondary ? ' + ' + colors[me.secondary] : '') +
              (me.height > earlier.height ? t(' · +10 см', ' · +10 cm') : ''),
          ),
        100,
      )
      previous.current = me
      return () => clearTimeout(timer)
    }
    previous.current = me
  }, [me.id, me.color, me.species, me.secondary, me.height])
  const returning = useRef(null)
  useLayoutEffect(() => {
    if (!selected) {
      const last = returning.current
      returning.current = null
      if (!last || last.key !== key || !own || ref.current.closest('[inert]')) return
      const spot = positions.find((p) => p.item.id === last.id)
      const node = Array.from(ref.current.querySelectorAll('button.hanging')).find(
        (el) => el.dataset.ornament === last.id,
      )
      if (node && spot) {
        reveal(spot.point.y, spot.point.x)
        node.focus({ preventScroll: true })
        nudge(node)
      } else if (!document.querySelector('.shade')) {
        document.querySelector('.game .actions .azure')?.focus({ preventScroll: true })
      }
      return
    }
    returning.current = { id: selected.id, key }
    reshape(selected.shape || 'classic')
    const initial =
      start ??
      (selected.x == null
        ? { x: 0.5 + side, y: page && detail ? 0.36 : 0.55 }
        : anchor(selected, height))
    aim(initial)
    reveal(initial.y, initial.x)
    focusPicker()
  }, [selected?.id, key])
  useLayoutEffect(() => {
    if (!preview || !detail) return
    if (Math.abs(preview.x - 0.5 - side) > 0.44 - travel) panTo(preview.x)
  }, [preview?.x, travel, detail, page])
  const { index, from, next } = stageFor(height)
  const stage = stages[index][lang]
  const progress = next ? Math.round((100 * (height - from)) / (next - from)) : 100
  function point(e) {
    const r = ref.current.getBoundingClientRect()
    const y = limit((e.clientY - r.top) / r.height, 0.17, 0.87)
    return { x: limit((e.clientX - r.left) / r.width, 0.5 - reach(y), 0.5 + reach(y)), y }
  }
  // Expand small targets into empty space, never over a neighbouring toy.
  function pickNearby(e) {
    if (!own || selected || e.target.closest('button')) return
    const box = ref.current.getBoundingClientRect()
    let nearestItem,
      best = 17
    for (const { point, item } of positions) {
      const d = Math.hypot(
        box.left + box.width * point.x - e.clientX,
        box.top + box.height * point.y - e.clientY,
      )
      if (d < best) {
        best = d
        nearestItem = item
      }
    }
    if (nearestItem) open('bag', nearestItem.id)
  }
  async function place(pos) {
    if (pending.current || !selected) return
    const request = activeSelection.current
    pos = target(pos)
    aim(pos)
    pending.current = true
    wait(true)
    try {
      await act({ type: 'place', id: selected.id, x: pos.x, y: pos.y, shape })
      if (activeSelection.current !== request) return
      choose(null)
      notify(t('Игрушка на ветке!', 'Ornament placed!'), 'placed')
    } catch {
    } finally {
      pending.current = false
      wait(false)
    }
  }
  function steer(e) {
    if (pending.current) return
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      if (!e.repeat) place(preview)
      return
    }
    if (detail && (e.key === 'PageUp' || e.key === 'PageDown')) {
      e.preventDefault()
      changePage(e.key === 'PageUp' ? 1 : 0)
      return
    }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      const y = e.key === 'Home' ? 0.17 : 0.87
      aim({ x: 0.5, y })
      reveal(y)
      return
    }
    const d = {
      ArrowLeft: [-0.05, 0],
      ArrowRight: [0.05, 0],
      ArrowUp: [0, -0.055],
      ArrowDown: [0, 0.055],
    }[e.key]
    if (!d) return
    e.preventDefault()
    const y = limit(cursor.y + d[1], 0.17, 0.87)
    reveal(y)
    aim({ x: limit(cursor.x + d[0], 0.5 - reach(y), 0.5 + reach(y)), y })
  }
  return (
    <>
      <div
        className="view"
        ref={view}
        data-view={key}
        data-detail={detail || undefined}
        data-page={detail ? page : undefined}
        data-placing={!!selected || undefined}
      >
        <div className="plant" {...touch} ref={ref} onClick={pickNearby} style={style}>
          <div className="ground" />
          <Tree tree={tree} day={day} model={model} snow={snow} />
          {own && !selected ? (
            <button
              className="winter-star replace-star"
              onFocus={(e) => {
                if (e.currentTarget.matches(':focus-visible')) reveal(0)
              }}
              onClick={() => open('bag', 'tops')}
              title={t('Сменить верхушку', 'Change topper')}
              aria-label={t('Сменить верхушку', 'Change topper')}
            >
              <img
                alt=""
                src={
                  !tree.topper || tree.topper === 'gold' ? hud('top-gold') : art('top-' + tree.topper)
                }
              />
            </button>
          ) : (
            <img
              alt=""
              className="winter-star"
              src={!tree.topper || tree.topper === 'gold' ? hud('top-gold') : art('top-' + tree.topper)}
            />
          )}
          <div className="gifts">
            <img src={hud('gift')} alt="" />
            <img src={hud('gift')} alt="" />
            <img src={hud('gift')} alt="" />
          </div>
          {ornaments}
          {selected && (
            <>
              <button
                ref={placing}
                aria-busy={busy}
                aria-description={t(
                  'Стрелки для перемещения, Enter для подтверждения, Esc для отмены.',
                  'Move with arrow keys, press Enter to place or Escape to cancel.',
                )}
                aria-label={t('Выберите ветку', 'Pick a branch')}
                aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home End PageUp PageDown Enter Escape"
                className="place"
                onKeyDown={steer}
                onPointerDown={(e) => {
                  if (!busy) aim(point(e))
                }}
                onPointerMove={(e) => {
                  if (!busy && (e.pointerType === 'touch' || e.buttons || e.movementX || e.movementY))
                    aim(point(e))
                }}
                onClick={() => place(preview)}
              />
              <div className="hanging preview" data-shape={shape} style={styleFor(preview, diameter)}>
                <Bauble entry={lookup(selected)} shape={shape} />
              </div>
            </>
          )}
        </div>
      </div>
      {!!travel && detail && !selected && (
        <>
          {side > -travel + 0.002 && (
            <CameraButton
              className="tree-pan left glass"
              aria-label={t('Влево', 'Pan left')}
              onClick={() => panTo(0.5 + side - Math.min(0.28, travel))}
            >
              <ChevronLeft />
            </CameraButton>
          )}
          {side < travel - 0.002 && (
            <CameraButton
              className="tree-pan right glass"
              aria-label={t('Вправо', 'Pan right')}
              onClick={() => panTo(0.5 + side + Math.min(0.28, travel))}
            >
              <ChevronRight />
            </CameraButton>
          )}
        </>
      )}
      <div className="camera">
        {detail && (
          <CameraButton
            className="glass"
            disabled={busy}
            onClick={() => changePage(1 - page)}
            title={page ? t('К стволу', 'See base') : t('К макушке', 'See top')}
            aria-label={page ? t('К стволу', 'See base') : t('К макушке', 'See top')}
          >
            {page ? <ArrowDown /> : <ArrowUp />}
          </CameraButton>
        )}
        <CameraButton
          className="glass"
          disabled={busy}
          onClick={() => {
            toggle(preview)
            placing.current?.focus({ preventScroll: true })
          }}
          title={!detail ? t('Приблизить', 'Zoom in') : t('Вся ёлка', 'Fit tree')}
          aria-label={!detail ? t('Приблизить', 'Zoom in') : t('Вся ёлка', 'Fit tree')}
        >
          {!detail ? <ZoomIn /> : <Scan />}
        </CameraButton>
      </div>
      {!selected ? (
        <button
          type="button"
          onClick={() => open('tree')}
          className="growth glass"
          title={t('Стадии роста и снег', 'Growth stages and snow')}
          aria-label={
            (guest?.name || (shared ? t('Общая ёлка', 'Shared tree') : t('Моя ёлка', 'My tree'))) +
            ' · ' +
            stage +
            ' · ' +
            meter(height, t) +
            ' · ' +
            (shared
              ? t('Общий вклад', 'Total contribution') + ' ' + world.contribution
              : t('Голоса', 'Votes') + ' ' + tree.votes) +
            ' · ' +
            t('Подробнее', 'Details')
          }
        >
          {shared ? (
            <>
              <span className="world-full">WELOVEGAMES</span>
              <span className="world-short">{t('Общая', 'Shared')}</span>
            </>
          ) : (
            <span title={guest?.name}>{guest ? guest.name : stage}</span>
          )}
          <i />
          <img src={hud('ruler')} alt={t('Высота', 'Height')} />
          {meter(height, t)}
          <i className="vote-separator" />
          <span className="tree-votes">
            {ctx.feedback && !guest ? (
              <strong key={height} className="tree-credit" aria-hidden="true">
                {ctx.feedback === 'feed' ? '+10' : <img alt="" src={hud('heart-toy')} />}
              </strong>
            ) : shared ? (
              <>
                <img src={hud('friend')} alt={t('Общий вклад', 'Total contribution')} />
                {world.contribution}
              </>
            ) : (
              <>
                <img src={hud('love')} alt={t('Голоса', 'Votes')} />
                {tree.votes}
              </>
            )}
          </span>
          <ChevronRight className="stage-more" size={15} />
          {next && (
            <progress
              aria-hidden="true"
              tabIndex={-1}
              className="growth-progress"
              value={progress}
              max="100"
            />
          )}
        </button>
      ) : (
        <Shapes
          {...{ shape, t, busy }}
          entry={lookup(selected)}
          setShape={reshape}
          back={focusPicker}
          cancel={() => choose(null)}
          confirm={() => place(preview)}
        />
      )}
    </>
  )
}

// Socket.IO also carries chat and leaderboard updates. They don't move any ornaments.
export default React.memo(
  Scene,
  ({ ctx: a }, { ctx: b }) =>
    a.me === b.me &&
    a.shared === b.shared &&
    (!a.shared ||
      a.world === b.world ||
      (a.world.items === b.world.items &&
        a.world.height === b.world.height &&
        a.world.contribution === b.world.contribution &&
        a.world.topper === b.world.topper)) &&
    a.guest === b.guest &&
    a.selected === b.selected &&
    a.day === b.day &&
    a.snow === b.snow &&
    a.feedback === b.feedback &&
    a.catalog === b.catalog &&
    a.lang === b.lang,
)
