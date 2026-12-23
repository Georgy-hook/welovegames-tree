import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import sharp from 'sharp'
import { cloudSheet } from '../src/parade/cloudFlight.js'
import { dressGeorgy } from '../src/parade/georgyLighting.js'

const asset = (file) => new URL('../public/parade/' + file, import.meta.url)

test('Only the hoodie changes. Cotton stays black, with darker cuffs and lighter seams', async () => {
  const bytes = await readFile(asset('georgy.glb'))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  const original = new Map()
  scene.traverse(({ material }) => {
    if (material) original.set(material, material.toJSON())
  })
  dressGeorgy(scene)
  const levels = {}
  for (const [material, before] of original) {
    if (!material.name.startsWith('Hoodie')) {
      assert.deepEqual(material.toJSON(), before)
      continue
    }
    assert.equal(material.sheen, 0)
    const { r, g, b } = material.color
    assert.ok(Math.max(r, g, b) < 0.016)
    levels[material.name.split(' ').at(-1)] = g
  }
  assert.ok(levels.cuffs < levels.cotton && levels.cotton < levels.stitching)
})

test('The portrait and all WebGL-free poses keep the dark cloth and visible folds', async () => {
  // Sample the central patch of the chest, clear of the hand and glass.
  // A stale sheet with the old blue sheen has a median near 55 instead of 32.
  async function check(file, width, height, cells) {
    const { data, info } = await sharp(await readFile(asset(file)))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    for (let i = 0; i < cells; i++) {
      const x = width * (0.5 + (i % 4))
      const y = Math.floor(i / 4) * height + Math.round(0.3 * height)
      const light = []
      for (let row = y - 11; row < y + 11; row++) {
        for (let col = x - 5; col < x + 5; col++) {
          const at = (row * info.width + col) * 4
          assert.equal(data[at + 3], 255)
          light.push(0.2126 * data[at] + 0.7152 * data[at + 1] + 0.0722 * data[at + 2])
        }
      }
      light.sort((a, b) => a - b)
      const median = light[light.length / 2]
      assert.ok(median > 15 && median < 42, file + ' pose ' + i)
      assert.ok(light.at(-15) - light[15] > 1, 'No fold contrast in ' + file)
    }
  }
  await check('georgy.webp', 240, 240, 1)
  for (const clip of ['Nod', 'Toast', 'Look']) {
    const { width, height, cells, pages } = cloudSheet(clip)
    for (let i = 0; i < pages; i++)
      await check('fallback/' + clip + '-v2/' + i + '.webp', width, height, cells)
  }
})
