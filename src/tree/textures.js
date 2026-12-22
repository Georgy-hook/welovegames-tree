// Reuse one decoded pine image without uploading any other species or bark maps.
import { TextureLoader, SRGBColorSpace } from 'three'
import pine from './pine.webp'

let map, loading
export function loadPine() {
  return (loading ??= new TextureLoader()
    // The local texture must use the same request as the CSS and <img> fallback.
    .setCrossOrigin(undefined)
    .loadAsync(pine)
    .then((texture) => {
      texture.premultiplyAlpha = true
      texture.colorSpace = SRGBColorSpace
      map = texture
      return texture
    })
    .catch((error) => {
      loading = undefined
      throw error
    }))
}
export function getLeafTexture() {
  return map
}
export function getBarkTexture() {
  return null
}
