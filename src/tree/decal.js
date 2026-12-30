import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Matrix3,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector3,
} from 'three'
import { inTreeWorker, treeImage, paintBitmap } from './treeImages.js'
import { isPaintUrl, isSurfaceUrl } from '../../shared/paint.mjs'
import { surfaceGeometry } from './surfaceGeometry.js'
import { remoteArt } from './remoteArt.js'

// Same local frame for projected animated images and the static print on the GLB.
// Freehand ink may reach all four corners. Sizes keep the complete square
// inside the front glass on both Blender meshes, including the narrow tip.
const paintSizes = {
  classic: 0.495,
  round: 0.495,
  drop: 0.42,
  facet: 0.53,
  star: 0.4,
  heart: 0.45,
  violet: 0.45,
}
export function decalFrame(shape, painted = false, src) {
  if (painted && Object.hasOwn(paintSizes, shape))
    return { y: decalFrame(shape).y, size: paintSizes[shape] }
  switch (shape) {
    case 'classic': {
      // The inner gold rim is 0.354 units from the centre. Square emotes
      // must fit corner to corner. The eight original cut-outs have known
      // transparent corners and can occupy more of the same glass.
      const stock = /^\/(?:art\/(?:snow|moon|bell|toy[4-7])|tree\/star)\.webp$/.test(src)
      return { y: -0.59, size: stock ? 0.61 : 0.495 }
    }
    case 'round':
      return { y: -0.59, size: 0.495 }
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

// Our print projector is always axis aligned. Transform each GLB vertex
// once, then split triangles by index. Keep doubles until the final buffers
// so every boundary, interpolated normal and UV agrees with DecalGeometry.
function clipPrint(geometry, matrix, center, extent) {
  const { position, normal } = geometry.attributes
  const { index } = geometry
  const normalMatrix = new Matrix3().getNormalMatrix(matrix)
  const p = new Vector3()
  const n = new Vector3()
  const vertices = []
  const corners = []
  const half = [extent.x / 2, extent.y / 2, extent.z / 2]
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(matrix).sub(center)
    if (normal) n.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix)
    vertices.push(p.x, p.y, p.z, n.x, n.y, n.z)
  }

  function edge(a, b, da, db) {
    const start = vertices.length
    const t = da / (da - db)
    for (let j = 0; j < 6; j++) {
      const value = vertices[a + j]
      vertices.push(value + t * (vertices[b + j] - value))
    }
    return start
  }

  // Clip against +X, -X, +Y, -Y, +Z, -Z. Recurse only on splits, at
  // most six levels. The outside corner selects Three's winding and
  // diagonal, including its distinct split when B alone is outside.
  function clip(a, b, c, start) {
    for (let plane = start; plane < 6; plane++) {
      const axis = plane >> 1
      const sign = plane & 1 ? -1 : 1
      const da = sign * vertices[a + axis] - half[axis]
      const db = sign * vertices[b + axis] - half[axis]
      const dc = sign * vertices[c + axis] - half[axis]
      const mask = (da > 0 ? 1 : 0) | (db > 0 ? 2 : 0) | (dc > 0 ? 4 : 0)
      const next = plane + 1
      switch (mask) {
        case 0:
          continue
        case 1: {
          const ab = edge(a, b, da, db)
          clip(b, c, ab, next)
          clip(edge(a, c, da, dc), ab, c, next)
          return
        }
        case 2: {
          const ba = edge(b, a, db, da)
          clip(ba, c, a, next)
          clip(c, ba, edge(b, c, db, dc), next)
          return
        }
        case 4: {
          const ca = edge(c, a, dc, da)
          clip(a, b, ca, next)
          clip(edge(c, b, dc, db), ca, b, next)
          return
        }
        case 3:
          return clip(c, edge(c, a, dc, da), edge(c, b, dc, db), next)
        case 5:
          return clip(b, edge(b, c, db, dc), edge(b, a, db, da), next)
        case 6:
          return clip(a, edge(a, b, da, db), edge(a, c, da, dc), next)
        case 7:
          return
      }
    }
    corners.push(a, b, c)
  }
  const count = index?.count ?? position.count
  for (let i = 0; i < count; i += 3) {
    if (index) clip(index.getX(i) * 6, index.getX(i + 1) * 6, index.getX(i + 2) * 6, 0)
    else clip(i * 6, i * 6 + 6, i * 6 + 12, 0)
  }
  if (!corners.length) return
  const points = new BufferAttribute(new Float32Array(corners.length * 3), 3)
  const normals = normal && new BufferAttribute(new Float32Array(corners.length * 3), 3)
  const uv = new BufferAttribute(new Float32Array(corners.length * 2), 2)
  for (let i = 0; i < corners.length; i++) {
    const j = corners[i]
    points.setXYZ(i, vertices[j] + center.x, vertices[j + 1] + center.y, vertices[j + 2] + center.z)
    uv.setXY(i, 0.5 + vertices[j] / extent.x, 0.5 + vertices[j + 1] / extent.y)
    normals?.setXYZ(i, vertices[j + 3], vertices[j + 4], vertices[j + 5])
  }
  const patch = new BufferGeometry().setAttribute('position', points).setAttribute('uv', uv)
  if (normals) patch.setAttribute('normal', normals)
  else patch.computeVertexNormals()
  return patch
}

export function projectPrint(template, shape, aspect, painted = false, src) {
  const { y, size } = decalFrame(shape, painted, src)
  // Orthographic object-fit: contain. Only clip triangles on the +Z side,
  // otherwise a second, reversed face appears through the back during a spin.
  const extent = new Vector3(size * Math.min(1, aspect), size / Math.max(1, aspect), 0.5)
  const center = new Vector3(0, y, 0.25)
  const pieces = []
  template.updateWorldMatrix(true, true)
  const local = new Matrix4().copy(template.matrixWorld).invert()
  template.traverse((part) => {
    // GLTFLoader splits glass and gold primitives into individual meshes.
    if (!part.isMesh || !part.material?.name?.startsWith('Glass') || !part.geometry?.attributes.position)
      return
    const matrix = new Matrix4().multiplyMatrices(local, part.matrixWorld)
    const patch = clipPrint(part.geometry, matrix, center, extent)
    if (patch) pieces.push(patch)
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
      // The glass under a print is visible through its outer lacquer
      // at glancing angles. Preserve the ink face-on, even on a fully
      // painted 360-degree surface. No extra texture, pass or per-print
      // light buffers in the multi-draw and instanced print batches.
      `totalEmissiveRadiance *= sampledDiffuseColor.rgb;
       float edge = 1. - clamp(normal.z,0.,1.);
       diffuseColor.a *= 1. - (.018 + .5 * edge * (1.55 - .55 * edge));`,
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
    const printSize = decalFrame(shape, painted, urls[0]).size
    const key = JSON.stringify(urls)
    const entry = prints.get(key) ?? loadPrint(urls)
    prints.set(key, entry)
    entry.users++
    live.add(dispose)

    let patch
    function patchId() {
      const projection = surface ? 'surface' : entry.aspect + ':' + (painted ? 'paint' : printSize)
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
            : projectPrint(template, shape, aspect, painted, urls[0]),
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
