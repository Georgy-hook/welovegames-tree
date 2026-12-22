import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SRGBColorSpace } from 'three'
import { createReflections } from '../src/tree/reflections.js'

function view(t) {
  const photos = []
  const screen = Object.assign(new EventTarget(), { matches: false })
  const network = new EventTarget()
  let frames = 0
  class Photo {
    decoded = Promise.withResolvers()
    resized = Promise.withResolvers()
    closed = 0
    constructor() {
      photos.push(this)
    }
    decode() {
      return this.decoded.promise
    }
    async finish() {
      this.decoded.resolve()
      await this.decoded.promise
      this.resized.resolve({ close: () => this.closed++ })
    }
  }
  const mocks = {
    addEventListener: network.addEventListener.bind(network),
    removeEventListener: network.removeEventListener.bind(network),
    Image: Photo,
    matchMedia: () => screen,
    createImageBitmap(photo, options) {
      photo.options = options
      return photo.resized.promise
    },
  }
  for (const [key, value] of Object.entries(mocks)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => (original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]))
  }

  const reflections = createReflections(() => frames++)
  const compile = () => {
    const shader = { uniforms: {}, fragmentShader: '#include <opaque_fragment>' }
    reflections.coat({}).onBeforeCompile(shader)
    assert.match(shader.fragmentShader, /texture2D\(village/)
    return shader.uniforms
  }
  return { ...reflections, network, screen, photos, compile, frames: () => frames, ...compile() }
}

test('Reconnect retries the same backdrop once, only while the glass has no reflection', async (t) => {
  const { network, photos, select, dispose, frames, village } = view(t)
  const online = () => network.dispatchEvent(new Event('online'))
  const first = select(false)
  online()
  photos[0].decoded.reject(new Error('offline'))
  await first
  for (let i = 0; i < 100; i++) select(false)
  assert.equal(photos.length, 1)
  assert.equal(frames(), 0)
  online()
  online()
  assert.equal(frames(), 1)
  const second = select(false)
  online()
  assert.equal(photos[1].src, photos[0].src)
  await photos[1].finish()
  await second
  online()
  assert.ok(village.value)
  assert.equal(photos.length, 2)
  assert.equal(frames(), 2)
  dispose()
  online()
  assert.equal(frames(), 2)
})

test('A stationary tree follows the backdrop on rotation and stops observing on close', async (t) => {
  const { photos, screen, select, dispose, frames } = view(t)
  screen.dispatchEvent(new Event('change'))
  assert.equal(frames(), 0)
  const wide = select(false)
  await photos[0].finish()
  await wide
  screen.matches = true
  screen.dispatchEvent(new Event('change'))
  assert.equal(frames(), 2)
  const portrait = select(false)
  assert.equal(photos[1].src, '/hud/night.webp')
  await photos[1].finish()
  await portrait
  dispose()
  screen.matches = false
  screen.dispatchEvent(new Event('change'))
  assert.equal(frames(), 3)
})

test('All glass shares one small panorama, including a fast change back to the current theme', async (t) => {
  const { photos, screen, compile, select, dispose, village, reflectionAmount, frames } = view(t)
  assert.equal(compile().village, village)
  const night = select(false)
  select(false)
  assert.equal(photos.length, 1)
  assert.equal(photos[0].src, '/hud/night-wide.webp')
  await photos[0].finish()
  await night
  assert.equal(photos[0].options.resizeWidth, 256)
  assert.equal(photos[0].options.resizeHeight, 160)
  assert.equal(photos[0].options.imageOrientation, 'flipY')
  const texture = village.value
  assert.equal(texture.colorSpace, SRGBColorSpace)
  assert.equal(texture.flipY, false)
  let released = 0
  texture.addEventListener('dispose', () => released++)
  const day = select(true)
  photos[1].decoded.resolve()
  await photos[1].decoded.promise
  assert.equal(village.value, texture)
  select(false)
  await photos[1].finish()
  await day
  assert.equal(photos.length, 2)
  assert.equal(photos[1].closed, 1)
  assert.equal(village.value, texture)
  assert.equal(frames(), 1)
  assert.equal(released, 0)
  screen.matches = true
  const portrait = select(true)
  assert.equal(photos[2].src, '/hud/day.webp')
  await photos[2].finish()
  await portrait
  assert.equal(photos[2].options.resizeWidth, 128)
  assert.equal(photos[0].closed, 1)
  assert.equal(released, 1)
  assert.ok(reflectionAmount.value > 0)
  assert.equal(frames(), 2)
  dispose()
  dispose()
  assert.equal(photos[2].closed, 1)
  assert.equal(reflectionAmount.value, 0)
  assert.equal(village.value, null)
})

test('Out of order decoding, failed resize and closing the preview cannot leave a stale reflection', async (t) => {
  const { photos, select, dispose, village, reflectionAmount, frames } = view(t)
  const stale = select(false),
    next = select(true),
    current = select(false)
  await photos[2].finish()
  await current
  photos[1].decoded.reject(new Error('offline'))
  await photos[0].finish()
  await Promise.all([stale, next])
  assert.equal(photos[0].options, undefined)
  assert.equal(frames(), 1)
  assert.ok(village.value)
  const bad = select(true)
  photos[3].decoded.resolve()
  await photos[3].decoded.promise
  photos[3].resized.reject(new Error('resize unavailable'))
  await bad
  assert.equal(photos[2].closed, 1)
  assert.equal(reflectionAmount.value, 0)
  assert.equal(village.value, null)
  for (let i = 0; i < 100; i++) select(true)
  assert.equal(photos.length, 4)
  const late = select(false)
  photos[4].decoded.resolve()
  await photos[4].decoded.promise
  dispose()
  await photos[4].finish()
  await late
  assert.equal(photos[4].closed, 1)
  assert.equal(village.value, null)
  assert.equal(frames(), 2)
})
