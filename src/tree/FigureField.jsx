import React, { useLayoutEffect, useRef } from 'react'
import { MapPin, X } from 'lucide-react'
import { gnomeColor, isGnome } from '../../shared/figurines.mjs'
import { knockPorcelain } from '../music/porcelain.js'
import { canopyShade } from '../fieldLight.js'
import { lightCeramic, releaseLustre } from './figureLustre.js'
import { coverCeramic, coverPose } from './figureCover.js'
import { shedSnow, watchSnowCover } from '../valley/snowCover.js'
import FigureAngle from './FigureAngle'
import { figureImage } from './figureAssets.js'
import { figureRoom, watchFigureMotion } from './figureMotion.js'
import { figureSlide, useFigureInput } from './useFigureInput'
import { measureField } from './fieldCamera.js'
import { figureGiftBounds, figureHornBounds, figureName, figures, figureSeats } from './figureSeats.js'
import { snowPatch } from '../snowSeat.js'
import { snowContact } from '../valley/snowContact.js'
import './figure-field.css'

// Measure the pedestal, not the full silhouette with hands or hat. The
// printed and live views share a floor. Keep the snow still during a turn.
function seatCeramic(part, seat, area) {
  const { id, x, y, height } = seat
  const frog = id === 'frog'
  const width = height * (isGnome(id) ? 0.27 : frog ? 0.67 : 0.38)
  const depth = Math.max(0.75, height * (frog ? 0.05 : 0.04))
  const crest = width * 1.33
  const line = y - depth * 0.2
  const sink = depth * 0.42 + 'px'
  part.button.style.setProperty('--figure-foot', crest + 'px')
  part.button.style.setProperty('--figure-sink', sink)
  part.lustre.style.setProperty('--figure-sink', sink)
  part.rim.place(x, line, crest, depth * 4.6, 0.98, 2, x, line, area.width, area.height)
  return { id, x, y: y - depth * 0.68, width, depth, across: frog ? 0.34 : 0.45 }
}

// Snow receives the spill at ground level, even when the head is above
// the lamp. Use the steady component to keep the narrow rim from flashing.
function lightSnow(game, part) {
  const { x, y } = part.contact
  const light = game.nightLight?.(x, y, 0)
  let tint = ''
  if (light) {
    const { r, g, b } = light
    const peak = Math.max(r, g, b)
    if (peak > 0.002) {
      const channel = (v) => Math.round(255 * Math.sqrt(v / peak))
      const mix = Math.min(42, Math.round(42 * Math.sqrt(peak)))
      tint = `color-mix(in srgb, var(--ridge), rgb(${channel(r)} ${channel(g)} ${channel(b)}) ${mix}%)`
    }
  }
  if (part.tint === tint) return
  part.tint = tint
  part.rim.el.style.setProperty('--lit-ridge', tint)
}

