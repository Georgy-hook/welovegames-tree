import React, { useEffect, useRef, useState } from 'react'
import { art } from './session'
import { scratchSurface, ticketSymbols } from './scratchSurface'

export function ScratchTicket({ t, result, full, begin, finish, disabled, waiting }) {
  const root = useRef(null)
  const surface = useRef(null)
  const [ready, setReady] = useState('loading')
  const [cleared, setCleared] = useState([])
  const [tap, setTap] = useState(null)
  const count = cleared.length
  const complete = count === 3 && !!result
  const symbols = ticketSymbols(result, full)
  const available = !disabled && ready === 'ready' && !complete

  useEffect(() => {
    const image = new Image()
    const fail = () => setReady('unavailable')
    image.onerror = fail
    image.onload = () => {
      try {
        surface.current = scratchSurface(root.current, image, (index) =>
          setCleared((prev) => [...prev, index]),
        )
        setReady('ready')
      } catch {
        // The instant button also works with a blocked canvas or broken image.
        fail()
      }
    }
    image.src = art('draw/foil')
    return () => {
      image.onload = image.onerror = null
      surface.current?.dispose()
      surface.current = null
    }
  }, [])

  useEffect(() => {
    if (!complete) return
    // Leave the combination visible for a beat before showing the prize.
    const timer = setTimeout(finish, 720)
    return () => clearTimeout(timer)
  }, [complete, finish])

  let hint = t('Сотрите снежинки', 'Scratch the snowflakes')
  if (waiting) hint = t('Проверяем билет…', 'Checking ticket…')
  else if (disabled) hint = t('Ждём подключения…', 'Waiting for connection…')
  else if (ready === 'unavailable') hint = t('Нажмите «Открыть сразу»', 'Choose “Reveal now”')
  else if (complete) {
    hint =
      result.kind === 'miss' ? t('Значки разные', 'No match') : t('Три одинаковых!', 'Three of a kind!')
  } else if (count) hint = t(`Открыто ${count} из 3`, `${count} of 3 revealed`)

  return (
    <div className="draw-stage scratch-stage">
      <div className="scratch-hint">
        <h3>{hint}</h3>
        <p>
          {tap && !waiting && !count && !result
            ? tap === 'touch'
              ? t('Потрите снежинки пальцем', 'Rub the snowflakes with your finger')
              : t('Зажмите кнопку мыши и потрите', 'Hold down and drag the coin')
            : t('Три одинаковых значка — приз!', 'Match three symbols to win!')}
        </p>
      </div>
      <div
        ref={root}
        data-scratch-card=""
        data-enabled={available || undefined}
        className="scratch-card"
        aria-hidden="true"
        onPointerDown={(e) => available && surface.current?.down(e)}
        onPointerMove={(e) => available && surface.current?.move(e, begin)}
        onPointerUp={(e) => {
          if (surface.current?.end(e)) setTap(e.pointerType)
        }}
        onLostPointerCapture={(e) => surface.current?.end(e)}
        onPointerCancel={(e) => surface.current?.end(e)}
        onPointerLeave={() => surface.current?.leave()}
        onContextMenu={(e) => e.preventDefault()}
      >
        <img className="scratch-print" alt="" draggable="false" src={art('draw/card')} />
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            data-scratch-cell={index}
            data-cleared={cleared.includes(index) || undefined}
          >
            {symbols[index] && (
              <img className="scratch-icon" alt="" src={art(symbols[index])} draggable="false" />
            )}
            <canvas width="160" height="160" data-loading={ready !== 'ready' || undefined} />
          </span>
        ))}
        <span data-scratch-coin="">
          <img alt="" src={art('coin')} draggable="false" />
        </span>
      </div>
    </div>
  )
}
