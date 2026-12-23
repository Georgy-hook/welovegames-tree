import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { sceneCover, scenes } from '../src/parade/catalog.js'
import { escortSheet, flamingoFrames } from '../src/parade/flamingoFrames.js'
import { framesFor } from '../src/parade/sceneFrames.js'
import { playSky } from '../src/parade/sky.js'

const escort = scenes.find((scene) => scene.id === 'flamingo-santa')
const url = '/parade/fallback/Escort-v1.webp'
const load = async (urls) => urls.map((src) => ({ src }))
const focus = (lookBack) => ({ x: -1.5, y: 0.78, weight: 1, lookBack })
const file = (src) => readFile(new URL('../public' + src, import.meta.url))

test('The two glances back at Santa preserve the wing cycle and reverse without skipping a pose', async () => {
  const ordinary = await flamingoFrames(load)
  const scout = await flamingoFrames(load, undefined, true)
  for (const layout of [
    { w: 390, h: 494, size: 88 },
    { w: 844, h: 192, skyRoom: 80, size: 60 },
    { w: 1366, h: 610, size: 144 },
  ]) {
    for (const fps of [15, 30, 60]) {
      let last = 0,
        turns = 0,
        lastX
      const samples = (fps * escort.duration) / 1000
      for (let i = 0; i < samples; i++) {
        playSky({
          ...escort,
          ...layout,
          time: i / fps,
          p: i / samples,
          sprite() {},
          cue() {},
          model(x, y, d, t, yaw, pitch, roll, alpha, bank, target) {
            const frame = scout.frame(t, roll, target)
            const step = frame.src === url ? (frame.cell % 4) + 1 : 0
            assert.ok(Math.abs(last - step) <= 1)
            if (lastX != null) assert.ok(Math.abs(lastX - frame.x) < 0.08)
            if (step === 4 && last < 4) turns++
            if (target.lookBack >= 0.99)
              assert.ok(frame.x * Math.cos(roll) - frame.y * Math.sin(roll) < 0.25)
            const ahead = ordinary.frame(t, roll, target)
            if (!step) assert.deepEqual(frame, ahead)
            else {
              const row = (ahead.src.endsWith('/1.webp') ? 4 : 0) + Math.floor(ahead.cell / 4)
              assert.equal(Math.floor(frame.cell / 4), row)
            }
            last = step
            lastX = frame.x
          },
        })
      }
      assert.equal(last, 0)
      assert.equal(turns, 2)
    }
  }
})

test('All 32 escort poses keep the measured bill tip on the bird and have transparent borders', async () => {
  const player = await flamingoFrames(load, undefined, true)
  const { width, height } = escortSheet
  const { data, info } = await sharp(await file(url))
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height], [4 * width, 8 * height])
  for (let wing = 0; wing < 8; wing++) {
    let previous = 0.46
    for (let step = 1; step <= 4; step++) {
      const pose = player.frame((2 * wing) / 19, 0, focus(step / 4))
      assert.equal(pose.src, url)
      assert.equal(pose.cell, 4 * wing + step - 1)
      assert.ok(previous - pose.x > 0.04)
      previous = pose.x
      const start = wing * height * info.width + (step - 1) * width
      const u = Math.floor(width / 2 + width * pose.x)
      const v = Math.floor(height / 2 + width * pose.y)
      assert.ok([0, 1, 2].some((d) => data[start + (v - d) * info.width + u] > 45))
      for (let row = 0; row < height; row++) {
        const pos = start + row * info.width
        assert.ok(!data[pos] && !data[pos + width - 1])
        if (row === 0 || row === height - 1) assert.ok(!data.subarray(pos, pos + width).some(Boolean))
      }
    }
  }
})

test('The WebGL-free escort fits the 16 MiB decoded frame budget and only the escort requests extra poses', async () => {
  const paths = []
  const track = async (urls) => {
    paths.push(...urls)
    return load(urls)
  }
  await flamingoFrames(track)
  assert.ok(!paths.includes(url))
  paths.length = 0
  await flamingoFrames(track, undefined, true)
  assert.equal(paths.filter((src) => src === url).length, 1)
  paths.push(...framesFor('santa', escort.id).map((i) => '/parade/santa/' + i + '.webp'))
  let size = 0
  for (const src of paths) {
    const { width, height } = await sharp(await file(src)).metadata()
    size += 4 * width * height
  }
  assert.ok(size <= 16 * 1024 ** 2)
})

test('An unavailable turn sheet keeps normal flight, but aborting the scene cancels the load', async () => {
  const ctl = new AbortController()
  const fail = async (urls) => {
    if (urls.includes(url)) throw Error('Missing turn sheet')
    return load(urls)
  }
  const player = await flamingoFrames(fail, ctl.signal, true)
  assert.deepEqual(player.frame(0, 0, focus(1)), (await flamingoFrames(load)).frame(0, 0, focus(1)))
  const pending = flamingoFrames(fail, ctl.signal, true)
  ctl.abort()
  await assert.rejects(pending, { name: 'AbortError' })
})

test('All three flamingo cards share an unclipped transparent portrait', async () => {
  const covers = scenes.filter((scene) => scene.actor === 'flamingo').map(sceneCover)
  assert.equal(new Set(covers).size, 1)
  const { data, info } = await sharp(await file(covers[0].split('?')[0]))
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height], [240, 240])
  assert.ok(data.some(Boolean))
  const margin = 4
  assert.ok(
    !data.some((alpha, i) => {
      const x = i % info.width
      const y = Math.floor(i / info.width)
      return alpha && (x < margin || x >= info.width - margin || y < margin || y >= info.height - margin)
    }),
  )
})
