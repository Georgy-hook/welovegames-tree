import {
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  SRGBColorSpace,
  Texture,
  Vector3,
} from 'three'
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js'

// Same local frame for projected animated images and the static print on the GLB.
export function decalFrame(shape) {
  switch (shape) {
    case 'classic':
      return { y: -0.59, size: 0.64 }
    case 'drop':
      return { y: -0.555, size: 0.44 }
    case 'heart':
      return { y: -0.555, size: 0.45 }
    case 'star':
      return { y: -0.604, size: 0.4 }
    default:
      return { y: -0.59, size: 0.5 }
  }
}

function project(template, shape, aspect) {
  const { y, size } = decalFrame(shape)
  // Orthographic object-fit: contain. Only clip triangles on the +Z side,
  // otherwise a second, reversed face appears through the back during a spin.
  const extent = new Vector3(size * Math.min(1, aspect), size / Math.max(1, aspect), 0.5)
  const center = new Vector3(0, y, 0.25)
  const rotation = new Euler()
  const pieces = []
  template.updateWorldMatrix(true, true)
  const local = new Matrix4().copy(template.matrixWorld).invert()
  template.traverse((part) => {
    // GLTFLoader splits glass and gold primitives into individual meshes.
    if (!part.isMesh || !part.material?.name?.startsWith('Glass') || !part.geometry?.attributes.position)
      return
    const source = new Mesh(part.geometry, part.material)
    source.matrixWorld.multiplyMatrices(local, part.matrixWorld)
    const patch = new DecalGeometry(source, center, rotation, extent)
    if (!patch.attributes.position.count) return
    if (!patch.attributes.normal) patch.computeVertexNormals()
    pieces.push(patch)
  })
  return pieces
}

export function printMaterial(image) {
  const map = new Texture(image)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  map.needsUpdate = true
  // Return some of the original colour in shadow without losing the curvature
  // in the key light. Leave the actual depth buffer to the opaque glass.
  const material = new MeshLambertMaterial({
    map,
    emissiveMap: map,
    emissive: 0xffffff,
    emissiveIntensity: 0.34,
    toneMapped: false,
    transparent: true,
    alphaTest: 0.025,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  })
  material.color.setScalar(0.6)
  return material
}

function loadPrint(urls) {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.decoding = 'async'
  const entry = { image, users: 0, material: null }
  entry.ready = new Promise((resolve) => {
    function finish(ok) {
      if (!image.onload) return
      image.onload = image.onerror = null
      if (ok) entry.material = printMaterial(image)
      resolve(entry.material)
    }
    function next() {
      if (!image.onerror) return
      const url = urls.shift()
      if (!url) return finish(false)
      try {
        image.src = url
      } catch {
        next()
      }
    }
    image.onerror = next
    image.onload = () => {
      if (image.naturalWidth && image.naturalHeight) finish(true)
      else next()
    }
    next()
  })
  return entry
}

export function createDecals(invalidate) {
  const prints = new Map()
  const patches = new Map()
  const live = new Set()
  let closed = false

  function create(template, shape, imageURL, stillURL) {
    const object = new Group()
    object.visible = false
    const urls = [
      ...new Set(
        [imageURL, stillURL]
          .filter((url) => typeof url === 'string' && url)
          .map((url) => url.replace('/animated/', '/static/')),
      ),
    ]
    if (closed || !template || !urls.length) return { object, dispose: () => object.removeFromParent() }

    const key = JSON.stringify(urls)
    const entry = prints.get(key) ?? loadPrint(urls)
    prints.set(key, entry)
    entry.users++
    live.add(dispose)

    let patch
    entry.ready.then((material) => {
      if (!live.has(dispose)) return
      if (material) {
        const aspect = entry.image.naturalWidth / entry.image.naturalHeight
        const id = template.uuid + ':' + shape + ':' + aspect
        patch = patches.get(id) ?? { id, users: 0, pieces: project(template, shape, aspect) }
        patches.set(id, patch)
        patch.users++
        for (const piece of patch.pieces) {
          const face = new Mesh(piece, material)
          face.renderOrder = 2
          object.add(face)
        }
        object.visible = patch.pieces.length > 0
      }
      invalidate()
    })
    function dispose() {
      if (!live.delete(dispose)) return
      object.removeFromParent()
      object.clear()
      object.visible = false
      if (patch && --patch.users === 0) {
        patches.delete(patch.id)
        for (const piece of patch.pieces) piece.dispose()
      }
      if (--entry.users) return
      prints.delete(key)
      entry.image.onload = entry.image.onerror = null
      if (entry.material) {
        entry.material.map.dispose()
        entry.material.dispose()
      } else entry.image.removeAttribute('src')
    }
    return { object, dispose }
  }

  return {
    create,
    dispose() {
      closed = true
      for (const release of live) release()
    },
  }
}
