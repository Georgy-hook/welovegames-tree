import { scenes } from './catalog.js'

const gaps = { normal: [24, 46], often: [8, 17], rare: [60, 110] }
export function delay(mode, first, random = Math.random) {
  if (!Object.hasOwn(gaps, mode)) return null
  const [min, max] = first ? [4, 8] : gaps[mode]
  return Math.round(1000 * (min + random() * (max - min)))
}

// Draw without replacement. A streak of three arrivals on one side
// guarantees the next visitor comes from the opposite direction.
export function program(random = Math.random) {
  let deck = [],
    last,
    direction = 0,
    streak = 0
  return {
    next(id) {
      if (!deck.length) deck = [...scenes]
      const fresh = deck.filter((s) => s.actor !== last?.actor)
      const choices = fresh.length ? fresh : deck
      const scene = scenes.find((s) => s.id === id) || choices[Math.floor(random() * choices.length)]
      deck = deck.filter((s) => s !== scene)
      last = scene
      let sign = random() < 0.5 ? 1 : -1
      if (streak >= 3) sign = -direction
      streak = sign === direction ? streak + 1 : 1
      direction = sign
      return { scene, side: sign > 0 ? 'left' : 'right' }
    },
  }
}
