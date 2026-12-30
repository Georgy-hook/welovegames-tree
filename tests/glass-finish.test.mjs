import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setImmediate } from 'node:timers/promises'
import { Color, OrthographicCamera, Scene, ShaderLib, Vector2, Vector4 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { finishColors, finishes, shapes } from '../shared/baubles.mjs'
import { createFittings, localCopy, release } from '../src/tree/fittings.js'
import { glassTint, prepareGlassFinish } from '../src/tree/glassFinish.js'
import { recordGlass } from '../src/tree/glassLayer.js'

async function library(name) {
  const data = await readFile(new URL('../public/tree/' + name + '.glb', import.meta.url))
  return new GLTFLoader().parseAsync(new Uint8Array(data).buffer, '')
}

test('a preview can change finishes and return to the original glass without tinting its template', async () => {
  const { scene } = await library('baubles-detail')
  for (const shape of shapes) {
    const template = scene.getObjectByName('Orb_' + shape)
    const source = template.children.find((part) => part.material.name.startsWith('Glass'))
    const shell = localCopy(source)
    const apply = prepareGlassFinish(shell, shape === 'classic')
    const shader = { vertexShader: ShaderLib.standard.vertexShader, uniforms: {} }
    shell.material.onBeforeCompile(shader)
    assert.equal(shader.uniforms.classicGlass.value, shape === 'classic')
    const { color } = shell.geometry.attributes
    const sums = Array.from(
      { length: color.count },
      (_, i) => color.getX(i) + color.getY(i) + color.getZ(i),
    )
    for (const [name, hex] of Object.entries(finishColors)) {
      const tint = glassTint(shape, 'toy1', name)
      assert.equal(tint, glassTint('round', 'toy2', name))
      apply(tint)
      assert.equal(shell.material.color.getHex(), 0xffffff)
      assert.equal(shader.uniforms.previewTint.value.getHex(), new Color(hex).getHex())
      const gain = shader.uniforms.glazeGain.value
      assert.ok(Math.abs(Math.max(...sums) * gain - 1) < 1e-6, shape)
      assert.ok(Math.min(...sums) * gain < 0.8, shape + ' lost its bevel shading')
    }
    for (const name of ['original', undefined, 'unknown', '__proto__']) {
      for (const [key, hex] of [
        ['toy1', 0xff2354],
        ['toy2', 0x349dff],
        ['toy3', 0xffffff],
      ]) {
        apply(glassTint(shape, key, name))
        assert.equal(shader.uniforms.glazeGain.value, 0)
        assert.equal(shell.material.color.getHex(), shape === 'classic' ? hex : 0xffffff)
      }
    }
    assert.equal(source.material.color.getHex(), 0xffffff)
    assert.deepEqual(color.array, source.geometry.attributes.color.array)
    release(shell)
  }
})

test('150 glass slots keep their finishes across zoom, recolouring and reordering', async (t) => {
  const small = await library('baubles-small')
  const full = await library('baubles')
  const load = t.mock.method(GLTFLoader.prototype, 'loadAsync', async (url) =>
    url.includes('baubles-small') ? small : full,
  )
  const uniforms = {
    socket: { value: new Vector4() },
    wave: { value: new Vector4() },
    touchPoint: { value: new Vector2() },
  }
  const renderer = {
    getRenderTarget() {},
    setRenderTarget() {},
    compile() {},
    render: t.mock.fn(),
    autoClear: true,
    autoClearDepth: true,
  }
  const layer = recordGlass(
    () => {},
    () => 600,
  )
  const project = t.mock.method(layer, 'project')
  const view = createFittings(
    renderer,
    new Scene(),
    { leavesMesh: { material: { uniforms, defines: {} } } },
    null,
    () => {},
    new OrthographicCamera(),
    true,
    { glass: layer, animate: () => false, loaded() {}, height: 600 },
  )
  t.after(view.dispose)
  const surface = { width: 80, height: 100, pixels: new Uint8Array(80 * 100 * 4).fill(168) }
  const items = Array.from({ length: 150 }, (_, id) => ({
    id,
    shape: shapes[id % shapes.length],
    finish: finishes[Math.floor(id / shapes.length) % finishes.length],
    point: { x: 0.15 + (id % 15) * 0.05, y: 0.2 + Math.floor(id / 15) * 0.05 },
  }))
  async function draw() {
    view.decorate({ treeKey: 'world', items, surface, diameter: 2.4 })
    await setImmediate()
    view.update(0, uniforms, false)
    const parts = view.group.children[0].children
    assert.equal(parts.length, shapes.length * 2)
    const shells = parts.filter((mesh) => mesh.instanceColor)
    assert.equal(shells.length, shapes.length)
    for (const shell of shells) {
      const shape = shell.material.name.slice('Glass_'.length)
      const slots = items.filter((item) => item.shape === shape)
      assert.equal(shell.count, slots.length)
      const { glazeGain } = shell.geometry.attributes
      const trim = parts.find(
        (part) => !part.instanceColor && part.instanceMatrix === shell.instanceMatrix,
      )
      assert.equal(trim.geometry.attributes.glazeGain, glazeGain)
      assert.equal(trim.material.color.getHex(), 0xffffff)
      slots.forEach(({ finish }, i) => {
        const color = new Color()
        shell.getColorAt(i, color)
        assert.equal(color.getHex(), new Color(finishColors[finish] ?? 0xffffff).getHex())
        assert.equal(glazeGain.getX(i) > 0, finish !== 'original')
      })
    }
    return shells.find((mesh) => mesh.material.name === 'Glass_heart')
  }
  const heart = await draw()
  const matrix = heart.instanceMatrix.version
  const version = heart.instanceColor.version
  project.mock.resetCalls()
  const index = shapes.indexOf('heart')
  items[index] = { ...items[index], finish: 'sapphire' }
  assert.equal(await draw(), heart)
  assert.deepEqual(heart.instanceColor.updateRanges, [{ start: 0, count: 3 }])
  assert.deepEqual(heart.geometry.attributes.glazeGain.updateRanges, [{ start: 0, count: 1 }])
  await draw()
  assert.equal(heart.instanceColor.version, version + 1)
  const gain = heart.geometry.attributes.glazeGain.version
  items[index] = { ...items[index], finish: 'emerald' }
  await draw()
  assert.equal(heart.instanceColor.version, version + 2)
  assert.equal(heart.geometry.attributes.glazeGain.version, gain)
  items[index] = { ...items[index], finish: 'original' }
  await draw()
  assert.equal(heart.geometry.attributes.glazeGain.version, gain + 1)
  assert.equal(heart.instanceMatrix.version, matrix)
  assert.equal(renderer.render.mock.callCount(), 1)
  assert.equal(project.mock.callCount(), 0)
  items.reverse()
  await draw()
  view.detail(1200)
  assert.notEqual(await draw(), heart)
  view.detail(600)
  await draw()
  assert.equal(load.mock.callCount(), 2)
})
