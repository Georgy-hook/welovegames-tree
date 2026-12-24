import { Color, DoubleSide, Float32BufferAttribute, MeshStandardMaterial } from 'three'
import { DEFAULT_TINSEL, tinselByKey } from '../../shared/tinsels.mjs'
import { loadModel } from '../packedModel.js'

// Source meshes are CPU-only and shared between previews and the main tree.
// The stage owns every drawable copy, even when a selection changes mid-load.
const shapes = {
  foil: { path: '/tree/tinsel', width: 1, roughness: 0.31, metalness: 0.23 },
  beads: { path: '/tree/tinsel-beads', width: 0.9, roughness: 0.23, metalness: 0.1 },
  ribbon: { path: '/tree/tinsel-ribbon', width: 1, roughness: 0.44, metalness: 0.07 },
}
const library = new Map()
const original = tinselByKey.get(DEFAULT_TINSEL)
const luminance = ({ r, g, b }) => r * 0.2126 + g * 0.7152 + b * 0.0722
const metals = original.colors.map((hex) => luminance(new Color(hex)))

function source(path) {
  if (!library.has(path)) {
    const request = loadModel(path, undefined, false)
      .then(({ scene }) => {
        const mesh = scene.getObjectByProperty('isMesh', true)
        const geometry = mesh?.geometry
        mesh?.material.dispose()
        if (!geometry?.attributes.color || !geometry.attributes.normal) {
          geometry?.dispose()
          throw Error('Missing tinsel colours or normals in ' + path)
        }
        return geometry
      })
      .catch((error) => {
        library.delete(path)
        throw error
      })
    library.set(path, request)
  }
  return library.get(path)
}

// Blender uses cool silver for the main surface, warm gold for the edging.
// Keep the variations painted onto individual folds, including darker roots.
// Read the *source* channels before changing hues, even for red or blue trims.
function tint(geometry, palette) {
  const source = geometry.attributes.color
  const dyed = new Float32BufferAttribute(new Float32Array(source.count * 3), 3)
  const color = new Color()
  for (let i = 0; i < source.count; i++) {
    color.fromBufferAttribute(source, i)
    const metal = color.r > color.b ? 1 : 0
    const shade = luminance(color) / metals[metal]
    const dye = palette[metal]
    dyed.setXYZ(i, dye.r * shade, dye.g * shade, dye.b * shade)
  }
  geometry.setAttribute('color', dyed)
}

export async function tinselMaterial(key) {
  const style = tinselByKey.get(key) ?? original
  const { kind } = style
  const { path, width, roughness, metalness } = shapes[kind]
  const geometry = (await source(path)).clone()
  const palette = style.colors.map((hex) => new Color(hex))
  if (style !== original) tint(geometry, palette)
  const material = new MeshStandardMaterial({
    side: DoubleSide,
    vertexColors: true,
    roughness: style.key === 'velvet' ? 0.71 : roughness,
    metalness,
    emissive:
      style === original ? 0x543d24 : palette[0].clone().lerp(palette[1], 0.22).multiplyScalar(0.09),
  })
  return { geometry, material, length: 2, width, kind }
}
