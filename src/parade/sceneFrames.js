import { catFrames, looseBallFrames } from './cat.js'

// Compare elapsed time, never the timestamp of the last paint. Only
// particle simulation and live 3D have a budget. A sprite keeps moving
// between drawings, including on 75/90 Hz and in the WebGL fallback.
export function stageSample(elapsed, actor, liveModel) {
  const hz = actor === 'wind' ? 15 : liveModel ? 30 : 0
  return hz ? Math.floor(((elapsed + 1) * hz) / 1000) : elapsed
}

// In hide-and-seek the fox occupies at most 69% of a ground sprite.
// Across both phone orientations, the ground sprite fits 25.5% of
// the shorter side. Keep the 320px poses for larger or denser screens.
export function smallPeek(id, width, height, dpr) {
  const edge = Math.min(width, height)
  return id === 'fox-hide' && edge > 0 && edge <= 400 && dpr > 0 && edge * dpr * 0.255 * 0.69 <= 144
}
export function peekPose(url) {
  const match = /^\/parade\/fox\/(\d+)\.webp$/.exec(url)
  if (!match) return
  return match[1] === '4' ? '/parade/cards/fox.webp' : '/parade/peek/' + match[1] + '.webp'
}

// Only warm the poses in the current act. In a race or escort both actors
// share a clock, but the second one needs only part of its own repertoire.
const range = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => first + i)

const sleigh = {
  'santa-gift': range(6, 17),
  'santa-bells': [...range(6, 13), ...range(18, 21)],
  'santa-star': [...range(6, 13), ...range(18, 21)],
  'flamingo-santa': [...range(6, 9), ...range(18, 21)],
}

export function framesFor(actor, id, target) {
  switch (actor) {
    case 'cat':
      return id === 'cat-paw' && target === null ? looseBallFrames : catFrames[id]
    case 'santa':
      return sleigh[id]
    case 'rabbit':
      return range(4, id === 'rabbit-leaf' ? 19 : 15)
    case 'fox':
      if (id === 'fox-star') return range(4, 17)
      return id === 'fox-hide' ? [4, 8, 9, ...range(10, 17)] : [...range(4, 7), ...range(10, 17)]
    case 'elf':
      return range(0, id === 'elf-gifts' ? 7 : 9)
    case 'penguin':
      if (id === 'penguin-race') return [0, 1, 2, 3, 5]
      return range(0, id === 'penguin-bells' ? 4 : 9)
  }
}
