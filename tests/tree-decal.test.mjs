import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js'
import { Euler, Group, Raycaster, ShaderChunk, ShaderLib, SRGBColorSpace, Vector3 } from 'three'
import { shapes } from '../shared/baubles.mjs'
import { createDecals, decalFrame, printMaterial } from '../src/tree/decal.js'

const bytes = await readFile(new URL('../public/tree/baubles.glb', import.meta.url))
const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
const template = (shape) => scene.getObjectByName('Orb_' + shape)

function images(t) {
  const requests = []
  const original = globalThis.Image
  globalThis.Image = class {
    naturalWidth = 112
    naturalHeight = 112
    set src(url) {
      requests.push({ url, image: this })
    }
    removeAttribute(key) {
      assert.equal(key, 'src')
      this.cancelled = true
    }
  }
  t.after(() => {
    if (original) globalThis.Image = original
    else delete globalThis.Image
  })
  return requests
}

test('Each ornament projects a single readable front print onto the curved Blender glass', async (t) => {
  const requests = images(t)
  const decals = createDecals(() => {})
  t.after(() => decals.dispose())
  const faces = shapes.map((shape) => decals.create(template(shape), shape, '/art/toy1.webp').object)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].image.crossOrigin, undefined)
  requests[0].image.onload()
  await Promise.resolve()
  for (const [i, shape] of shapes.entries()) {
    const object = faces[i]
    assert.ok(object.visible, shape)
    const { size, y } = decalFrame(shape)
    let coverage = 0,
      near = 0,
      far = Infinity
    for (const face of object.children) {
      const { position, uv } = face.geometry.attributes
      assert.equal(face.material.map.colorSpace, SRGBColorSpace)
      assert.equal(face.material.depthWrite, false)
      for (let j = 0; j < position.count; j++) {
        const z = position.getZ(j)
        near = Math.max(near, z)
        far = Math.min(far, z)
        assert.ok(Math.abs((uv.getX(j) - 0.5) * size - position.getX(j)) < 1e-5, shape)
        assert.ok(Math.abs((uv.getY(j) - 0.5) * size + y - position.getY(j)) < 1e-5, shape)
      }
      // Sum the signed UV triangle areas. The extreme corners can fall outside
      // the silhouette, but a second projection or a missing centre must fail.
      for (let j = 0; j < uv.count; j += 3) {
        const x = uv.getX(j),
          v = uv.getY(j)
        coverage +=
          ((uv.getX(j + 1) - x) * (uv.getY(j + 2) - v) - (uv.getY(j + 1) - v) * (uv.getX(j + 2) - x)) / 2
      }
    }
    assert.ok(far >= -1e-6 && near - far > 0.02, shape)
    assert.ok(coverage > 0.97 && coverage < 1.001, shape + ' ' + coverage)
    const ray = new Raycaster(new Vector3(0.08, y - 0.06, 1), new Vector3(0, 0, -1))
    const glass = ray
      .intersectObject(template(shape))
      .find((hit) => hit.object.material.name.startsWith('Glass'))
    const [ink] = ray.intersectObject(object)
    assert.ok(glass && ink && glass.point.distanceTo(ink.point) < 1e-5, shape)
  }
})

test('Square emotes stay inside the gold rim, even when a wider stock print warmed the geometry cache', async (t) => {
  const requests = images(t)
  const decals = createDecals(() => {})
  t.after(() => decals.dispose())
  for (const shape of ['classic', 'round']) {
    const glass = template(shape)
    const load = (url) => {
      const current = requests.length
      const toy = decals.create(glass, shape, url)
      requests[current]?.image.onload()
      return toy.object
    }
    const stock = load('/art/snow.webp')
    const emote = load('https://static-cdn.jtvnw.net/emote/static/light/3.0')
    const other = load('https://static-cdn.jtvnw.net/emote-2/static/light/3.0')
    await Promise.resolve()
    const patch = emote.children[0].geometry
    const { position } = patch.attributes
    assert.equal(other.children[0].geometry, patch)
    if (shape === 'classic') assert.notEqual(stock.children[0].geometry, patch)
    let outer = 0
    for (let i = 0; i < position.count; i++) {
      outer = Math.max(outer, Math.hypot(position.getX(i), position.getY(i) + 0.59))
    }
    assert.ok(outer < 0.35377 && outer > 0.34, shape + ' ' + outer)
  }
})

