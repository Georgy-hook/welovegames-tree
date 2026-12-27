import React, { useLayoutEffect, useMemo, useRef } from 'react'
import { RotateCcw, X } from 'lucide-react'
import { gnomeColor, isGnome } from '../../shared/figurines.mjs'
import { knockPorcelain } from '../music/porcelain.js'
import FigureAngle from './FigureAngle'
import { figureImage } from './figureAssets.js'
import { figureRoom, watchFigureMotion } from './figureMotion.js'
import { useFigureInput } from './useFigureInput'
import { measureField } from './fieldCamera.js'
import {
  figureGiftBounds,
  figureName,
  figures,
  figureSeats,
  giftClearance,
  projectFigures,
} from './figureSeats.js'
import { snowPatch } from '../snowSeat.js'
import './figure-field.css'

function useToolsPosition(host, tools, frame, id, draft, dragging, poses, scale, row) {
  useLayoutEffect(() => {
    if (!id || dragging) return
    const box = tools.current
    const game = host.current.parentElement
    if (!box) return
    let width, height
    function position() {
      const seat = host.current.figureSeats?.find((seat) => seat.id === id)
      if (!frame.current || !seat) return
      const { area, dock, field } = frame.current
      const { x = 0, y = 0, scale = 1 } = field ?? {}
      const right = dock ?? area.width
      const centre = x + seat.x * scale
      const above = y + (seat.y - seat.height) * scale - height - 12
      const top = above >= 8 ? above : y + seat.y * scale + 10
      box.style.left = Math.max(8, Math.min(centre - width / 2, right - width - 8)) + 'px'
      box.style.top = Math.max(8, Math.min(top, area.height - height - 8)) + 'px'
    }
    function measure() {
      width = box.offsetWidth
      height = box.offsetHeight
      position()
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    game.addEventListener('field-camera', position)
    return () => {
      observer.disconnect()
      game.removeEventListener('field-camera', position)
    }
  }, [host, tools, frame, id, draft?.x, draft?.y, dragging, poses, scale, row])
}

export default function FigureField({
  ids,
  seed,
  frameHeight,
  liveHeight,
  t,
  open,
  locked,
  scale,
  poses,
  gnomeColors,
  editable,
  act,
  claim,
}) {
  const host = useRef(null)
  const tools = useRef(null)
  const frameRef = useRef(null)
  const selection = ids.join(',')
  const row = useMemo(() => {
    if (seed == null || !selection) return null
    return giftClearance(seed, frameHeight, liveHeight)
  }, [seed, frameHeight, liveHeight, selection])
  const layout = useRef(null)
  const enabled = editable && !locked
  const inspect = (id) =>
    open('figurines', isGnome(id) ? { id, color: gnomeColor(id, gnomeColors) } : id)
  const { editor, controls } = useFigureInput(host, tools, frameRef, {
    enabled,
    selection,
    ids,
    scale,
    poses,
    reserve: row,
    act,
    claim,
    inspect,
    knock(id, target, clientX) {
      // The button stays still even while the artwork rocks. Use screen
      // coordinates after camera zoom, including the offset of the game.
      const box = target.getBoundingClientRect()
      const pan = Math.max(-1, Math.min(1, (2 * clientX) / window.innerWidth - 1))
      const offset = (clientX - box.left) / Math.max(1, box.width) - 0.5
      host.current.dispatchEvent(new CustomEvent('figure-knock', { detail: { id, pan, offset } }))
      knockPorcelain(id, pan)
    },
  })
  const draft = editor?.draft
  const active = ids.includes(editor?.id) ? editor.id : undefined
  const preview = editor?.moved ? draft : null
  const angleOf = (id) => (active === id && draft ? draft.angle : poses?.[id]?.angle)
  const tapHint = t(
    'Нажмите, чтобы постучать. Двойное нажатие или Enter — рассмотреть.',
    'Click or tap to knock. Double-click, double-tap or press Enter to inspect.',
  )
  const hint = enabled
    ? tapHint +
      t(
        ' Удерживайте, чтобы переместить. Стрелки — шаг, Shift со стрелками — поворот.',
        ' Hold to move. Use arrows to nudge, Shift with arrows to rotate.',
      )
    : tapHint
  useLayoutEffect(() => {
    if (!selection) return
    const node = host.current
    const game = node.parentElement
    const view = game.querySelector(':scope > .view')
    const rail = game.querySelector(':scope > .rail')
    const selected = selection.split(',')
    const parts = new Map(
      Array.from(node.querySelectorAll('button'), (button) => [
        button.dataset.figure,
        { button, rim: snowPatch(node, 'snow-rim', button.dataset.figure) },
      ]),
    )
    // Same projection as the village, including the first decoration placed
    // mid-zoom and a guest changing the selection on another device.
    node.style.transform = game.querySelector(':scope > .village').style.transform
    let frame, state, lastCamera, clearance
    function fit() {
      frameRef.current = frame = measureField(view)
      if (!frame) return
      if (game.classList.contains('with-chat'))
        frame.dock = game.querySelector(':scope > .chat-dock')?.offsetLeft
      if (state) place(state)
    }
    function place(next) {
      const previous = state
      state = next
      if (!frame) return
      if (
        frame.base &&
        previous.scale === state.scale &&
        previous.poses === state.poses &&
        previous.row === state.row
      ) {
        // A pointer preview already went through resolveDrag. Reuse its neighbours.
        paint()
        return
      }
      const { viewport, area, rail } = frame
      // Keep canonical positions separate. A temporary detour around a
      // foreground gift must never become a saved mark on a turn.
      frame.base = figureSeats(viewport, area, rail, selected, state.scale, state.poses, undefined, {
        reserve: state.row,
      })
      draw()
    }
    function project() {
      if (!state?.row || !frame || game.fieldCamera === lastCamera) return
      if (game.fieldCamera?.detail || frame.field) draw()
    }
    function draw() {
      const { viewport, area, rail } = frame
      const { scale, row } = state
      lastCamera = game.fieldCamera
      frame.field = row && lastCamera?.detail ? { ...lastCamera, presents: row } : undefined
      frame.projected =
        frame.field && row.length
          ? projectFigures(viewport, area, rail, frame.base, scale, frame.field)
          : frame.base
      paint()
    }
    function paint() {
      const { draft, active } = state
      const { area } = frame
      let seats = frame.projected
      if (draft) {
        seats = seats.map((seat) =>
          seat.id === active ? { ...seat, x: draft.x * area.width, y: draft.y * area.height } : seat,
        )
      }
      node.figureSeats = seats
      // Keep the dock above the right-hand row on narrow desktop screens.
      // Never change the field width: opening the chat must not shift the tree.
      const overlap = frame.dock && seats.filter((s) => s.x + s.width / 2 + 8 > frame.dock)
      const next = overlap?.length
        ? Math.ceil(area.height - Math.min(...overlap.map((s) => s.y - s.height)) + 10) + 'px'
        : ''
      if (clearance !== next) {
        game.style.setProperty('--figure-clearance', next)
        clearance = next
      }
      const obstacles = seats.concat(
        figureGiftBounds(frame.viewport, area, state.scale, state.row, frame.field),
      )
      for (const seat of seats) {
        const { id, x, y, width, height } = seat
        const part = parts.get(id)
        if (!part) continue
        const room = figureRoom(seat, obstacles, area)
        if (part.room?.inset !== room.inset) part.button.style.setProperty('--hit-inset', room.inset)
        part.room = room
        const prev = part.previous
        if (
          prev &&
          x === prev.x &&
          y === prev.y &&
          width === prev.width &&
          height === prev.height &&
          area === prev.area
        )
          continue
        part.previous = { x, y, width, height, area }
        const { button, rim } = part
        Object.assign(button.style, {
          left: x + 'px',
          top: y + 'px',
          width: width + 'px',
          height: height + 'px',
        })
        const line = y - height * 0.006
        const baseWidth = isGnome(id) ? width * 0.85 : height * (id === 'frog' ? 0.76 : 0.55)
        rim.place(x, line, baseWidth, height * 0.097, 0.9, 1, x, line, area.width, area.height)
      }
    }
    layout.current = place
    game.addEventListener('field-camera', project)
    const observer = new ResizeObserver(fit)
    observer.observe(view)
    observer.observe(game)
    const changes = new MutationObserver(fit)
    changes.observe(game, { attributes: true, attributeFilter: ['class'] })
    if (rail) observer.observe(rail)
    fit()
    const stopMotion = watchFigureMotion(node, parts)
    return () => {
      stopMotion()
      layout.current = frameRef.current = null
      node.figureSeats = []
      game.removeEventListener('field-camera', project)
      observer.disconnect()
      changes.disconnect()
      game.style.removeProperty('--figure-clearance')
      for (const { rim } of parts.values()) rim.el.remove()
    }
  }, [selection])
  // A feed does not resize the viewport. Reuse its last measurement and
  // snow patches, including when a whole room feeds in the same frame.
  useLayoutEffect(() => {
    layout.current?.({ scale, poses, draft: preview, active, row })
  }, [selection, scale, poses, preview?.x, preview?.y, active, row])
  useToolsPosition(host, tools, frameRef, active, preview, editor?.dragging, poses, scale, row)
  return (
    <>
      <div
        className="figure-field"
        data-editable={enabled || undefined}
        ref={host}
        inert={locked}
        hidden={!selection}
      >
        {figures
          .filter(({ id }) => ids.includes(id))
          .map((figure) => {
            const color = isGnome(figure.id) ? gnomeColor(figure.id, gnomeColors) : undefined
            return (
              <button
                type="button"
                key={figure.id}
                data-figure={figure.id}
                data-gnome-color={color}
                aria-label={t('Рассмотреть фигурку ', 'Inspect figurine ') + figureName(figure, t)}
                title={figureName(figure, t) + ' · ' + hint}
                data-angle={angleOf(figure.id)}
                data-holding={(active === figure.id && editor.dragging) || undefined}
                data-editing={active === figure.id || undefined}
                aria-description={hint}
                aria-keyshortcuts={
                  enabled ? 'Enter Space F2 ArrowUp ArrowDown ArrowLeft ArrowRight' : 'Enter Space'
                }
                onPointerDown={(event) => controls.current?.start(event, figure.id)}
                onKeyDown={(event) => controls.current?.onKey(event, figure.id)}
                onContextMenu={enabled ? (event) => event.preventDefault() : undefined}
                onClick={(event) => controls.current?.click(event, figure.id)}
              >
                <span aria-hidden="true" className="snow-contact" />
                <img alt="" draggable={false} src={figureImage(figure.id, color)} />
                <FigureAngle id={figure.id} angle={angleOf(figure.id)} color={color} />
              </button>
            )
          })}
      </div>
      {active && enabled && (
        <div
          className="figure-tools"
          role="group"
          ref={tools}
          data-edit-figure={active}
          aria-busy={editor.busy}
          data-dragging={editor.dragging || undefined}
          aria-label={t('Положение фигурки', 'Figurine position')}
        >
          <small>
            {figureName(
              figures.find((item) => item.id === active),
              t,
            )}{' '}
            · {t('Поворот', 'Rotation')}
          </small>
          <input
            type="range"
            min="0"
            max="359"
            step="1"
            value={angleOf(active) ?? 0}
            aria-label={t('Угол поворота', 'Rotation angle')}
            aria-valuetext={(angleOf(active) ?? 0) + '°'}
            onKeyDown={(event) => controls.current?.onKey(event)}
            onChange={(event) => controls.current?.range(event.target.valueAsNumber)}
            aria-disabled={editor.busy}
          />
          <span aria-hidden="true">{angleOf(active) ?? 0}°</span>
          <button
            type="button"
            className="figure-reset"
            disabled={editor.busy || poses?.[active] == null}
            aria-label={t('Вернуть на автоматическое место', 'Restore automatic position')}
            title={t('Вернуть на автоматическое место', 'Restore automatic position')}
            onClick={() => controls.current?.reset()}
          >
            <RotateCcw size={19} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="figure-done"
            aria-label={t('Закрыть', 'Close')}
            onClick={() => controls.current?.done()}
          >
            <X size={21} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  )
}
