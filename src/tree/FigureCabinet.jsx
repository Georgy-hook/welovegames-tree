import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { figureImage as image } from './figureAssets.js'
import { figureName, figures } from './figureSeats.js'
import './figure-cabinet.css'

const angles = [0, 45, 90, 135, 180, -135, -90, -45]

function useFigureView(canvas, id, angle) {
  const [view, setView] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (failed) {
      delete canvas.current.dataset.figureReady
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const node = canvas.current
    let renderer
    function unavailable() {
      if (!signal.aborted) setFailed(true)
    }
    node.addEventListener('webglcontextlost', unavailable)
    async function open() {
      const { createFigureView } = await import('./figureView.js')
      if (signal.aborted) return
      renderer = await createFigureView(node, signal)
      if (signal.aborted) renderer?.dispose()
      else setView(renderer)
    }
    open().catch(unavailable)
    return () => {
      node.removeEventListener('webglcontextlost', unavailable)
      controller.abort()
      renderer?.dispose()
    }
  }, [canvas, failed])

  useLayoutEffect(() => {
    if (!view || failed) return
    try {
      view.show(id, angle)
    } catch {
      setFailed(true)
    }
  }, [view, failed, id, angle])
  return !!view && !failed
}

export default function FigureCabinet({ initial, t, selected = [], toggle, busy }) {
  const [id, setId] = useState(() => figures.find((item) => item.id === initial)?.id ?? figures[0].id)
  const [step, setStep] = useState(0)
  const canvas = useRef(null)
  const swipe = useRef(null)
  const name = figureName(
    figures.find((item) => item.id === id),
    t,
  )
  const placed = selected.includes(id)
  const angle = angles[step]
  const ready = useFigureView(canvas, id, angle)
  const label = angle === 0 ? t('Анфас', 'Front') : angle === 180 ? t('Сзади', 'Back') : angle + '°'

  function turn(direction) {
    setStep((current) => (current + direction + angles.length) % angles.length)
  }

  function select(next) {
    setId(next)
    setStep(0)
  }

  // The dialog itself holds focus when opened. Keep Tab and Escape with Modal.
  useEffect(() => {
    const dialog = canvas.current.closest('[role="dialog"]')
    function key(event) {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.isComposing)
        return
      const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
      if (!direction) return
      const choice = event.target.closest('[data-figure]')
      if (choice) {
        const choices = [...choice.parentElement.children]
        const next = choices[(choices.indexOf(choice) + direction + choices.length) % choices.length]
        next.focus({ preventScroll: true })
        select(next.dataset.figure)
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
    <div className="figure-cabinet">
      <div
        className="figure-stage"
        role="img"
        aria-label={ready ? name + ', ' + label : name}
        onPointerDown={start}
        onPointerUp={finish}
        onPointerCancel={() => (swipe.current = null)}
      >
        {!ready && <img key={id} src={image(id)} alt="" draggable={false} />}
        <canvas
          ref={canvas}
          data-angle={ready ? angle : 0}
          aria-hidden="true"
          style={{ visibility: ready ? 'visible' : 'hidden' }}
        />
      </div>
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
          {ready && <small>{label}</small>}
        </div>
        {ready && (
          <button type="button" aria-label={t('Следующий ракурс', 'Next view')} onClick={() => turn(1)}>
            <ChevronRight aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="figure-shelf" role="group" aria-label={t('Фигурки', 'Figurines')}>
        {figures.map((item) => (
          <button
            key={item.id}
            type="button"
            data-figure={item.id}
            aria-label={
              toggle && selected.includes(item.id)
                ? figureName(item, t) + t(', под моей ёлкой', ', under my tree')
                : figureName(item, t)
            }
            aria-pressed={item.id === id}
            title={figureName(item, t)}
            onClick={() => select(item.id)}
          >
            <img src={image(item.id)} alt="" draggable={false} />
            {toggle && selected.includes(item.id) && <Check size={16} aria-hidden="true" />}
          </button>
        ))}
      </div>
      {toggle && (
        <button
          type="button"
          className={placed ? 'btn figure-toggle soft' : 'btn figure-toggle'}
          aria-pressed={placed}
          disabled={busy}
          onKeyDown={(event) => {
            if (event.repeat && event.key === 'Enter') event.preventDefault()
          }}
          onClick={() => toggle(id)}
        >
          {placed
            ? t('Убрать с моей ёлки', 'Remove from my tree')
            : t('Поставить под мою ёлку', 'Place under my tree')}
        </button>
      )}
    </div>
  )
}
