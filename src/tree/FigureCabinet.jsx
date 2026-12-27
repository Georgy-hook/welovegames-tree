import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { figureType, gnomeColor, gnomeColors, gnomeIds, isGnome } from '../../shared/figurines.mjs'
import { figureImage as image, gnomePaint } from './figureAssets.js'
import { cabinetFigures, figureName, figures } from './figureSeats.js'
import './figure-cabinet.css'

const angles = [0, 45, 90, 135, 180, -135, -90, -45]

const paints = {
  red: ['Красный', 'Red'],
  amber: ['Янтарный', 'Amber'],
  lemon: ['Лимонный', 'Lemon'],
  pine: ['Хвойный', 'Pine'],
  aqua: ['Бирюзовый', 'Aqua'],
  blue: ['Синий', 'Blue'],
  violet: ['Фиолетовый', 'Violet'],
  rose: ['Розовый', 'Rose'],
}

function useFigureView(canvas, id, angle, color) {
  const view = useRef(null)
  const [shown, setShown] = useState(null)
  const [lost, setLost] = useState(false)
  useLayoutEffect(() => {
    const node = canvas.current
    function dispose() {
      view.current?.controller.abort()
      view.current?.renderer.dispose()
      view.current = null
      delete node.dataset.figureReady
    }
    function unavailable() {
      dispose()
      setLost(true)
    }
    node.addEventListener('webglcontextlost', unavailable)
    return () => {
      node.removeEventListener('webglcontextlost', unavailable)
      dispose()
    }
  }, [canvas])

  useLayoutEffect(() => {
    if (lost) return
    const node = canvas.current
    const type = figureType(id)
    let current = true
    let opening
    async function show() {
      if (!view.current) {
        const { createFigureView, prepareFigure } = await import('./figureView.js')
        if (!current) return
        opening = new AbortController()
        const renderer = await createFigureView(node, opening.signal, false, id)
        if (!current || opening.signal.aborted) {
          renderer?.dispose()
          return
        }
        view.current = { renderer, controller: opening, prepareFigure, loaded: new Set([type]) }
      }
      const active = view.current
      if (!active.loaded.has(type)) {
        delete node.dataset.figureReady
        await active.prepareFigure(id)
        if (!current || active.controller.signal.aborted) return
        active.loaded.add(type)
      }
      active.renderer.show(id, angle, color)
      setShown(id)
    }
    // A slow collection must not replace a more recent choice. A failed
    // request leaves the still image and other loaded models available.
    show().catch(() => {
      if (current) {
        delete node.dataset.figureReady
        setShown(null)
      }
    })
    return () => {
      current = false
      // Only abort an unfinished first load. Reuse an established renderer
      // across colours, camera angles and the two independent archives.
      if (opening && view.current?.controller !== opening) opening.abort()
    }
  }, [canvas, id, angle, color, lost])
  return shown === id && !lost
}

