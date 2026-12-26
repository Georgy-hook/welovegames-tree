import {
  BufferGeometry,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector3,
} from 'three'
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js'
import { inTreeWorker, treeImage, paintBitmap } from './treeImages.js'
import { isPaintUrl, isSurfaceUrl } from '../../shared/paint.mjs'
import { surfaceGeometry } from './surfaceGeometry.js'
import { remoteArt } from './remoteArt.js'

// Same local frame for projected animated images and the static print on the GLB.
// Freehand ink may reach all four corners. Sizes keep the complete square
// inside the front glass on both Blender meshes, including the narrow tip.
const paintSizes = {
  classic: 0.55,
  round: 0.54,
  drop: 0.42,
  facet: 0.53,
  star: 0.4,
  heart: 0.45,
  violet: 0.45,
}
export function decalFrame(shape, painted = false) {
  if (painted && Object.hasOwn(paintSizes, shape))
    return { y: decalFrame(shape).y, size: paintSizes[shape] }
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

// DecalGeometry expands the whole index into position/normal pairs before
// clipping. Reject a triangle only if all three corners lie past the same
// box plane. Keep crossing faces in their original order for exact clipping.
function candidateFaces(geometry, matrix, center, extent) {
  const { position, normal } = geometry.attributes
  const { index } = geometry
  if (!index) return geometry
  const outside = new Uint8Array(position.count)
  const half = extent.clone().multiplyScalar(0.5).addScalar(1e-8)
  const vertex = new Vector3()
  for (let i = 0; i < position.count; i++) {
    vertex.fromBufferAttribute(position, i).applyMatrix4(matrix).sub(center)
    const { x, y, z } = vertex
    outside[i] =
      (x > half.x ? 1 : x < -half.x ? 2 : 0) |
      (y > half.y ? 4 : y < -half.y ? 8 : 0) |
      (z > half.z ? 16 : z < -half.z ? 32 : 0)
  }
  const faces = []
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2)
    if (!(outside[a] & outside[b] & outside[c])) faces.push(a, b, c)
  }
  const view = new BufferGeometry().setIndex(faces).setAttribute('position', position)
  if (normal) view.setAttribute('normal', normal)
  return view
}

export function projectPrint(template, shape, aspect, painted = false) {
  const { y, size } = decalFrame(shape, painted)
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
    const matrix = new Matrix4().multiplyMatrices(local, part.matrixWorld)
    const source = new Mesh(candidateFaces(part.geometry, matrix, center, extent), part.material)
    source.matrixWorld.copy(matrix)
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
  // Both layers use exactly the same UVs, sampler and sRGB conversion.
  // Reuse Three's colour sample instead of binding a second copy per print.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      'totalEmissiveRadiance *= sampledDiffuseColor.rgb;',
    )
  }
  return material
}

// Only longitude repeats. Both the drawing canvas and a decoded, already
// flipped ImageBitmap share the print shader and the tree's batching path.
export function surfaceMaterial(image) {
  const material = printMaterial(image)
  material.map.wrapS = RepeatWrapping
  return material
}

