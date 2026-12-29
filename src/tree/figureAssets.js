import { figureType, gnomeColors } from '../../shared/figurines.mjs'

// The two archives (and their prints) can be replaced independently.
export const figureRevision = 6
export const petiteRevision = 2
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
export function figureImage(id, color, day) {
  const shape = figureType(id)
  const tint = shape === 'gnome' ? '-' + (gnomeColors.includes(color) ? color : 'red') : ''
  const scene = day == null ? '' : day ? 'day/' : 'night/'
  return (
    '/tree/figurines/' +
    scene +
    shape +
    tint +
    '.webp?v=' +
    (petite(id) ? petiteRevision : figureRevision)
  )
}
