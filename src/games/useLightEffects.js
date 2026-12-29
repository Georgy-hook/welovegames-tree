import { useContext, useLayoutEffect, useState } from 'react'
import { createLightInput, projectLamps } from '../../shared/lights.mjs'
import { motionAllowed } from '../motion.js'
import { ArcadeFeedback } from './arcadeSounds.js'
import { lampChanges, playLampChanges } from './lightsFeedback.js'

// Keep the animation on the same image until that bulb changes direction.
// In particular, a render between a server reply and queue.sync isn't a tap.
function pulsesFor(previous, g, changes) {
  const same = previous?.id === g.id && previous.level === g.level
  const pulses = changes.map((change, i) => change ?? (same ? previous.pulses[i] : undefined))
  return { id: g.id, level: g.level, pulses }
}

export function useLightEffects(g, pending, setPending) {
  const play = useContext(ArcadeFeedback)
  const [fx, setFx] = useState(null)
  const [input] = useState(() =>
    createLightInput(setPending, undefined, (board, before, cell, at) => {
      const after = projectLamps({ ...board, lamps: before }, [cell])
      const changes = lampChanges(before, after)
      if (motionAllowed()) setFx((prev) => pulsesFor(prev, board, changes))
      playLampChanges(play, changes, board, at)
    }),
  )
  useLayoutEffect(() => {
    if (!motionAllowed() || g.silent) return setFx(null)
    const { changes, wave } = g.lightFx ?? {}
    if (changes) setFx((prev) => pulsesFor(prev, g, changes))
    if (wave) setFx((prev) => ({ ...prev, id: g.id, level: g.level, pulses: prev?.pulses ?? [], wave }))
  }, [g])
  useLayoutEffect(() => {
    const clear = () => setFx(null)
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    media.addEventListener('change', clear)
    document.addEventListener('visibilitychange', clear)
    return () => {
      media.removeEventListener('change', clear)
      document.removeEventListener('visibilitychange', clear)
    }
  }, [])
  const current = fx && fx.id === g.id && fx.level === g.level ? fx : null
  return {
    input,
    lamps: g.blocked ? g.lamps : projectLamps(g, pending),
    pulses: current?.pulses ?? [],
    wave: g.blocked ? current?.wave : null,
  }
}
