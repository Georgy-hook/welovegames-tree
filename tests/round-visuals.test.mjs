import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { matchFaces, prepareRound, winter } from '../src/games/faces.js'
import { readyDisplayedImage, readyImages } from '../src/readyImages.js'

function sprites(t, decode = () => Promise.resolve()) {
  const old = globalThis.Image
  const images = []
  globalThis.Image = class {
    decode() {
      images.push(this)
      return decode(this.src)
    }
    removeAttribute(key) {
      delete this[key]
    }
  }
  t.after(() => {
    if (old === undefined) delete globalThis.Image
    else globalThis.Image = old
  })
  return images
}

const twitch = (name) => ({ name, key: 'twitch_' + name, image: '/emotes/' + name })
const names = (images) => images.map((image) => image.src.replace('/art/', '').replace('.webp', ''))

test('a snow duel waits for the target to decode without downloading other games or emotes', async (t) => {
  const target = Promise.withResolvers()
  const images = sprites(t, (src) => (src.endsWith('/target.webp') ? target.promise : Promise.resolve()))
  const loading = prepareRound('snow', winter.map(twitch), new AbortController().signal)
  let started = false
  loading.then(() => {
    started = true
  })
  await setImmediate()
  assert.equal(started, false)
  assert.deepEqual(names(images), ['ice', 'target', 'snowball'])
  target.resolve()
  const round = await loading
  assert.deepEqual(round.faces, [])
  assert.deepEqual(round.art, images)
})

test('snake keeps its ten snacks but decodes each of eight local pictures just once', async (t) => {
  const images = sprites(t)
  const round = await prepareRound('snake', [], new AbortController().signal)
  assert.equal(round.faces.length, 10)
  assert.deepEqual(names(images), [
    'ice',
    'snake-head',
    'snake-segment',
    'snake-tail',
    'toy1',
    'toy2',
    'toy3',
    'toy4',
    'toy5',
    'toy6',
    'toy7',
    'toy8',
  ])
})

test('memory freezes eight unique, decoded faces, even with partial Twitch availability', async (t) => {
  const images = sprites(t, async (src) => {
    if (src.endsWith(winter[0])) throw new Error('Bad emote')
  })
  const { faces } = await prepareRound('memory', winter.map(twitch), new AbortController().signal)
  const pairs = faces.slice(0, 8)
  assert.equal(new Set(pairs.map((face) => face.image)).size, 8)
  assert.equal(pairs.filter((face) => face.sprite).length, 3)
  assert.deepEqual(
    names(images).filter((src) => !src.startsWith('/emotes/')),
    ['card', 'toy4', 'toy5', 'toy6', 'toy7', 'toy8'],
  )
})

test('emote rush loads just the four faces actually used by its board', async (t) => {
  const images = sprites(t)
  const extras = [...Array.from({ length: 14 }, (_, i) => twitch('other' + i)), ...winter.map(twitch)]
  const { faces } = await prepareRound('match', extras, new AbortController().signal)
  assert.deepEqual(
    matchFaces(faces).map((face) => face.name),
    winter,
  )
  assert.deepEqual(
    images.map((image) => image.src),
    winter.map((name) => twitch(name).image),
  )
  images.length = 0
  await prepareRound('match', [], new AbortController().signal)
  assert.deepEqual(names(images), ['toy1', 'toy4', 'toy3', 'toy7'])
})

test('a late Twitch face stops competing with a pending local card on a slow connection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const hold = Promise.withResolvers()
  const images = sprites(t, (src) =>
    src === '/art/card.webp' || src.includes('emotes') ? hold.promise : Promise.resolve(),
  )
  const loading = prepareRound('memory', [twitch('fox')], new AbortController().signal)
  assert.equal(images[1].src, '/emotes/fox')
  t.mock.timers.tick(950)
  await setImmediate()
  assert.equal(images[1].src, undefined)
  assert.equal(images[0].src, '/art/card.webp')
  hold.resolve()
  assert.equal((await loading).faces[0].image, '/art/toy1.webp')
})

test('abandoning a pending decode cancels the obsolete request, and the same game can restart', async (t) => {
  const delayed = Promise.withResolvers()
  let hold = true
  const images = sprites(t, (src) =>
    hold && src.includes('snake-head') ? delayed.promise : Promise.resolve(),
  )
  const controller = new AbortController()
  const loading = prepareRound('snake', [], controller.signal)
  await setImmediate()
  controller.abort()
  await assert.rejects(loading, { name: 'AbortError' })
  assert.equal(images[1].src, undefined)
  hold = false
  const replay = await prepareRound('snake', [], new AbortController().signal)
  delayed.resolve()
  assert.equal(replay.art[1].src, '/art/snake-head.webp')
})

test('a broken board fails before play, and a duplicate symbol is fetched only once on retry', async (t) => {
  let broken = true
  const images = sprites(t, async (src) => {
    if (broken && src.includes('/ice.')) throw new Error('Corrupt ice')
  })
  await assert.rejects(prepareRound('snow', [], new AbortController().signal), /Corrupt ice/)
  broken = false
  const replay = await prepareRound('snow', [], new AbortController().signal)
  assert.equal(replay.art.length, 3)
  images.length = 0
  const symbols = await readyImages(['card', 'coin', 'coin', 'coin'], new AbortController().signal)
  assert.deepEqual(names(symbols), ['card', 'coin'])
  assert.deepEqual(images, symbols)
})

test('the opening waits for a displayed Twitch prize to switch to its still fallback', async (t) => {
  const still = Promise.withResolvers()
  const image = {
    src: '/animated/fox',
    decode: () =>
      image.src.includes('animated') ? Promise.reject(new Error('Unavailable')) : still.promise,
  }
  const old = globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = (callback) => {
    image.src = '/static/fox'
    callback()
  }
  t.after(() => {
    if (old === undefined) delete globalThis.requestAnimationFrame
    else globalThis.requestAnimationFrame = old
  })
  let ready = false
  const loading = readyDisplayedImage(image, new AbortController().signal).then(() => {
    ready = true
  })
  await setImmediate()
  assert.equal(ready, false)
  still.resolve()
  await loading
  assert.equal(ready, true)
})
