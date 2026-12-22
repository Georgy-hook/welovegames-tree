import { catFrames, looseBallFrames } from './cat.js'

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
      return id === 'fox-hide' ? [4, 8, 9, ...range(10, 17)] : [...range(4, 7), ...range(10, 17)]
    case 'elf':
      return range(0, id === 'elf-gifts' ? 7 : 9)
    case 'penguin':
      if (id === 'penguin-race') return [0, 1, 2, 3, 5]
      return range(0, id === 'penguin-bells' ? 4 : 9)
  }
}
