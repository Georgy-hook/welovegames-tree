import { test } from 'node:test'
import assert from 'node:assert/strict'
import { preload, winter } from '../src/games/faces.js'

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const original = globalThis.Image
  const images = []
  globalThis.Image = class {
    constructor() {
      images.push(this)
    }
  }
  t.after(() => {
    if (original === undefined) delete globalThis.Image
    else globalThis.Image = original
  })
  const catalog = Array.from({ length: 14 }, (_, i) => ({
    image: 'static/' + i,
    name: winter[i] ?? 'face' + i,
    key: 'twitch_' + i,
  }))
  const prepare = preload([...catalog, { ...catalog[0] }, { ...catalog[1], animated: true }])
  assert.equal(images.length, 14)
  return {
    prepare,
    load: (i) => images[i].onload({ type: 'load' }),
    fail: (i) => images[i].onerror({ type: 'error' }),
  }
}

test('rounds waiting on the same CDN finish as soon as their own faces are ready', async (t) => {
  const { prepare, load } = setup(t)
  const memory = prepare('memory')
  const snake = prepare('snake')
  const match = prepare('match')
  for (let i = 0; i < 4; i++) load(i)
  assert.deepEqual(
    (await match).slice(0, 4).map((face) => face.name),
    winter,
  )
  for (let i = 4; i < 8; i++) load(i)
  const pairs = (await memory).slice(0, 8).map((face) => face.image)
  assert.equal(new Set(pairs).size, 8)
  assert.ok(pairs.every((url) => url.startsWith('static/')))
  load(8)
  load(9)
  assert.ok((await snake).every((face) => face.image.startsWith('static/')))
})

test('partial CDN timeout freezes the round but allows newly loaded faces on replay', async (t) => {
  const { prepare, load, fail } = setup(t)
  const memory = prepare('memory')
  load(0)
  t.mock.timers.tick(950)
  const faces = await memory
  for (let i = 1; i < 14; i++) i < 8 ? load(i) : fail(i)
  assert.equal(faces[1].image, '/art/toy2.webp')
  assert.ok((await prepare('memory'))[1].image.startsWith('static/'))
})

test('unavailable CDN falls back without waiting for the timeout', async (t) => {
  const { prepare, fail } = setup(t)
  const snake = prepare('snake')
  for (let i = 0; i < 14; i++) fail(i)
  assert.equal((await snake)[0].image, '/art/toy1.webp')
})
