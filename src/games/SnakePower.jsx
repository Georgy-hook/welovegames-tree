import React, { useLayoutEffect, useRef, useState } from 'react'
import { col, row, size } from '../../shared/snake.mjs'
import { motionAllowed } from '../motion.js'
import './snake-power.css'

// Lift off diagonally, clear of the next straight step. Prefer an empty
// tile behind the head and keep the whole effect inside the rink at seams.
function flight(cell, { body, dir, food, power }) {
  const x = col(cell)
  const y = row(cell)
  const dx = dir === 1 ? -1 : 1
  const dy = dir === 0 ? 1 : -1
  const [sx, sy] = dir % 2 ? [dx, -dy] : [-dx, dy]
  const offsets = [
    [dx, dy],
    [sx, sy],
    [-sx, -sy],
    [-dx, -dy],
  ]
  let best = Infinity
  const style = {
    left: ((x + 0.5) * 100) / size + '%',
    top: ((y + 0.5) * 100) / size + '%',
    width: 100 / size + '%',
  }
  for (const [u, v] of offsets) {
    if (x + u < 0 || x + u >= size || y + v < 0 || y + v >= size) continue
    const target = cell + u + v * size
    const cost = target === food || target === power?.cell ? 2 : Number(body.includes(target))
    if (cost >= best) continue
    // At a corner the only diagonal may contain food. Use the side
    // perpendicular to travel rather than covering the next target.
    style['--rise-x'] = cost === 2 && dir % 2 ? '0%' : u * 82 + '%'
    style['--rise-y'] = cost === 2 && !(dir % 2) ? '0%' : v * 82 + '%'
    best = cost
    if (!cost) break
  }
  return style
}

export default function SnakePower({ current, pictures }) {
  const last = useRef(null)
  const [hit, setHit] = useState(null)
  const { id, tick, silent, picked, saved, body, interval, trimmed, previousTail } = current
  useLayoutEffect(() => {
    const sameRound = last.current && last.current.id === id
    if (!sameRound || silent || document.hidden) setHit(null)
    if (sameRound && tick <= last.current.tick) return
    last.current = { id, tick }
    if (silent || document.hidden || (!saved && !picked)) return
    const moving = motionAllowed()
    setHit({
      tick,
      kind: saved ? 'saved' : picked,
      cell: body[0],
      origin: flight(body[0], current),
      duration: moving ? Math.min(540, Math.max(405, interval * 1.6)) : 220,
      // The server reports the first detached link, even across a wrap.
      tail: moving && picked === 'leaf' && trimmed ? flight(previousTail, current) : null,
      trimmed,
    })
  }, [current])

  // Keep the burst alive across ordinary steps. An immediate save replaces
  // the shield pickup, and a background tab never resumes an old animation.
  useLayoutEffect(() => {
    if (!hit) return
    const clear = () => setHit(null)
    const timer = setTimeout(clear, hit.duration + 25)
    document.addEventListener('visibilitychange', clear)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', clear)
    }
  }, [hit])

  if (!hit) return null
  const src = pictures[hit.kind === 'saved' ? 'shield' : hit.kind]
  return (
    <span
      key={hit.tick}
      className="wg-power-burst"
      aria-hidden
      data-power={hit.kind}
      data-tick={hit.tick}
      data-cell={hit.cell}
      style={{ '--power-life': hit.duration + 'ms' }}
    >
      <span className="wg-power-lift" style={hit.origin}>
        <img className="wg-power-token" src={src} alt="" draggable={false} />
        {hit.kind === 'saved' && <img className="wg-shield-half" src={src} alt="" draggable={false} />}
        {hit.kind === 'snow' && (
          <>
            <img className="wg-ice-chip" src={src} alt="" draggable={false} />
            <img className="wg-ice-chip" src={src} alt="" draggable={false} />
          </>
        )}
      </span>
      {hit.tail && (
        <span className="wg-power-lift wg-leaf-trim" style={hit.tail}>
          {Array.from({ length: hit.trimmed }, (_, i) => (
            <img
              key={i}
              style={{ '--fan': i - (hit.trimmed - 1) / 2 }}
              src={src}
              alt=""
              draggable={false}
            />
          ))}
        </span>
      )}
    </span>
  )
}
