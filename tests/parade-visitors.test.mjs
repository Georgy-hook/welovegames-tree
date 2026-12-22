import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import sharp from 'sharp'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Box3 } from 'three'
import { scenes } from '../src/parade/catalog.js'
import { cloudFlight, cloudSheets, georgyPoseAt } from '../src/parade/cloudFlight.js'
import { playForest } from '../src/parade/forest.js'
import { playVisitors } from '../src/parade/visitors.js'

const asset = (path) => new URL('../public/' + path, import.meta.url)
const riders = scenes.filter((s) => s.actor === 'georgy')

test('The cloud has a sole plane and every flight has eight poses per sheet', async () => {
  const bytes = await readFile(asset('parade/cloud.glb'))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  const { min, max } = new Box3().setFromObject(scene, true)
  assert.ok(Math.abs(max.x - 0.5) < 0.01 && Math.abs(min.x + 0.5) < 0.01)
  assert.ok(min.y < -0.19 && max.y > 0.02 && max.y < 0.1)
  for (const { clip } of riders) {
    const dir = asset('parade/fallback/' + clip + '/')
    const count = cloudSheets[clip]
    assert.equal((await readdir(dir)).filter((f) => f.endsWith('.webp')).length, count)
    for (let i = 0; i < count; i++) {
      const file = await readFile(new URL(i + '.webp', dir))
      const { width, height, hasAlpha } = await sharp(file).metadata()
      assert.deepEqual([width, height, hasAlpha], [840, 420, true])
    }
  }
})

test('All cloud rides clear the horn and the top bar, including the second nod', () => {
  // Phone, portrait tablet with side controls, pinned chat, desktop.
  for (const [w, h, treeWidth, skyRoom, size, rail = 0] of [
    [320, 270, 182, 90, 65],
    [360, 416, 321, 416, 74],
    [390, 501, 324, 207, 69],
    [768, 807, 574, 422, 142, 94],
    [1100, 529, 358, 234, 135, 132],
    [1366, 529, 408, 290, 135, 139],
  ]) {
    for (const rider of riders) {
      const stage = { ...rider, w, h, treeWidth, skyRoom, size, rail, stop: w * 0.3, floor: h * 0.84 }
      const hearts = new Set()
      let last
      for (let i = 0; i <= 300; i++) {
        stage.p = i / 300
        stage.time = (stage.p * stage.duration) / 1000
        const { x, y, width } = cloudFlight(stage)
        if (i === 0 || i === 300) assert.ok(x + width * 0.36 < 0)
        if (stage.p >= 0.24 && stage.p <= 0.75) {
          assert.ok(x - width * 0.36 > rail)
          assert.ok(x + width * 0.36 < w / 2 - treeWidth * 0.23)
          assert.ok(y - width * 0.47 > 0)
        }
        assert.ok(y + width * 0.48 < skyRoom)
        playVisitors({
          ...stage,
          model(cx, cy, d, t, yaw, pitch, roll, opacity, bank) {
            assert.deepEqual([cx, cy, d], [x, y, width])
            assert.deepEqual(
              { clipTime: t, yaw, pitch, roll, bank },
              georgyPoseAt(stage.clip, stage.time),
            )
            if (last) assert.ok(Math.abs(bank - last.bank) < 0.012 && Math.abs(roll - last.roll) < 0.012)
            last = { bank, roll }
          },
          prop(key, art, px, py, width) {
            if (art === 'heart-toy') hearts.add(key)
            assert.ok(py - width / 2 >= 0, rider.id + ' ' + key + ' overlaps top bar')
          },
          ground(key, x, floor, d, lift) {
            assert.ok(lift > 0)
          },
          cue() {},
        })
      }
      assert.equal(hearts.size, rider.clip === 'Nod' ? 2 : 0)
    }
  }
})

test('The fox turns behind opaque snow, then shows its face and lantern on both sides', async () => {
  const scene = scenes.find((s) => s.id === 'fox-hide')
  const alpha = async (path) =>
    sharp(await readFile(asset(path)))
      .extractChannel('alpha')
      .raw()
      .toBuffer()
  const snow = await alpha('art/snow-friend.webp')
  const coat = await alpha('parade/fox/4.webp')
  for (const [w, stop, size] of [
    [320, 46, 46],
    [1366, 424, 121],
    [3440, 910, 142],
  ]) {
    for (const p of [0.24, 0.38, 0.499, 0.5, 0.61, 0.74]) {
      let fox, man
      const peeking = p === 0.38 || p === 0.61
      playForest({
        ...scene,
        w,
        stop,
        size,
        p,
        floor: 440,
        time: (p * scene.duration) / 1000,
        sprite(key, actor, frame, x, y, width, angle, alpha, face) {
          assert.equal(frame, peeking ? 8 : 4)
          fox = { x, y, width, a: (angle * Math.PI) / 180, face }
        },
        prop(key, art, x, y, width, angle) {
          man = { x, y, width, a: (angle * Math.PI) / 180 }
        },
        cue() {},
      })
      // Inverse CSS transform into the original alpha channel. This checks
      // both the silhouette of the art and the actual foot pivots in play.
      function covered(u, v) {
        const dx = ((u - 160) * fox.face * fox.width) / 320
        const dy = ((v - 160) * fox.width) / 320
        const x = fox.x - man.x + dx * Math.cos(fox.a) - dy * Math.sin(fox.a)
        const y = fox.y - man.y + dx * Math.sin(fox.a) + dy * Math.cos(fox.a)
        const sx = Math.floor(160 + (320 * (x * Math.cos(man.a) + y * Math.sin(man.a))) / man.width)
        const sy = Math.floor(160 + (320 * (y * Math.cos(man.a) - x * Math.sin(man.a))) / man.width)
        return sx >= 0 && sx < 320 && sy >= 0 && sy < 320 && snow[sy * 320 + sx] > 200
      }
      if (peeking) {
        assert.equal(fox.face, p === 0.38 ? 1 : -1)
        assert.ok(!covered(177, 112) && !covered(220, 112) && !covered(255, 217))
      } else {
        for (let i = 0; i < coat.length; i++)
          if (coat[i] > 128)
            assert.ok(
              covered((i % 320) + 0.5, Math.floor(i / 320) + 0.5),
              'visible fox pixel ' + i + ' at ' + p,
            )
      }
    }
  }
})
