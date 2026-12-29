import React, { useEffect, useState } from 'react'
import { motionAllowed } from '../motion.js'

const extras = {
  snow: {
    bets: 'bet-slip',
    impact: 'impact',
    splat: 'splat',
    casino: 'slots',
    gust: 'gust',
    syberia: 'syberia',
  },
  lights: { aqua: 'aqua', ruby: 'ruby' },
}

const partyURL = (file) => '/arcade/party/' + file + '.webp'

// Start the first ticket and its pieces while the board is being prepared.
// The same pending entries are used in practice and in the timed duel.
export function warmDuelArt(decals) {
  const { bets, impact } = extras.snow
  const files = motionAllowed() ? [bets, impact] : [bets]
  decals.ready(files.map(partyURL), decals.signal).catch(() => {})
}

// Warm-up and match share one image cache. Extras never block the timer
// and are cancelled together on exit, even if a component remounts.
export function useRoundArt({ kind, decals }) {
  const [images, setImages] = useState(null)
  useEffect(() => {
    if (!decals || !extras[kind]) return
    let active = true
    for (const [name, file] of Object.entries(extras[kind])) {
      if (name === 'impact' && !motionAllowed()) continue
      const path = partyURL(file)
      decals.ready([path], decals.signal).then(
        () => {
          if (!active || decals.signal.aborted) return
          const url = decals.url(path)
          setImages((prev) => ({ ...(prev?.decals === decals && prev), decals, [name]: url }))
        },
        () => {}, // The decoded bullseye or standard lamp remains playable offline.
      )
    }
    return () => {
      active = false
    }
  }, [decals, kind])
  return images?.decals === decals ? images : null
}

// Key by turn or level. An asset arriving under a player's finger should
// only appear at the next reveal, never in the middle of a move.
export function RoundIcon({ src, fallback, className }) {
  const [image] = useState(src || fallback)
  return <img className={className} draggable="false" src={image} alt="" />
}