test('Decals preserve image aspect, retry once, share resources and retire safely', async (t) => {
  const requests = images(t)
  let paints = 0
  const decals = createDecals(() => paints++)
  const orb = template('round').clone()
  orb.rotation.y = Math.PI / 3
  orb.position.set(6, 9, 2)
  const add = () => decals.create(orb, 'round', '/bad', '/still')
  const a = add(),
    b = add(),
    c = add()
  const parent = new Group().add(a.object)
  c.dispose()
  assert.equal(requests.length, 1)
  const image = requests[0].image
  assert.equal(image.crossOrigin, 'anonymous')
  image.onerror()
  assert.equal(requests[1].url, '/still')
  image.naturalWidth = 224
  image.onload()
  await Promise.resolve()
  assert.equal(paints, 2)
  assert.equal(c.object.children.length, 0)
  const { geometry, material } = a.object.children[0]
  assert.equal(geometry, b.object.children[0].geometry)
  assert.equal(material, b.object.children[0].material)
  geometry.computeBoundingBox()
  const { max, min } = geometry.boundingBox
  assert.ok(Math.abs((max.x - min.x) / (max.y - min.y) - 2) < 1e-5)
  let released = 0
  for (const item of [geometry, material, material.map])
    item.addEventListener('dispose', () => released++)
  a.dispose()
  assert.equal(parent.children.length, 0)
  assert.equal(released, 0)
  const pending = decals.create(orb, 'round', '/animated/a', '/static/a')
  const late = requests.at(-1)
  assert.equal(late.url, '/static/a')
  const deliver = late.image.onload
  decals.dispose()
  decals.dispose()
  b.dispose()
  assert.equal(released, 3)
  assert.ok(late.image.cancelled)
  deliver()
  await Promise.resolve()
  assert.equal(pending.object.visible, false)
  assert.equal(paints, 2)
})

test('A mixed retry chain keeps anonymous CORS even when its first image is local', async (t) => {
  const requests = images(t)
  const decals = createDecals(() => {})
  t.after(() => decals.dispose())
  decals.create(template('classic'), 'classic', '/art/toy5.webp', 'https://example.test/emote')
  assert.equal(requests[0].image.crossOrigin, 'anonymous')
  requests[0].image.onerror()
  assert.equal(requests[1].image.crossOrigin, 'anonymous')
  requests[1].image.onload()
  await Promise.resolve()
})

test('The installed Lambert shader exposes its diffuse sample for the matching emissive print', () => {
  const material = printMaterial(null)
  const shader = { fragmentShader: ShaderLib.lambert.fragmentShader }
  material.onBeforeCompile(shader)
  assert.equal(material.emissiveMap, null)
  assert.match(ShaderChunk.map_fragment, /vec4\s+sampledDiffuseColor\s*=/)
  assert.match(shader.fragmentShader, /totalEmissiveRadiance \*= sampledDiffuseColor\.rgb/)
  assert.ok(shader.fragmentShader.includes('#include <map_fragment>'))
  material.map.dispose()
  material.dispose()
})

test('Rejecting distant faces preserves every projected vertex, normal and UV at both zoom levels', async (t) => {
  const requests = images(t)
  const decals = createDecals(() => {})
  t.after(() => decals.dispose())
  const file = await readFile(new URL('../public/tree/baubles-small.glb', import.meta.url))
  const small = await new GLTFLoader().parseAsync(new Uint8Array(file).buffer, '')
  for (const [level, library] of [scene, small.scene].entries()) {
    library.updateMatrixWorld()
    for (const width of [47, 112, 203]) {
      const aspect = width / 112
      const projections = shapes.map((shape) => {
        const orb = library.getObjectByName('Orb_' + shape)
        const { object } = decals.create(orb, shape, '/art/' + level + '-' + width)
        return { orb, shape, object }
      })
      const { image } = requests.at(-1)
      image.naturalWidth = width
      image.onload()
      await Promise.resolve()
      for (const { orb, shape, object } of projections) {
        const { y, size } = decalFrame(shape)
        const center = new Vector3(0, y, 0.25)
        const extent = new Vector3(size * Math.min(1, aspect), size / Math.max(1, aspect), 0.5)
        let piece = 0
        orb.traverse((part) => {
          if (!part.material?.name.startsWith('Glass')) return
          // Grouped transparent patches rely on the glass to hide rear faces.
          assert.equal(part.material.transparent, false)
          assert.equal(part.material.depthWrite, true)
          const full = new DecalGeometry(part, center, new Euler(), extent)
          const actual = object.children[piece++].geometry.attributes
          for (const key of ['position', 'normal', 'uv'])
            assert.deepEqual(actual[key].array, full.attributes[key].array, shape + ' ' + key)
          full.dispose()
        })
        assert.ok(piece && piece === object.children.length)
      }
    }
  }
})

test('A missing static image leaves the original ornament visible and retries on remount', async (t) => {
  const requests = images(t)
  const decals = createDecals(() => {})
  const add = () => decals.create(template('classic'), 'classic', '/missing', '/missing')
  const face = add()
  requests[0].image.onerror()
  await Promise.resolve()
  assert.equal(face.object.visible, false)
  assert.equal(requests.length, 1)
  face.dispose()
  add()
  assert.equal(requests.length, 2)
  decals.dispose()
})
