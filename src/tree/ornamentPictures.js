import { shapes } from '../../shared/baubles.mjs'

// Only the two-dimensional backup. The GL renderer always samples the full
// original motif. Don't request an extra file if it already shares that image.
export const fallbackArt = new Map([
  ...shapes
    .filter((key) => key !== 'classic')
    .map((key) => ['/art/baubles/' + key + '.webp', [key, 80, 224]]),
  ...[1, 2, 3, 8].map((n) => [
    '/art/toy' + n + '.webp',
    ['toy' + n, 80, n === 2 || n === 8 ? 313 : 314],
  ]),
  ['/art/top-community.webp', ['top-community', 160, 388]],
])
export const compactArt = (key) => '/art/hooks/' + key + '.webp'

// Auto sizes follow the real slot including camera zoom. Older browsers
// default to the full illustration. Keep src as the offline retry.
export function backupImage(src) {
  const row = fallbackArt.get(src)
  if (!row) return
  const [name, small, full] = row
  return {
    loading: 'lazy',
    sizes: 'auto, 100vw',
    srcSet: compactArt(name) + ' ' + small + 'w, ' + src + ' ' + full + 'w',
    onError: retryMaster,
  }
}
export function retryMaster({ currentTarget: img }) {
  if (!img.hasAttribute('srcset') || img.currentSrc === img.src) return false
  img.removeAttribute('srcset')
  return true
}
