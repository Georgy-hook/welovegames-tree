// The stock distribution embeds textures for every tree species. This renderer
// uses one shared pine map, plus the generator's plain material for bark.
import { TextureLoader, SRGBColorSpace } from 'three'
import pine from '../../node_modules/@dgreenheck/ez-tree/src/lib/assets/leaves/pine_color.png'
let map
export function getLeafTexture() {
  if (!map) {
    map = new TextureLoader().load(pine)
    map.premultiplyAlpha = true
    map.colorSpace = SRGBColorSpace
  }
  return map
}
export function getBarkTexture() {
  return null
}
