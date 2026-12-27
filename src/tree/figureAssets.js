import { figureType, gnomeColors } from '../../shared/figurines.mjs'

// The two archives (and their prints) can be replaced independently.
export const figureRevision = 5
export const petiteRevision = 1
export const gnomePaint = Object.freeze({
  red: '#d62531',
  amber: '#f37b27',
  lemon: '#ffcb35',
  pine: '#208753',
  aqua: '#1cbcb7',
  blue: '#366cdb',
  violet: '#9552d9',
  rose: '#ef5791',
})

export const petite = (id) => id === 'frog' || figureType(id) === 'gnome'
export function figureImage(id, color) {
  const shape = figureType(id)
  const tint = shape === 'gnome' ? '-' + (gnomeColors.includes(color) ? color : 'red') : ''
  return '/tree/figurines/' + shape + tint + '.webp?v=' + (petite(id) ? petiteRevision : figureRevision)
}
