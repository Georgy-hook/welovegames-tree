import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { art } from './session'
import { readyImages } from './readyImages'
import { scratchSurface, ticketSymbols } from './scratchSurface'

// Use the very same printed ticket, symbols and registration on the receipt.
export function TicketPrint({ symbols, cleared }) {
  return (
    <>
      <img className="scratch-print" alt="" draggable="false" src={art('draw/card')} />
      {[0, 1, 2].map((index) => (
        <span key={index} data-scratch-cell={index} data-cleared={cleared?.includes(index) || undefined}>
          {symbols[index] && (
            <img className="scratch-icon" alt="" src={art(symbols[index])} draggable="false" />
          )}
          {cleared && <canvas width="160" height="160" />}
        </span>
      ))}
    </>
  )
}

export function ScratchTicket({ t, result, full, origin, begin, finish, disabled, waiting, sounds }) {
  const root = useRef(null)
  const surface = useRef(null)
  const shown = useRef(0)
  const [ready, setReady] = useState('loading')
  const [cleared, setCleared] = useState([])
  const [holding, setHolding] = useState(false)
  const [tap, setTap] = useState(null)
  const count = cleared.length
  const complete = count === 3 && !!result
  const symbols = ticketSymbols(result, full)
  const available = !disabled && ready === 'ready' && !complete

  useLayoutEffect(() => {
    // On a slow connection a cleared cell may still be waiting for its icon.
    if (!result) return
    while (shown.current < count) sounds.seal(shown.current++)
  }, [count, result, sounds])

  useLayoutEffect(() => {
    const card = root.current
    // Measure on departure so rotation or a previous receipt changing the
    // dialog height cannot send the ticket flying from an old position.
    return () => {
      origin.current = {
        x: card.offsetLeft + card.offsetWidth / 2,
        y: card.offsetTop + card.offsetHeight / 2,
        width: card.offsetWidth,
        shown: shown.current,
      }
    }
  }, [origin])

  useEffect(() => {
    const loading = new AbortController()
    const { signal } = loading
    // Load the print and every possible symbol before the first paid gesture.
    // A quick swipe must never expose an empty cell on a slow connection.
    const images = ['draw/foil', 'draw/card', 'coin', 'draw/pouch', full ? 'draw/globe' : 'gift']
    const fail = () => {
      if (signal.aborted) return
      loading.abort()
      setReady('unavailable')
    }
    const deadline = setTimeout(fail, 15000)
    setReady('loading')
    readyImages(images.map(art), signal)
      .then(([foil]) => {
        if (signal.aborted) return
        surface.current = scratchSurface(
          root.current,
          foil,
          (index) => setCleared((prev) => [...prev, index]),
          setHolding,
          sounds,
        )
        clearTimeout(deadline)
        setReady('ready')
      })
      .catch(fail)
    return () => {
      clearTimeout(deadline)
      loading.abort()
      surface.current?.dispose()
      surface.current = null
    }
  }, [sounds, full])

  useEffect(() => {
    if (!complete || holding) return
    // A finger can still cover the last seal. Give the player a full
    // reading interval on release, including after switching tabs.
    let timer
    const read = () => {
      clearTimeout(timer)
      if (document.hidden) return
      // Coming back to a pending draw starts a fresh reading interval.
      // Re-arm the finale without repeating the three seal sounds.
      sounds.prepare()
      timer = setTimeout(finish, 2600)
    }
    read()
    document.addEventListener('visibilitychange', read)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', read)
    }
  }, [complete, holding, finish, sounds])

  let hint = t('Сотрите снежинки', 'Scratch the snowflakes')
  if (waiting) hint = t('Проверяем билет…', 'Checking ticket…')
  else if (disabled) hint = t('Ждём подключения…', 'Waiting for connection…')
  else if (ready === 'loading') hint = t('Готовим билет…', 'Getting your ticket ready…')
  else if (ready === 'unavailable') hint = t('Нажмите «Открыть сразу»', 'Choose “Reveal now”')
  else if (complete) {
    hint =
      result.kind === 'miss' ? t('Значки разные', 'No match') : t('Три одинаковых!', 'Three of a kind!')
  } else if (count) hint = t(`Открыто ${count} из 3`, `${count} of 3 revealed`)

  let detail = t('Три одинаковых значка — приз!', 'Match three symbols to win!')
  if (complete) {
    detail =
      result.kind === 'miss'
        ? t('В этот раз без приза', 'No prize this time')
        : t('Вы выиграли!', 'You won!')
  } else if (tap && !waiting && !count && !result) {
    detail =
      tap === 'touch'
        ? t('Потрите снежинки пальцем', 'Rub the snowflakes with your finger')
        : t('Зажмите кнопку мыши и потрите', 'Hold down and drag the coin')
  }

  return (
    <div className="draw-stage scratch-stage" data-unprinted={ready !== 'ready' || undefined}>
      <div className="scratch-hint">
        <h3>{hint}</h3>
        <p>{detail}</p>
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
        <TicketPrint symbols={symbols} cleared={cleared} />
        <span data-scratch-coin="">
          <img alt="" src={art('coin')} draggable="false" />
        </span>
      </div>
    </div>
  )
}
