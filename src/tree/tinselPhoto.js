import {
  WebGLRenderer,
  DirectionalLight,
  HemisphereLight,
  OrthographicCamera,
  Scene,
  Matrix4,
  Vector3,
  InstancedMesh,
} from 'three'
import { webglOptions } from '../webglOptions.js'
import { tinselMaterial } from './tinselMaterials.js'

// Reuse the game's Blender sections. The two sides of the woven ribbon must
// meet at every join. Its cross sections stay upright, while foil twists and
// round beads follow the tangent without stretching into ovals.
function drape({ geometry, material, kind, length, width }) {
  const beads = kind === 'beads'
  const ribbon = kind === 'ribbon'
  const count = beads ? 7 : 6
  const mesh = new InstancedMesh(geometry, material, count)
  const matrix = new Matrix4()
  const step = (beads ? 1.86 : 1.4) / count
  const center = length / (2 * Math.tan(step / 2))
  const twist = new Matrix4()
  const scale = new Vector3(kind === 'foil' ? 1.1 : 1, width, width)
  for (let i = 0; i < count; i++) {
    const angle = (i - (count - 1) / 2) * step
    matrix.makeRotationZ(angle)
    if (kind === 'foil') matrix.multiply(twist.makeRotationX(i * 2.4))
    matrix.scale(scale)
    matrix.setPosition(center * Math.sin(angle), -center * Math.cos(angle), 0)
    if (ribbon) {
      // The seam shared by two repeats has the same vertical tangent.
      matrix.elements[4] = 0
      matrix.elements[5] = width
    }
    mesh.setMatrixAt(i, matrix)
  }
  material.emissiveIntensity = 0.44
  mesh.computeBoundingBox()
  return mesh
}

// A single, detached WebGL surface is shared by the whole catalogue. The
// DOM gets transparent stills, so scrolling never keeps ten contexts alive.
export function makeStudio() {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('webgl2', webglOptions)
  if (!context || context.isContextLost()) return
  const renderer = new WebGLRenderer({ canvas, context, ...webglOptions })
  const compact = navigator.connection?.saveData || navigator.deviceMemory <= 2
  renderer.setSize(compact ? 300 : 400, compact ? 120 : 160, false)
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 0.4, -0.4, 0.1, 45)
  const key = new DirectionalLight(0xfff0df, 2.6)
  const edge = new DirectionalLight(0xcbe4ff, 3.25)
  const fill = new DirectionalLight(0xfaf5ff, 1.05)
  key.position.set(-4, 5, 4)
  edge.position.set(3, 5, -2)
  fill.position.set(2, -1, 4)
  scene.add(key, edge, fill, new HemisphereLight(0xf0faff, 0xb9c8ee, 1.35))
  // Keep the first material until the end of the batch to retain its
  // compiled program across all ten palettes.
  let first
  return {
    async capture(style, subscribers) {
      const section = await tinselMaterial(style)
      let mesh
      try {
        if (!subscribers.size || context.isContextLost()) return
        first ??= section.material
        mesh = drape(section)
        scene.add(mesh)
        const bounds = mesh.boundingBox
        const size = bounds.getSize(new Vector3())
        bounds.getCenter(camera.position)
        camera.position.z = 20
        camera.zoom = 0.96 * Math.min(2 / size.x, 0.8 / size.y)
        camera.updateProjectionMatrix()
        renderer.render(scene, camera)
        const blob = await new Promise((resolve) => canvas.toBlob(resolve))
        if (!context.isContextLost()) return blob
      } finally {
        mesh?.removeFromParent()
        mesh?.dispose()
        section.geometry.dispose()
        if (section.material !== first) section.material.dispose()
      }
    },
    close() {
      first?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
