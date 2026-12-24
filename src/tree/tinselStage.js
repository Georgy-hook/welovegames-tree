import * as THREE from 'three'
import { loadModel } from '../packedModel.js'
import { foilScale, tinselPath } from './tinselPath.js'

let asset
function strandGeometry() {
  asset ??= loadModel('/tree/tinsel', undefined, false)
    .then(({ scene }) => {
      const mesh = scene.getObjectByProperty('isMesh', true)
      if (!mesh?.geometry.attributes.color) throw Error('Tinsel asset: missing foil')
      mesh.material.dispose()
      return mesh.geometry
    })
    .catch((error) => {
      asset = null
      throw error
    })
  return asset
}

// One instanced draw for the entire 3D cord. Each two-unit repeat comes
// from the folded Blender mesh. Touching sections overlap at the bends.
function wrap(mesh, points, width) {
  const x = new THREE.Vector3(1, 0, 0)
  const position = new THREE.Vector3()
  const direction = new THREE.Vector3()
  const axis = new THREE.Quaternion()
  const twist = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  const matrix = new THREE.Matrix4()
  let count = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    direction.set(b.x - a.x, b.y - a.y, b.z - a.z)
    const length = direction.length()
    if (length < 0.001) continue
    const parts = Math.ceil(length / 2.5)
    if (count + parts > mesh.instanceMatrix.count) break
    axis.setFromUnitVectors(x, direction.normalize())
    scale.set(length / (2 * parts) + 0.115, width, width)
    for (let j = 0; j < parts; j++) {
      position.set(a.x, a.y, a.z).addScaledVector(direction, ((j + 0.5) * length) / parts)
      twist.setFromAxisAngle(x, count * 2.4).premultiply(axis)
      mesh.setMatrixAt(count++, matrix.compose(position, twist, scale))
    }
  }
  mesh.count = count
  mesh.instanceMatrix.clearUpdateRanges()
  mesh.instanceMatrix.addUpdateRange(0, 16 * count)
  mesh.instanceMatrix.needsUpdate = true
}

export function createTinsel(scene, canvas, schedule) {
  let mesh, model, surface, preview, drawing, settings
  let disposed = false,
    loading = false,
    failed = false,
    dirty = false
  function request() {
    if (loading || failed || mesh) return
    loading = true
    strandGeometry()
      .then((geometry) => {
        if (disposed) return
        const foil = new THREE.MeshStandardMaterial({
          side: THREE.DoubleSide,
          vertexColors: true,
          metalness: 0.23,
          roughness: 0.31,
          emissive: 0x543d24,
        })
        mesh = new THREE.InstancedMesh(geometry.clone(), foil, 1024)
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
        mesh.frustumCulled = false
        mesh.visible = false
        scene.add(mesh)
        dirty = true
        schedule()
      })
      .catch(() => {
        failed = true
        if (!disposed) canvas.dataset.tinselError = ''
      })
      .finally(() => {
        loading = false
      })
  }
  function retry() {
    if (failed && model?.tinsel?.turns) {
      failed = false
      delete canvas.dataset.tinselError
      request()
    }
  }
  function shift(e) {
    if (e.detail && model?.treeKey !== 'my') return
    if (preview === e.detail) return
    preview = e.detail
    dirty = true
    schedule()
  }
  function clear() {
    drawing = false
    if (mesh) mesh.visible = false
    delete canvas.tinselPath
    delete canvas.dataset.tinsel
  }
  canvas.addEventListener('fir-thread', shift)
  window.addEventListener('online', retry)
  return {
    measure(map) {
      if (map.model !== model || !model?.tinsel?.turns) return
      surface = map
      dirty = true
      schedule()
    },
    update(next, day) {
      if (model !== next) {
        if (model?.treeKey !== next.treeKey) preview = null
        surface = null
        model = next
        dirty = true
      }
      const style = preview || model.tinsel
      if (!style?.turns || model.treeKey === 'world') {
        if (drawing) clear()
        return
      }
      if (!mesh) return request()
      mesh.material.emissiveIntensity = day ? 0.28 : 0.68
      if (!dirty && settings === style) return
      settings = style
      dirty = false
      const points = tinselPath(model, style, surface)
      wrap(mesh, points, foilScale(model, style.turns))
      drawing = mesh.visible = true
      canvas.tinselPath = points
      if (canvas.dataset.tinsel !== String(style.turns)) canvas.dataset.tinsel = String(style.turns)
    },
    hide(hidden) {
      if (mesh) mesh.visible = !hidden && !!drawing
    },
    dispose() {
      disposed = true
      window.removeEventListener('online', retry)
      canvas.removeEventListener('fir-thread', shift)
      clear()
      if (mesh) {
        mesh.removeFromParent()
        mesh.material.dispose()
        mesh.geometry.dispose()
        mesh.dispose()
      }
    },
  }
}
