import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { BoxGeometry, Euler, Group, Matrix4, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { shapes } from '../shared/baubles.mjs'
import { decalFrame, projectPrint } from '../src/tree/decal.js'

// Equal buffers also check split order, interpolation of normals and
// clipping at the edge of the glass, including tiny transparent borders.
function check(template, shape, aspect, painted = false) {
  const actual = projectPrint(template, shape, aspect, painted)
  const { y, size } = decalFrame(shape, painted)
  const center = new Vector3(0, y, 0.25)
  const extent = new Vector3(size * Math.min(aspect, 1), size / Math.max(aspect, 1), 0.5)
  const local = new Matrix4().copy(template.matrixWorld).invert()
  let count = 0
  template.traverse((part) => {
    if (!part.isMesh || !part.material.name.startsWith('Glass')) return
    const source = new Mesh(part.geometry, part.material)
    source.matrixWorld.multiplyMatrices(local, part.matrixWorld)
    const reference = new DecalGeometry(source, center, new Euler(), extent)
    if (reference.attributes.position.count) {
      if (!reference.attributes.normal) reference.computeVertexNormals()
      const piece = actual[count++]
      for (const key of ['position', 'normal', 'uv']) {
        const a = piece.attributes[key].array
        const b = reference.attributes[key].array
        assert.deepEqual(new Uint8Array(a.buffer), new Uint8Array(b.buffer), shape + ' ' + key)
      }
      piece.dispose()
    }
    reference.dispose()
  })
  assert.equal(actual.length, count)
}

test('shop prints and painted squares match the Three projector on every glass LOD', async () => {
  for (const lod of ['baubles-small', 'baubles', 'baubles-detail']) {
    const bytes = await readFile(new URL('../public/tree/' + lod + '.glb', import.meta.url))
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
    for (const shape of shapes) {
      const template = scene.getObjectByName('Orb_' + shape)
      for (const aspect of [257 / 276, 106 / 99, 267 / 266, 313 / 314, 314 / 313, 1]) {
        check(template, shape, aspect)
      }
      check(template, shape, 1, true)
    }
    scene.traverse((part) => {
      if (!part.isMesh) return
      part.geometry.dispose()
      part.material.dispose()
    })
  }
})

test('transforms, open edges, non-indexed triangles and missing normals keep exact UVs', () => {
  const template = new Group()
  template.rotation.set(0.35, -0.51, 0.27)
  const material = new MeshBasicMaterial({ name: 'Glass' })
  const box = new BoxGeometry(0.8, 0.65, 0.2)
  const glass = new Mesh(box, material)
  glass.scale.set(0.85, 0.9, 1.15)
  glass.rotation.set(0.31, -0.28, 0.64)
  glass.position.set(0.12, -0.57, 0.22)
  template.add(glass)
  const plain = box.toNonIndexed().deleteAttribute('normal')
  for (const geometry of [box, plain]) {
    glass.geometry = geometry
    for (const ratio of [0.125, 1, 5]) check(template, 'round', ratio)
  }
  glass.position.z = -4
  check(template, 'round', 1)
  box.dispose()
  plain.dispose()
  material.dispose()
})
