import { gnomeIds } from '../../shared/figurines.mjs'
import { playFx } from './effects.js'
import { soundSprite } from './rewardAudio.js'

// A soft contact against a hollow body. The low thud dies first and the
// glazed shell keeps a few inharmonic modes. Render once, on the first tap.
const open = soundSprite((context) => {
  const rate = 32000
  const buffer = context.createBuffer(1, rate * 0.18, rate)
  const pcm = buffer.getChannelData(0)
  let noise = 0,
    seed = 937
  for (let i = 1; i < pcm.length; i++) {
    const t = i / rate
    const phase = 2 * Math.PI * t
    const attack = 1 - Math.exp(-t / 0.00032)
    // Keep the contact texture identical across devices.
    seed = (seed * 16807) % 2147483647
    noise = noise * 0.64 + (seed / 2147483647 - 0.5) * 0.36
    pcm[i] =
      attack *
      (noise * 0.43 * Math.exp(-t / 0.0027) +
        0.24 * Math.sin(phase * 356) * Math.exp(-t / 0.005) +
        0.26 * Math.sin(phase * 823) * Math.exp(-t / 0.012) +
        0.13 * Math.sin(phase * 1541) * Math.exp(-t / 0.028) +
        0.075 * Math.sin(phase * 2537) * Math.exp(-t / 0.014) +
        0.052 * Math.sin(phase * 4011) * Math.exp(-t / 0.006))
  }
  return buffer
})

// A heavier cast sounds lower and rings a little longer. Keep repeated
// taps close in pitch even when switching between the eight gnomes.
const pitchById = {
  juice: 0.91,
  tabula: 1.04,
  welovegames: 0.86,
  bigrussianmum: 0.98,
  dmitry_bale: 0.95,
  lamb: 1.1,
  frog: 1.16,
  ...Object.fromEntries(gnomeIds.map((id, i) => [id, 1.05 + i * 0.014])),
}

export function knockPorcelain(id, pan = 0) {
  if (typeof id !== 'string' || !Object.hasOwn(pitchById, id)) return
  const pitch = pitchById[id]
  return playFx('porcelain', {
    local: open,
    scope: 'tree',
    rate: pitch * (0.989 + Math.random() * 0.022),
    volume: 0.54 / Math.sqrt(pitch),
    pan: Number.isFinite(pan) ? Math.min(1, Math.max(-1, pan)) * 0.62 : 0,
  })
}
