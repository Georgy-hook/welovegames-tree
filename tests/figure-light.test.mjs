import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { figureIds, figureType, gnomeColors } from '../shared/figurines.mjs'
import { figureImage } from '../src/tree/figureAssets.js'
import { figureSizes } from '../src/tree/figureSnapshots.js'

async function frame(id, color, day) {
  const image = figureImage(id, color, day)
  const file = new URL('../public' + image, import.meta.url)
  const { data, info } = await sharp(fileURLToPath(file)).raw().toBuffer({ resolveWithObject: true })
  const { width, height, channels } = info
  const model = figureSizes[id] ?? figureSizes.regular
  // The field's still and the first frame of a turn share one untrimmed
  // camera. A crop here would lift or widen the model when it first turns.
  assert.equal(channels, 4)
  assert.equal(width, Math.round((height * model.width) / model.height))
  const alpha = Buffer.alloc(width * height)
  let total = 0,
    count = 0
  for (let i = 0; i < alpha.length; i++) {
    const p = i * 4
    alpha[i] = data[p + 3]
    if (alpha[i] < 250) continue
    total += data[p] + data[p + 1] + data[p + 2]
    count++
  }
  assert(count > width * height * 0.1, image)
  assert(
    alpha.subarray(-width * 3).some((a) => a > 200),
    'floating feet in ' + image,
  )
  return { alpha, light: total / count }
}

test('switching sun and moon changes the ceramic light, never the pose or footprint', async () => {
  for (const id of new Set(figureIds.map(figureType))) {
    for (const color of id === 'gnome' ? gnomeColors : [undefined]) {
      const day = await frame(id, color, true)
      const night = await frame(id, color, false)
      assert(day.alpha.equals(night.alpha), id + ' moves on the snow')
      assert(night.light < day.light && night.light > day.light * 0.6, id + ' has incorrect exposure')
      assert(!figureImage(id, color).includes('/day/'), 'the cabinet keeps its own light')
    }
  }
})