function loadPrint(urls) {
  const image = inTreeWorker() ? null : new Image()
  // Match the native <img> fallback's request for the game's own files.
  // Mixing CORS modes here fetches another copy on a cold mobile visit.
  // Other URLs, including Twitch and mixed retry chains, still require CORS.
  const anonymous = !urls.every((url) => /^\/(art|tree)\//.test(url) || isPaintUrl(url))
  if (image && anonymous) image.crossOrigin = 'anonymous'
  if (image && (anonymous || isPaintUrl(urls[0]))) {
    // Keep an entire catalogue of prints from queuing before the tree,
    // a manual guest or controls on a slow first visit.
    image.fetchPriority = 'low'
  }
  if (image) image.decoding = 'async'
  const entry = { users: 0, material: null, waiting: new Set() }
  let retired = false
  // One retry per shared print, including when online arrives just before
  // the failed response. A permanent 404 or CORS denial cannot loop.
  let index = 0,
    failed = false,
    reconnected = false,
    retried = false
  function next() {
    if (retired || entry.material) return
    if (index >= urls.length) {
      failed = true
      if (!reconnected || retried) return
      failed = false
      retried = true
      index = 0
    }
    try {
      entry.leave?.()
      const url = urls[index++]
      if (!image) {
        const request = treeImage('print', url, anonymous)
        entry.leave = request.cancel
        request.promise.then(loaded, next)
      } else if ((/^https?:/.test(url) || isPaintUrl(url)) && image.addEventListener)
        entry.leave = remoteArt.load(image, url, next)
      else image.src = url
    } catch {
      next()
    }
  }
  entry.reconnect = () => {
    if (reconnected || entry.material) return
    reconnected = true
    if (failed) next()
  }
  function loaded(source) {
    if (retired) return source.close?.()
    entry.aspect =
      source === image ? image.naturalWidth / image.naturalHeight : source.width / source.height
    // Once a transfer-sized bitmap exists, let the original full-resolution
    // decoder go. The inventory can still use the cached HTTP response.
    if (image && image !== source) image.removeAttribute('src')
    entry.material = isSurfaceUrl(urls[0]) ? surfaceMaterial(source) : printMaterial(source)
    for (const ready of entry.waiting) ready()
    entry.waiting.clear()
  }
  if (image) {
    image.onerror = next
    image.onload = () => {
      if (!image.onload) return
      if (!image.naturalWidth || !image.naturalHeight) return image.onerror()
      image.onload = image.onerror = null
      if (isPaintUrl(urls[index - 1]) && globalThis.createImageBitmap) {
        // A browser that cannot instantiate a bitmap can still sample the
        // native image directly on the main thread.
        paintBitmap(image, urls[index - 1]).then(loaded, () => loaded(image))
      } else loaded(image)
    }
  }
  entry.dispose = () => {
    retired = true
    entry.leave?.()
    if (image) image.onload = image.onerror = null
    if (entry.material) {
      entry.material.map.image.close?.()
      entry.material.map.dispose()
      entry.material.dispose()
    } else image?.removeAttribute('src')
  }
  next()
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

    const painted = isPaintUrl(urls[0])
    const surface = isSurfaceUrl(urls[0])
    const key = JSON.stringify(urls)
    const entry = prints.get(key) ?? loadPrint(urls)
    prints.set(key, entry)
    entry.users++
    live.add(dispose)

    let patch
    function patchId() {
      const projection = surface ? 'surface' : entry.aspect + (painted ? ':paint' : '')
      return template.uuid + ':' + shape + ':' + projection
    }
    function ready(notify = true) {
      if (!live.has(dispose)) return
      const { material } = entry
      if (material) {
        const aspect = entry.aspect
        const id = patchId()
        patch = patches.get(id) ?? {
          id,
          users: 0,
          pieces: surface
            ? surfaceGeometry(template, shape)
            : projectPrint(template, shape, aspect, painted),
        }
        patches.set(id, patch)
        patch.users++
        for (const piece of patch.pieces) {
          const face = new Mesh(piece, material)
          face.renderOrder = 2
          object.add(face)
        }
        object.visible = patch.pieces.length > 0
      }
      if (notify) invalidate(painted || /^https?:/.test(urls[0]))
    }
    // During drag the same design changes hands between its hook and
    // the preview. Retain the existing projection before the hook releases
    // it and let the current bind show it without an extra frame.
    if (entry.material && patches.has(patchId())) ready(false)
    else if (entry.material) queueMicrotask(ready)
    else entry.waiting.add(ready)
    function dispose() {
      if (!live.delete(dispose)) return
      entry.waiting.delete(ready)
      object.removeFromParent()
      object.clear()
      object.visible = false
      if (patch && --patch.users === 0) {
        patches.delete(patch.id)
        for (const piece of patch.pieces) piece.dispose()
      }
      if (--entry.users) return
      prints.delete(key)
      entry.dispose()
    }
    return { object, dispose }
  }

  return {
    create,
    reconnect() {
      for (const entry of prints.values()) entry.reconnect()
    },
    dispose() {
      closed = true
      for (const release of live) release()
    },
  }
}
