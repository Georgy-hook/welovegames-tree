import React, { useLayoutEffect, useRef } from 'react'
import { measureField } from './fieldCamera.js'
import { figureName, figures, figureSeats } from './figureSeats.js'
import { snowPatch } from '../snowSeat.js'
import './figure-field.css'

// Ceramic objects are static. One high-resolution photograph of each Blender
// model stays on the clearing. Only opening the cabinet needs the GLB and GL.
export default function FigureField({ ids, t, open, locked, scale }) {
  const host = useRef(null)
  const selection = ids.join(',')
  const layout = useRef(null)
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
    let frame, spread
    function fit() {
      frame = measureField(view)
      if (frame && spread !== undefined) place(spread)
    }
    function place(next) {
      spread = next
      if (!frame) return
      const { viewport, area } = frame
      const seats = figureSeats(viewport, area, frame.rail, selected, spread)
      // Keep the dock above the right-hand row on narrow desktop screens.
      // Never change the field width: opening the chat must not shift the tree.
      const right = seats.filter((seat) => parts.has(seat.id) && seat.x > area.width / 2)
      if (right.length && game.classList.contains('with-chat')) {
        // Ignore the entrance transform of the dock. Its final offset is
        // available on mount, before the opening transition starts.
        const dock = game.querySelector(':scope > .chat-dock')
        const boundary = dock?.offsetLeft
        const overlap = dock && right.filter((s) => s.x + s.width / 2 + 8 > boundary)
        if (overlap?.length)
          game.style.setProperty(
            '--figure-clearance',
            Math.ceil(area.height - Math.min(...overlap.map((s) => s.y - s.height)) + 10) + 'px',
          )
        else game.style.removeProperty('--figure-clearance')
      } else game.style.removeProperty('--figure-clearance')
      for (const { id, x, y, width, height } of seats) {
        const part = parts.get(id)
        if (!part) continue
        const { button, rim } = part
        Object.assign(button.style, {
          left: x + 'px',
          top: y + 'px',
          width: width + 'px',
          height: height + 'px',
        })
        const line = y - height * 0.006
        rim.place(x, line, height * 0.55, height * 0.097, 0.9, 1, x, line, area.width, area.height)
      }
    }
    layout.current = place
    const observer = new ResizeObserver(fit)
    observer.observe(view)
    observer.observe(game)
    const changes = new MutationObserver(fit)
    changes.observe(game, { attributes: true, attributeFilter: ['class'] })
    if (rail) observer.observe(rail)
    fit()
    return () => {
      layout.current = null
      observer.disconnect()
      changes.disconnect()
      game.style.removeProperty('--figure-clearance')
      for (const { rim } of parts.values()) rim.el.remove()
    }
  }, [selection])
  // A feed does not resize the viewport. Reuse its last measurement and
  // snow patches, including when a whole room feeds in the same frame.
  useLayoutEffect(() => {
    layout.current?.(scale)
  }, [selection, scale])
  return (
    <div className="figure-field" ref={host} inert={locked} hidden={!selection}>
      {figures
        .filter(({ id }) => ids.includes(id))
        .map((figure) => (
          <button
            type="button"
            key={figure.id}
            data-figure={figure.id}
            aria-label={t('Рассмотреть фигурку ', 'Inspect figurine ') + figureName(figure, t)}
            title={figureName(figure, t)}
            onClick={() => open('figurines', figure.id)}
          >
            <span aria-hidden="true" className="snow-contact" />
            <img alt="" draggable={false} src={'/tree/figurines/' + figure.id + '.webp'} />
          </button>
        ))}
    </div>
  )
}
