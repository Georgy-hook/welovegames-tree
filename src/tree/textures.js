// Reuse one decoded pine image without uploading any other species or bark maps.
import { TextureLoader, SRGBColorSpace } from 'three'
import pine from '../../node_modules/@dgreenheck/ez-tree/src/lib/assets/leaves/pine_color.png'

let map, loading
export function loadPine() {
  return (loading ??= new TextureLoader()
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