export default function FigureCabinet({
  initial,
  t,
  selected = [],
  colors,
  guestColors,
  initialColor,
  toggle,
  busy,
}) {
  const [id, setId] = useState(() => figures.find((item) => item.id === initial)?.id ?? figures[0].id)
  const [step, setStep] = useState(0)
  const canvas = useRef(null)
  const swipe = useRef(null)
  // Visiting a slot with the same number as one of ours must never select
  // our copy for editing. Freeze the clicked colour across guest updates.
  const [guest, setGuest] = useState(() => isGnome(initial) && !!guestColors)
  const [paint, setPaint] = useState(() =>
    guest
      ? gnomeColors.includes(initialColor)
        ? initialColor
        : gnomeColor(initial, guestColors)
      : null,
  )
  const gnome = isGnome(id)
  const mine = gnomeIds.filter((slot) => selected.includes(slot))
  const free = gnomeIds.find((slot) => !selected.includes(slot))
  const placed = !guest && selected.includes(id)
  const color = gnome ? (paint ?? gnomeColor(id, colors)) : undefined
  const dirty = gnome && placed && color !== gnomeColor(id, colors)
  const name = guest
    ? t('Гномик в гостях', 'Guest gnome')
    : figureName(
        figures.find((item) => item.id === id),
        t,
      )
  const angle = angles[step]
  const ready = useFigureView(canvas, id, angle, color)
  const label = angle === 0 ? t('Анфас', 'Front') : angle === 180 ? t('Сзади', 'Back') : angle + '°'

  function turn(direction) {
    setStep((current) => (current + direction + angles.length) % angles.length)
  }

  function select(next, type = false) {
    if (busy) return
    setGuest(false)
    setPaint(null)
    setId(type && isGnome(next) ? (mine[0] ?? free) : next)
    if (type) setStep(0)
  }

  async function save(slot, visible) {
    if (!slot || busy) return
    const saved = await toggle(slot, visible, color)
    if (!saved || !gnome) return
    setGuest(false)
    const other = mine.find((item) => item !== slot)
    setId(visible ? slot : (other ?? slot))
    setPaint(!visible && !other ? color : null)
  }

  // The dialog itself holds focus when opened. Keep Tab and Escape with Modal.
  useEffect(() => {
    const dialog = canvas.current.closest('[role="dialog"]')
    function key(event) {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.isComposing)
        return
      const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
      if (!direction) return
      const choice = event.target.closest('[data-figure], [data-gnome-color], [data-gnome-id]')
      if (choice) {
        const choices = [...choice.parentElement.querySelectorAll('button:not(.gnome-add)')]
        const next = choices[(choices.indexOf(choice) + direction + choices.length) % choices.length]
        next.focus({ preventScroll: true })
        next.click()
      } else if (ready) turn(direction)
      else return
      event.preventDefault()
    }
    dialog?.addEventListener('keydown', key)
    return () => dialog?.removeEventListener('keydown', key)
  }, [ready])

  function start(event) {
    if (!ready || !event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    swipe.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY }
  }

  function finish(event) {
    const origin = swipe.current
    if (!ready || origin?.pointer !== event.pointerId) return
    swipe.current = null
    const dx = event.clientX - origin.x
    if (Math.abs(dx) >= 30 && Math.abs(dx) > Math.abs(event.clientY - origin.y)) turn(dx < 0 ? 1 : -1)
  }

  return (
    <div
      className="figure-cabinet"
      data-current-figure={id}
      data-color={color}
      data-guest={guest || undefined}
      aria-busy={busy}
      onKeyDown={(event) => {
        if (event.repeat && event.key === 'Enter') event.preventDefault()
      }}
    >
      <div
        className="figure-stage"
        role="img"
        aria-label={ready ? name + ', ' + label : name}
        onPointerDown={start}
        onPointerUp={finish}
        onPointerCancel={() => (swipe.current = null)}
      >
        {!ready && <img key={id} src={image(id, color)} alt="" draggable={false} />}
        <canvas
          ref={canvas}
          data-angle={ready ? angle : 0}
          aria-hidden="true"
          style={{ visibility: ready ? 'visible' : 'hidden' }}
        />
      </div>
      <div className="figure-choices">
        <div className="figure-angles">
          {ready && (
            <button
              type="button"
              aria-label={t('Предыдущий ракурс', 'Previous view')}
              onClick={() => turn(-1)}
            >
              <ChevronLeft aria-hidden="true" />
            </button>
          )}
          <div role="status" aria-atomic="true">
            <h3>{name}</h3>
            {(ready || gnome) && (
              <small>{[gnome && t(...paints[color]), ready && label].filter(Boolean).join(' · ')}</small>
            )}
          </div>
          {ready && (
            <button
              type="button"
              aria-label={t('Следующий ракурс', 'Next view')}
              onClick={() => turn(1)}
            >
              <ChevronRight aria-hidden="true" />
            </button>
          )}
        </div>
        {gnome && (
          <div className="gnome-palette" role="group" aria-label={t('Цвет гномика', 'Gnome colour')}>
            {gnomeColors.map((value) => (
              <button
                type="button"
                key={value}
                data-gnome-color={value}
                style={{ '--paint': gnomePaint[value] }}
                aria-label={t(...paints[value])}
                title={t(...paints[value])}
                aria-pressed={value === color}
                disabled={busy}
                onClick={() => setPaint(value)}
              >
                {value === color && <Check size={17} aria-hidden="true" />}
              </button>
            ))}
          </div>
        )}
        {gnome && mine.length > 0 && (
          <div className="gnome-copies" role="group" aria-label={t('Мои гномики', 'My gnomes')}>
            {mine.map((slot) => {
              const saved = gnomeColor(slot, colors)
              const title = figureName({ id: slot }, t) + ' · ' + t(...paints[saved])
              return (
                <button
                  key={slot}
                  type="button"
                  data-gnome-id={slot}
                  aria-label={title}
                  title={title}
                  aria-pressed={placed && id === slot}
                  style={{ '--paint': gnomePaint[saved] }}
                  disabled={busy}
                  onClick={() => select(slot)}
                >
                  {gnomeIds.indexOf(slot) + 1}
                </button>
              )
            })}
            {free && toggle && placed && (
              <button
                className="gnome-add"
                type="button"
                disabled={busy}
                aria-label={t('Добавить ещё гномика под мою ёлку', 'Add another gnome under my tree')}
                title={t('Добавить ещё гномика', 'Add another gnome')}
                onClick={() => save(free, true)}
              >
                <Plus size={18} aria-hidden="true" />
                {mine.length < 6 && t('Ещё', 'More')}
              </button>
            )}
          </div>
        )}
        <div className="figure-shelf" role="group" aria-label={t('Фигурки', 'Figurines')}>
          {cabinetFigures.map((item) => {
            const isGroup = isGnome(item.id)
            const title = isGroup ? t('Гномики', 'Gnomes') : figureName(item, t)
            const under = isGroup ? mine.length > 0 : selected.includes(item.id)
            return (
              <button
                key={item.id}
                type="button"
                data-figure={item.id}
                aria-label={toggle && under ? title + t(', под моей ёлкой', ', under my tree') : title}
                aria-pressed={item.id === figureType(id)}
                title={title}
                aria-disabled={busy}
                onClick={() => select(item.id, true)}
              >
                <img
                  src={image(item.id, isGroup ? (color ?? gnomeColor(mine[0], colors)) : undefined)}
                  alt=""
                  draggable={false}
                />
                {toggle && under && <Check size={16} aria-hidden="true" />}
              </button>
            )
          })}
        </div>
        {toggle && (
          <div className="figure-actions">
            {gnome &&
              placed &&
              (dirty ? (
                <button
                  type="button"
                  className="btn gnome-apply"
                  disabled={busy}
                  onClick={() => save(id, true)}
                >
                  {t('Перекрасить', 'Repaint')}
                </button>
              ) : (
                <span className="gnome-count">
                  {t('Мои гномики', 'My gnomes')} {mine.length}/{gnomeIds.length}
                </span>
              ))}
            <button
              type="button"
              className={placed ? 'btn figure-toggle soft' : 'btn figure-toggle'}
              aria-pressed={placed}
              disabled={busy || (gnome && !placed && !free)}
              onClick={() => save(gnome && !placed ? free : id, !placed)}
            >
              {gnome && placed
                ? t('Убрать', 'Remove')
                : placed
                  ? t('Убрать с моей ёлки', 'Remove from my tree')
                  : gnome && !free
                    ? t('Уже 8 гномиков под моей ёлкой', '8 gnomes already under my tree')
                    : t('Поставить под мою ёлку', 'Place under my tree')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
