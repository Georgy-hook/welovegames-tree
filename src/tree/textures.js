// Reuse one decoded pine image without uploading any other species or bark maps.
import { inTreeWorker, treeImage } from './treeImages.js'
import { Texture, TextureLoader, SRGBColorSpace } from 'three'
import pine from './pine.webp'

let map, loading
function pineTexture() {
  // Match the local CSS and <img> fallback's non-CORS request.
  if (!inTreeWorker()) return new TextureLoader().setCrossOrigin(undefined).loadAsync(pine)
  return treeImage('pine', pine).promise.then((bitmap) => {
    const texture = new Texture(bitmap)
    texture.needsUpdate = true
    return texture
  })
}

export function loadPine() {
  return (loading ??= pineTexture()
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
