import { inTreeWorker, treeImage, treeModel } from './treeImages.js'
import { Color, RepeatWrapping, Texture, TextureLoader } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

// Complementary paper, satin and printing ink. One warm, one cold and
// one contrasting accent per tree. A solid lid keeps the bow legible.
const schemes = [
  [0xfa0024, 0xffb400, 0xffebaa],
  [0x0044ff, 0xffce44, 0xc3f4ff],
  [0x00ad79, 0xff1837, 0xc3fff4],
  [0xff4100, 0xffdc68, 0xffed75],
  [0x7900d8, 0xffad00, 0xffdaff],
  [0xffac00, 0xe5002d, 0xfffdb0],
]

async function wrapTexture(i) {
  const url = '/tree/wrap/' + i + '.webp'
  if (!inTreeWorker()) return new TextureLoader().loadAsync(url)
  const texture = new Texture(await treeImage('wrap', url).promise)
  texture.needsUpdate = true
  return texture
}

let library
export function loadPresents() {
  if (library) return library
  const parcel = treeModel(new GLTFLoader(), '/tree/presents.glb')
  const patterns = [0, 1, 2, 3].map((i) => wrapTexture(i).catch(() => null))
  return (library = Promise.all([parcel, ...patterns])
    .then(([{ scene }, ...ink]) => ({ scene, ink }))
    .catch((error) => {
      for (const pattern of patterns) pattern.then((texture) => texture?.image.close?.())
      library = null
      throw error
    }))
}

function paper(material, texture, ink, shape, pattern) {
  if (!texture) return
  const map = texture.clone()
  map.flipY = false
  if (shape === 'Round' || (shape === 'Wide' && pattern !== 3)) {
    map.wrapS = RepeatWrapping
    map.repeat.x = shape === 'Round' ? 4 : 1.65
    if (shape === 'Wide') map.offset.x = -0.325
  }
  material.map = map
  // Keep the low-coverage mip texels from turning the whole paper pastel.
  const print = { value: new Color(ink) }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.printColor = print
    shader.fragmentShader =
      'uniform vec3 printColor;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        'diffuseColor.rgb = mix(diffuseColor.rgb, printColor, smoothstep(.12, .94, texture2D(map, vMapUv).r) * .74);',
      )
  }
}

// Each canvas owns its GPU resources, even when the stage preview is open.
export function wrapPresent({ scene, ink }, { shape, palette, pattern }, day) {
  const gift = scene.getObjectByName(shape).clone()
  const [base, ribbon, print] = schemes[palette]
  for (const mesh of gift.children) {
    mesh.castShadow = mesh.receiveShadow = true
    mesh.geometry = mesh.geometry.clone()
    const mat = (mesh.material = mesh.material.clone())
    const kind = mat.name
    if (kind === 'Paper' || kind === 'Lid') {
      mat.color.setHex(base)
      mat.roughness = kind === 'Paper' ? 0.59 : 0.37
      if (kind === 'Paper') paper(mat, ink[pattern], print, shape, pattern)
      else mat.color.multiplyScalar(1.14)
    } else if (kind !== 'Gold') {
      mat.color.setHex(ribbon)
      mat.roughness = 0.295
      mat.metalness = 0.24
      mat.emissive.copy(mat.color).multiplyScalar(0.12)
      if (kind === 'Bow') mat.color.multiplyScalar(1.13)
    }
    mesh.userData.tint = mat.color.clone()
  }
  presentLight(gift, day)
  return gift
}

export function presentLight(gift, day) {
  for (const mesh of gift.children) {
    const color = mesh.material.color.copy(mesh.userData.tint)
    if (!day) color.multiplyScalar(0.88)
  }
}

// Keep the bottom edge in contact. The rocker measures distances in base
// widths, while the Blender model uses the slightly wider lid as its unit.
export function posePresent(gift, bow, { x, z, width, yaw }, dims, pose) {
  gift.position.set(x + 0.95 * width * pose.x, 0.95 * width * pose.y, z)
  gift.rotation.set(0, yaw, pose.angle, 'ZXY')
  // The loops lag a little behind the lid, pivoting at the actual knot.
  const pivot = dims.lid + 0.118
  bow.rotation.z = pose.bow
  bow.position.set(pivot * Math.sin(pose.bow), pivot * (1 - Math.cos(pose.bow)), 0)
}
