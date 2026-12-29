import React, { useLayoutEffect, useMemo, useState } from 'react'
import { motionAllowed } from '../motion'
import './match-burst.css'

// Each flight starts inside the old button. Distances are in sprite widths,
// so the fan follows the board through a resize without measuring any tiles.
function flights({ group, cell, size, tier, double }) {
  const centre = group.reduce((sum, i) => sum + (i % 6), 0) / size
  const reach = 58 + 28 * tier + 4 * Math.min(size, 15)
  const paths = []
  for (const [k, i] of group.entries()) {
    const x = i % 6
    const y = Math.floor(i / 6)
    const distance = Math.hypot(x - (cell % 6), y - Math.floor(cell / 6))
    // Alternate the middle of a vertical run. On the outside columns
    // favour a high arc instead of flinging the emote out of the crop.
    const side = Math.abs(x - centre) < 0.4 ? (k % 2 ? 1 : -1) : Math.sign(x - centre)
    const speed = 0.78 + ((k * 3 + x) % 5) * 0.09
    const spread = Math.min(1.05, 0.35 + Math.abs(x - centre) * 0.49)
    // Let the outside column lead. Limit the next columns' travel too,
    // otherwise they catch up and pile all the faces into the corners.
    const room = side < 0 ? x : 5 - x
    const travel = Math.min(23 + room * 63, reach * spread * speed)
    const lift = Math.min(12 + y * 71, reach * speed * (room === 0 ? 1.1 : 0.78))
    // At the top rim fan into the board, unless another face is rising
    // through this column. Otherwise a whole top row barely moves.
    const inward = y === 0 && !group.includes(i + 6) ? reach * (!room ? 1.38 : 1.7 - 1.3 * spread) : 0
    paths[i] = {
      '--drift': `${side * Math.round(travel)}% ${Math.round(inward)}%`,
      '--lift': -Math.round(lift) + '%',
      '--fall': y === 5 ? '-20%' : Math.round(reach * (y === 0 ? 0.9 : 0.32)) + '%',
      '--spin': side * Math.round((23 + tier * 24) * speed) + 'deg',
      '--lag': Math.min(34, Math.round(distance * 9)) + 'ms',
      '--pop': 1 + tier * 0.07 + (i === cell ? 0.08 : 0),
      '--spark': double || tier > 1 || i === cell ? 'var(--fair-star)' : 'var(--fair-flake)',
    }
  }
  return paths
}

export function useMatchBurst({ matchFx }) {
  // Commit the flight and refill together, so no frame of the new board
  // is painted between them and a large clear costs just one grid render.
  const [finished, setFinished] = useState(null)
  const burst = useMemo(() => {
    if (
      !matchFx ||
      matchFx === finished ||
      !motionAllowed() ||
      window.matchMedia('(forced-colors: active)').matches
    )
      return null
    return { ...matchFx, paths: flights(matchFx) }
  }, [matchFx, finished])

  useLayoutEffect(() => {
    if (!burst) return
    // Returning to the tab, or re-enabling motion, must not restart a clear.
    const stop = () => setFinished(matchFx)
    const media = window.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)')
    const motion = new MutationObserver(stop)
    motion.observe(document.documentElement, { attributeFilter: ['data-motion'] })
    media.addEventListener('change', stop)
    document.addEventListener('visibilitychange', stop)
    // On the last deal the old emotes are still on the server board. Keep
    // their replacements in place until the results take over.
    const timer = burst.final ? null : setTimeout(stop, burst.duration + 40)
    return () => {
      clearTimeout(timer)
      motion.disconnect()
      media.removeEventListener('change', stop)
      document.removeEventListener('visibilitychange', stop)
    }
  }, [burst, matchFx])
  return burst
}

// A final clear has no replacement. Keep those same span/img nodes
// and the decoded faces instead of cloning an entire closing board.
export default function MatchPiece({ burst, index, image, gain, distance, onError }) {
  return (
    <span
      className={burst ? 'match-launch' : distance ? 'match-drop' : undefined}
      aria-hidden="true"
      style={
        burst
          ? burst.paths[index]
          : distance
            ? {
                '--column': index % 6,
                '--drop': `calc(${-distance} * (100% + var(--match-space) + 2px))`,
              }
            : undefined
      }
    >
      <img
        className={burst ? 'match-fly' : undefined}
        data-from={burst ? index : undefined}
        src={image}
        alt=""
        draggable={false}
        onError={onError}
      />
      {burst?.cell === index && <b className="match-points">+{gain}</b>}
    </span>
  )
}