function useToolsPosition(host, tools, frame, id, draft, dragging, poses, scale, outerGifts) {
  useLayoutEffect(() => {
    if (!id || dragging) return
    const box = tools.current
    const game = host.current.parentElement
    if (!box) return
    let width, height
    function position() {
      const seat = host.current.figureSeats?.find((seat) => seat.id === id)
      if (!frame.current || !seat) return
      const { area, dock } = frame.current
      const { x = 0, y = 0, scale = 1 } = game.fieldCamera ?? {}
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
  }, [host, tools, frame, id, draft?.x, draft?.y, dragging, poses, scale, outerGifts])
}

export default function FigureField({
  ids,
  day,
  scope,
  visiting,
  overview,
  outerGifts,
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
  const world = scope === 'world'
  const layout = useRef(null)
  const enabled = editable && !locked
  const inspect = (id) =>
    open('figurines', isGnome(id) ? { id, color: gnomeColor(id, gnomeColors) } : id)
  const { editor, controls } = useFigureInput(host, tools, frameRef, {
    enabled,
    visiting: visiting && !locked,
    scope,
    selection,
    ids,
    scale,
    poses,
    outerGifts,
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
      shedSnow(target, 'figure:' + id)
      knockPorcelain(id, pan)
    },
  })
  const draft = editor?.draft
  const active = ids.includes(editor?.id) ? editor.id : undefined
  const preview = editor?.moved ? draft : null
  const dragged = enabled && editor?.dragged ? active : undefined
  const angleOf = (id) =>
    active === id && draft ? draft.angle : (editor?.views[id]?.angle ?? poses?.[id]?.angle)
  const toolId = enabled && !editor?.turning ? active : null
  function revealFigure(event) {
    const button = event.currentTarget
    if (!host.current.parentElement.fieldCamera?.detail || !button.matches(':focus-visible')) return
    const box = button.getBoundingClientRect()
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    if (!button.contains(hit)) overview()
  }
  const tapHint = t(
    'Тяните вбок, чтобы повернуть. Нажмите, чтобы постучать. Двойное нажатие или Enter — рассмотреть.',
    'Drag sideways to turn. Tap to knock. Double-tap or press Enter to inspect.',
  )
  const hint = enabled
    ? tapHint +
      t(
        ' Для переноса зажмите и потяните вверх или вниз. Стрелки — шаг, Shift со стрелками — поворот.',
        ' Hold and drag up or down to move. Use arrows to nudge, Shift with arrows to rotate.',
      )
    : tapHint
  useLayoutEffect(() => {
    if (!selection) return
    const node = host.current
    const game = node.parentElement
    const view = game.querySelector(':scope > .view')
    const rail = game.querySelector(':scope > .rail')
    const snow = snowContact(game, 'figure')
    const selected = selection.split(',')
    const parts = new Map(
      Array.from(node.querySelectorAll('button'), (button) => [
        button.dataset.figure,
        {
          button,
          print: button.querySelector('img'),
          shadow: button.previousElementSibling,
          lustre: button.nextElementSibling,
          frost: button.querySelector('.figure-snow'),
          rim: snowPatch(node, 'snow-rim', button.dataset.figure),
        },
      ]),
    )
    let frame, state, clearance, tracing
    let contacts = []
    // A cold start can put the valley on screen before the ceramics. Also
    // handle a live pose appearing when its WebP failed to load.
    function seatVisible(draggedId) {
      const shown = contacts.filter(({ id }) => {
        const { button, rim } = parts.get(id)
        const ready = button.hasAttribute('data-figure-ready')
        if (rim.el.hidden === ready) rim.el.hidden = !ready
        return ready
      })
      snow.update(shown, draggedId)
      // A final pointerup can include both a last move and the release.
      if (draggedId && !state.dragging) snow.update(shown)
    }
    const ready = new MutationObserver(() => seatVisible())
    ready.observe(node, { subtree: true, attributeFilter: ['data-figure-ready'] })
    function fit() {
      const old = frame?.area
      frameRef.current = frame = measureField(view)
      if (old && (old.width !== frame?.area.width || old.height !== frame?.area.height)) {
        snow.reset()
        contacts = []
        tracing = false
      }
      if (!frame) return
      if (game.classList.contains('with-chat'))
        frame.dock = game.querySelector(':scope > .chat-dock')?.offsetLeft
      if (state) place(state)
    }
    function place(next) {
      const previous = state
      state = next
      if (!frame) return
      const sliding = previous?.draft !== next.draft ? next.dragged : undefined
      if (
        frame.base &&
        previous.scale === state.scale &&
        previous.poses === state.poses &&
        previous.outerGifts === state.outerGifts
      ) {
        // A pointer preview already went through resolveDrag. Reuse its neighbours.
        paint(sliding)
        return
      }
      const { viewport, area, rail } = frame
      frame.base = figureSeats(viewport, area, rail, selected, state.scale, state.poses, undefined, {
        outerGifts: state.outerGifts,
        world,
      })
      frame.obstacles = [
        ...figureGiftBounds(viewport, area, state.scale, state.outerGifts),
        figureHornBounds(viewport, area, rail),
      ]
      paint(sliding)
    }
    let tone = '',
      snowTint
    function sky() {
      // The unturned poses are small cached renders. Grade the print only,
      // since the canvas already uses the moving 3D key and sky lights.
      const { dusk, daylight, keyScale, castX, day, snowSeat } = window.valleyLight ?? {}
      if (snowTint !== snowSeat) {
        snowTint = snowSeat
        for (const { shadow, frost } of parts.values()) coverPose(shadow.firstElementChild, frost)
      }
      const exposure =
        1 +
        0.14 * (daylight - Number(day)) -
        0.14 * (1 - keyScale) -
        0.52 * (castX + 0.46 + 0.16 * daylight)
      const tint = (0.25 * dusk).toFixed(2)
      const brightness = exposure.toFixed(2)
      const contrast = (1 - 0.14 * (1 - keyScale)).toFixed(2)
      const neutral = tint === '0.00' && brightness === '1.00' && contrast === '1.00'
      const next =
        Number.isFinite(exposure) && !neutral
          ? `sepia(${tint}) brightness(${brightness}) contrast(${contrast})`
          : ''
      if (tone === next) return
      tone = next
      lighting()
    }
    function lighting() {
      for (const part of parts.values()) {
        if (!part.previous) continue
        const { x, y, width } = part.previous
        const shade = Math.round(canopyShade(game, x, y, width) * 32) / 32
        lightCeramic(game, part, shade)
        lightSnow(game, part)
        if (part.shade === shade && part.tone === tone) continue
        part.shade = shade
        part.tone = tone
        // Both the photographed and rotating pose keep the same exposure.
        // Leave the contact under the feet and the selection ring alone.
        const shelter = shade ? 'brightness(' + (1 - 0.14 * shade) + ')' : ''
        if (shelter) part.button.style.setProperty('--shelter', shelter)
        else part.button.style.removeProperty('--shelter')
        if (tone) part.print.style.setProperty('--shelter', shelter + ' ' + tone)
        else part.print.style.removeProperty('--shelter')
        part.shadow.style.setProperty('--sunlight', 1 - 0.56 * shade)
      }
    }
    function paint(sliding) {
      const { draft, active } = state
      const { area } = frame
      let seats = frame.base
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
      const obstacles = seats.concat(frame.obstacles)
      let changed = seats.length !== contacts.length,
        draggedId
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
          area.width === prev.area.width &&
          area.height === prev.area.height
        )
          continue
        part.previous = { x, y, width, height, area }
        const { button, shadow } = part
        const box = {
          left: x + 'px',
          top: y + 'px',
          width: width + 'px',
          height: height + 'px',
        }
        Object.assign(button.style, box)
        Object.assign(shadow.style, box)
        Object.assign(part.lustre.style, box)
        shadow.style.filter = 'blur(' + Math.max(0.78, height * 0.023) + 'px)'
        const contact = seatCeramic(part, seat, area)
        if (sliding === id && part.contact && figureSlide(part.contact, contact, obstacles))
          draggedId = id
        part.contact = contact
        changed = true
      }
      if (changed) contacts = seats.map(({ id }) => parts.get(id).contact)
      if (changed || (tracing && !state.dragging)) {
        seatVisible(draggedId)
        tracing = draggedId && state.dragging
      }
      lighting()
    }
    sky()
    window.addEventListener('valley-light', sky)
    game.addEventListener('fir-shadow', lighting)
    game.addEventListener('night-lights', lighting)
    game.addEventListener('clearing-lights', lighting)
    layout.current = place
    const observer = new ResizeObserver(fit)
    observer.observe(view)
    observer.observe(game)
    const changes = new MutationObserver(fit)
    changes.observe(game, { attributes: true, attributeFilter: ['class'] })
    if (rail) observer.observe(rail)
    fit()
    const stopMotion = watchFigureMotion(node, parts)
    const stopCover = watchSnowCover(node, (level) => {
      for (const [id, part] of parts) coverCeramic(part, level('figure:' + id))
    })
    return () => {
      stopCover()
      stopMotion()
      ready.disconnect()
      snow.dispose()
      window.removeEventListener('valley-light', sky)
      game.removeEventListener('fir-shadow', lighting)
      game.removeEventListener('night-lights', lighting)
      game.removeEventListener('clearing-lights', lighting)
      layout.current = frameRef.current = null
      node.figureSeats = []
      observer.disconnect()
      changes.disconnect()
      game.style.removeProperty('--figure-clearance')
      for (const { rim, lustre } of parts.values()) {
        releaseLustre(lustre)
        rim.el.remove()
      }
    }
  }, [selection, world, scope])
  // A feed does not resize the viewport. Reuse its last measurement and
  // snow patches, including when a whole room feeds in the same frame.
  useLayoutEffect(() => {
    layout.current?.({
      scale,
      poses,
      draft: preview,
      active,
      outerGifts,
      dragged,
      dragging: editor?.dragging,
    })
  }, [
    selection,
    world,
    scope,
    scale,
    poses,
    preview?.x,
    preview?.y,
    active,
    outerGifts,
    dragged,
    editor?.dragging,
  ])
  useToolsPosition(host, tools, frameRef, toolId, preview, editor?.dragging, poses, scale, outerGifts)
  return (
    <>
      <div
        className="figure-field"
        data-editable={enabled || undefined}
        data-turnable={enabled || visiting || undefined}
        ref={host}
        inert={locked}
        hidden={!selection}
      >
        {figures
          .filter(({ id }) => ids.includes(id))
          .map((figure) => {
            const color = isGnome(figure.id) ? gnomeColor(figure.id, gnomeColors) : undefined
            return (
              <React.Fragment key={figure.id}>
                <span className="figure-cast" aria-hidden="true">
                  <canvas width="0" height="0" />
                </span>
                <button
                  type="button"
                  data-figure={figure.id}
                  data-gnome-color={color}
                  aria-label={t('Рассмотреть фигурку ', 'Inspect figurine ') + figureName(figure, t)}
                  title={figureName(figure, t) + ' · ' + hint}
                  data-angle={angleOf(figure.id)}
                  data-holding={(active === figure.id && editor.dragging) || undefined}
                  data-rotating={(active === figure.id && editor.turning) || undefined}
                  data-editing={active === figure.id || undefined}
                  aria-description={hint}
                  aria-keyshortcuts={
                    (enabled ? 'F2 ' : '') +
                    'Enter Space ArrowUp ArrowDown ArrowLeft ArrowRight Home End'
                  }
                  onFocus={revealFigure}
                  onPointerDown={(event) => controls.current?.start(event, figure.id)}
                  onKeyDown={(event) => controls.current?.onKey(event, figure.id)}
                  onContextMenu={(event) => event.preventDefault()}
                  onClick={(event) => controls.current?.click(event, figure.id)}
                >
                  <span aria-hidden="true" className="snow-contact" />
                  <FigureAngle
                    id={figure.id}
                    day={day}
                    image={figureImage(figure.id, color, day)}
                    angle={angleOf(figure.id)}
                    color={color}
                    turning={active === figure.id && editor.turning}
                  />
                </button>
                <canvas className="figure-lustre" width="0" height="0" aria-hidden="true" />
              </React.Fragment>
            )
          })}
      </div>
      {toolId && (
        <div
          className="figure-tools"
          role="group"
          ref={tools}
          data-edit-figure={active}
          aria-busy={editor.busy}
          data-dragging={editor.dragging || undefined}
          aria-label={t('Положение фигурки', 'Figurine position')}
        >
          <button
            type="button"
            className="figure-reset"
            disabled={editor.busy || poses?.[active] == null}
            aria-label={t('Вернуть на автоматическое место', 'Restore automatic position')}
            title={t('Вернуть на автоматическое место', 'Restore automatic position')}
            onClick={() => controls.current?.reset()}
          >
            <MapPin size={19} aria-hidden="true" />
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
