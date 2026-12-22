import { Color, RepeatWrapping, TextureLoader } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

// Complementary paper, satin and printing ink. One warm, one cold and
// one contrasting accent per tree. A solid lid keeps the bow legible.
const schemes = [
  [0xe31133, 0xffb225, 0xffdfaf],
  [0x104bd2, 0xffcd6c, 0xb9edff],
  [0x009074, 0xff5353, 0xbffff1],
  [0xe93f18, 0xffdf8a, 0xffdf8d],
  [0x7525a9, 0xffab3d, 0xffd9fb],
  [0xffb036, 0xd61542, 0xfff0a9],
]

let library
export function loadPresents() {
  const loader = new TextureLoader()
  return (library ??= Promise.all([
    new GLTFLoader().loadAsync('/tree/presents.glb'),
    ...[0, 1, 2, 3].map((i) => loader.loadAsync('/tree/wrap/' + i + '.webp').catch(() => null)),
  ])
    .then(([{ scene }, ...ink]) => ({ scene, ink }))
    .catch((error) => {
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
  const print = { value: new Color(ink) }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.printColor = print
    shader.fragmentShader =
      'uniform vec3 printColor;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        'diffuseColor.rgb = mix(diffuseColor.rgb, printColor, texture2D(map, vMapUv).r * .47);',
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
      if (kind === 'Paper') paper(mat, ink[pattern], print, shape, pattern)
      else mat.color.multiplyScalar(1.14)
    } else if (kind !== 'Gold') {
      mat.color.setHex(ribbon)
      mat.roughness = 0.255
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
    if (!day) color.multiplyScalar(0.78)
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
