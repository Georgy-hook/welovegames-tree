import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { menuGallery, roundImages } from '../src/games/roundImages.js'
import { displaySource, exportsByName } from '../src/games/spriteSizes.js'
import sharp from 'sharp'
import { stat } from 'node:fs/promises'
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
    'shield',
    'snow',
    'leaf',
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

test('a decoded but invisible Twitch still cannot become the last snake target', async (t) => {
  sprites(t)
  // All ten CDN images return 200 and decode. One is the empty first
  // frame of an animated emote, which never triggers an img error event.
  const visible = await sharp('public/arcade/toy1.webp').resize(16, 16).ensureAlpha().raw().toBuffer()
  const blank = Buffer.alloc(visible.length)
  t.mock.method(globalThis, 'fetch', async (src) => ({ ok: true, blob: async () => ({ src }) }))
  const create = t.mock.method(URL, 'createObjectURL', (blob) => 'blob:' + blob.src)
  const revoke = t.mock.method(URL, 'revokeObjectURL', () => {})
  const catalog = Array.from({ length: 10 }, (_, i) => twitch('wlgFace' + i))
  const empty = catalog.at(-1)
  let probe
  const checks = []
  globalThis.Image.prototype.ownerDocument = {
    createElement: () => ({
      getContext: () => ({
        clearRect() {},
        drawImage(image) {
          probe = image.src
        },
        getImageData() {
          checks.push(probe)
          return { data: probe === 'blob:' + empty.image ? blank : visible }
        },
      }),
    }),
  }
  const images = roundImages('snake')
  const { faces } = await prepareRound('snake', catalog, images.signal, images)
  assert.equal(checks.length, 10)
  assert.equal(faces.length, 10)
  assert(!faces.some((f) => f.name === empty.name))
  assert.equal(faces.filter((f) => f.sprite).length, 9)
  assert.equal(faces.at(-1).image, 'blob:/art/toy2.webp')
  assert.equal(images.url(empty.image), empty.image)
  assert.equal(revoke.mock.callCount(), 1)
  images.release()
  assert.equal(revoke.mock.callCount(), create.mock.callCount())
})

test('snake skips uncheckable emotes without losing the image-only path in other games', async (t) => {
  sprites(t)
  globalThis.Image.prototype.ownerDocument = {
    createElement() {
      throw new DOMException('Pixel readback disabled', 'SecurityError')
    },
  }
  const src = '/emotes/blocked'
  t.mock.method(globalThis, 'fetch', async (path) => {
    if (path === src) throw new TypeError('No CORS')
    return new Response('sprite')
  })
  const snake = roundImages('snake')
  await assert.rejects(snake.emote(src, snake.signal), /No CORS/)
  await assert.rejects(snake.emote('/emotes/denied', snake.signal), /Empty game emote/)
  snake.release()
  const memory = roundImages('memory')
  assert.equal((await memory.emote(src, memory.signal)).src, src)
  assert.match((await memory.emote('/emotes/denied', memory.signal)).src, /^blob:/)
  memory.release()
})

test('lights and catch request only assets used in that game and never wait for Twitch', async (t) => {
  const images = sprites(t)
  for (const [kind, sources] of [
    ['lights', ['arc-lamp']],
    ['catch', ['arc-valley', 'arc-sled', 'gift', 'shield', 'snowball', '/hud/coin']],
  ]) {
    images.length = 0
    const round = await prepareRound(kind, winter.map(twitch), new AbortController().signal)
    assert.deepEqual(names(images), sources)
    assert.deepEqual(round.faces, [])
    assert.deepEqual(round.art, images)
  }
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

test('a board uses the pinned copies that finished decoding, including fallback emotes', async (t) => {
  const calls = []
  const spritesSeen = sprites(t)
  t.mock.method(globalThis, 'fetch', async (src, options) => {
    calls.push(src)
    if (src.startsWith('/emotes/')) {
      assert.equal(options.priority, 'auto')
      if (src === '/emotes/' + winter[0]) return new Response('', { status: 404 })
    } else assert.equal(options.priority, 'high')
    return new Response(new Blob(['image'], { type: 'image/webp' }))
  })
  const created = new Set()
  t.mock.method(URL, 'createObjectURL', () => {
    const src = 'blob:' + (created.size + 1)
    created.add(src)
    return src
  })
  t.mock.method(URL, 'revokeObjectURL', (src) => assert(created.delete(src)))
  const controller = new AbortController()
  for (const kind of ['memory', 'snake', 'snow', 'catch', 'lights', 'match']) {
    const images = roundImages()
    const { pictures, faces } = await prepareRound(kind, [], controller.signal, images)
    for (const url of Object.values(pictures)) assert(created.has(url), kind)
    const shown = kind === 'match' ? matchFaces(faces) : faces.slice(0, kind === 'memory' ? 8 : 10)
    for (const face of shown) assert(created.has(face.image), kind + ' ' + face.name)
    assert.deepEqual(new Set(spritesSeen.map((s) => s.src)), created)
    assert.equal(created.size, new Set(calls).size)
    images.release()
    images.release()
    assert.equal(created.size, 0)
    calls.length = spritesSeen.length = 0
  }
  // With the first winter emote unavailable and the next three already
  // decoded, the original toy must survive the second matchFaces lookup.
  const partial = roundImages()
  const { faces } = await prepareRound('match', winter.map(twitch), controller.signal, partial)
  for (const face of matchFaces(faces)) assert(created.has(face.image))
  assert.equal(created.size, 4)
  partial.release()
  assert.equal(created.size, 0)
})

test('abandoning a download cannot attach a late blob to the next round', async (t) => {
  const late = Promise.withResolvers()
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, blob: () => late.promise }))
  const create = t.mock.method(URL, 'createObjectURL')
  const images = roundImages()
  const controller = new AbortController()
  const wait = prepareRound('lights', [], controller.signal, images)
  images.release()
  late.resolve(new Blob(['late']))
  await assert.rejects(wait, { name: 'AbortError' })
  assert.equal(create.mock.callCount(), 0)
})

test('failed local artwork is released and a second attempt reads it afresh', async (t) => {
  let broken = true
  const get = t.mock.method(globalThis, 'fetch', async () => new Response(new Blob(['lamp'])))
  const revoke = t.mock.method(URL, 'revokeObjectURL')
  sprites(t, async () => {
    if (broken) throw Error('Decode failed')
  })
  const signal = new AbortController().signal
  const images = roundImages()
  await assert.rejects(prepareRound('lights', [], signal, images), /Decode failed/)
  images.release()
  assert.equal(revoke.mock.callCount(), 1)
  broken = false
  const replay = roundImages()
  await prepareRound('lights', [], signal, replay)
  replay.release()
  assert.equal(get.mock.callCount(), 2)
  assert.equal(revoke.mock.callCount(), 2)
})

test('smaller exports cover the rendered pixel size and never replace the original on a large display', async () => {
  for (const [name, side] of Object.entries(exportsByName)) {
    const file = 'public/arcade/' + name + '.webp'
    const { width, height, hasAlpha } = await sharp(file).metadata()
    assert.equal(Math.max(width, height), side, name)
    const source = await sharp('public/art/' + name + '.webp').metadata()
    assert.equal(hasAlpha, source.hasAlpha, name)
    assert((await stat(file)).size < (await stat('public/art/' + name + '.webp')).size, name)
  }
  for (const src of ['/art/snake-head.webp', '/art/toy1.webp', '/art/leaf.webp']) {
    assert.equal(displaySource(src, 'snake', 780), src.replace('/art/', '/arcade/'))
    assert.equal(displaySource(src, 'snake', 2000), src)
  }
  for (const src of ['/art/toy1.webp', '/art/toy8.webp']) {
    assert.equal(displaySource(src, 'memory', 780), src.replace('/art/', '/arcade/'))
    assert.equal(displaySource(src, 'memory', 1170), src)
    assert.equal(displaySource(src, 'match', 780), src.replace('/art/', '/arcade/'))
  }
  for (const game of ['snake', 'snow']) {
    assert.equal(displaySource('/art/ice.webp', game, 780), '/arcade/ice.webp')
    assert.equal(displaySource('/art/ice.webp', game, 1170), '/art/ice.webp')
  }
  for (const src of ['/art/toy9.webp', 'https://example.org/art/toy1.webp', '/art/../leaf.webp']) {
    assert.equal(displaySource(src, 'snake', 480), src)
  }
})

test('a missing small copy falls back to one full-sized download before play', async (t) => {
  sprites(t)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (src) => {
    calls.push(src)
    return new Response(new Blob(['image'], { type: 'image/webp' }), {
      status: src.startsWith('/arcade/') ? 404 : 200,
    })
  })
  const images = roundImages('snake', 780)
  try {
    await images.ready(['/art/leaf.webp', '/art/leaf.webp'], new AbortController().signal)
    assert.deepEqual(calls, ['/arcade/leaf.webp', '/art/leaf.webp'])
    assert(images.url('/art/leaf.webp').startsWith('blob:'))
  } finally {
    images.release()
  }
})

test('replays reuse decoded local files but keep fresh, disposable image URLs', async (t) => {
  const local = new Map()
  const get = t.mock.method(globalThis, 'fetch', async () => new Response(new Blob(['picture'])))
  const revoke = t.mock.method(URL, 'revokeObjectURL')
  sprites(t)
  const signal = new AbortController().signal
  const views = new Set()
  for (let n = 0; n < 3; n++) {
    const images = roundImages('lights', 780, local)
    const { pictures } = await prepareRound('lights', [], signal, images)
    views.add(pictures['arc-lamp'])
    await images.emote('/emotes/winter', signal)
    assert.equal(local.size, 1)
    images.release()
  }
  assert.equal(views.size, 3)
  assert.equal(get.mock.callCount(), 4)
  assert.equal(revoke.mock.callCount(), 6)
})

test('snow targets have no red strike-through and the separate impact covers their centre', async () => {
  for (const name of ['bet-slip', 'slots', 'syberia', 'splat']) {
    const file = 'public/arcade/party/' + name + '.webp'
    assert((await stat(file)).size <= 32 * 1024, name)
    const { width, height, hasAlpha } = await sharp(file).metadata()
    assert(width === height && width >= 200 && hasAlpha, name)
    for (const size of [40, 64, 96, width]) {
      const rgba = await sharp(file).resize(size).ensureAlpha().raw().toBuffer()
      assert.equal(rgba[3], 0)
      const center = 4 * (size + 1) * (size / 2)
      assert(rgba[center + 3] > 235, name + ' has a gap')
      if (name === 'splat') {
        assert(Math.min(...rgba.subarray(center, center + 3)) > 185, 'Snow centre at ' + size)
        continue
      }
      // The reels can be red, but there must be no continuous bar across them.
      const trim = Math.round(size * 0.2)
      let red = 0
      for (let y = trim; y < size - trim; y++) {
        const pos = (y * size + size - 1 - y) * 4
        const [r, g, b, alpha] = rgba.subarray(pos, pos + 4)
        if (alpha > 235 && r > 145 && r > Math.max(g, b) + 52) red++
      }
      assert(red < (size - 2 * trim) * 0.6, name + ' has a diagonal at ' + size + 'px')
    }
  }
})

test('target and gift icons decode once per round and reuse their bytes without retaining external art', async (t) => {
  const local = new Map()
  const calls = []
  t.mock.method(globalThis, 'fetch', async (src) => {
    calls.push(src)
    return new Response(new Blob([src]))
  })
  sprites(t)
  const badge = '/arcade/party/gg.webp'
  const target = '/arcade/party/bet-slip.webp'
  const urls = new Set()
  for (let replay = 0; replay < 2; replay++) {
    const images = roundImages('snow', 780, local)
    await Promise.all([
      images.ready([target, badge], images.signal),
      images.ready([target], images.signal),
    ])
    urls.add(images.url(target))
    await images.emote('https://example.com/arcade/party/bet-slip.webp', images.signal)
    assert.equal(images.signal.aborted, false)
    images.release()
    assert.equal(images.signal.aborted, true)
    assert.equal(images.url(target), target)
    await assert.rejects(images.ready(['/arcade/party/gust.webp'], images.signal), {
      name: 'AbortError',
    })
  }
  assert.equal(urls.size, 2)
  assert.deepEqual([...local.keys()].sort(), [target, badge])
  assert.deepEqual(calls, [
    target,
    badge,
    ...Array(2).fill('https://example.com/arcade/party/bet-slip.webp'),
  ])
})

test('rules share only confirmed images at the exact resolution with the board and back', async (t) => {
  const gallery = menuGallery()
  const calls = []
  t.mock.method(globalThis, 'fetch', async (src) => {
    calls.push(src)
    return new Response(new Blob([src]))
  })
  sprites(t)
  const small = '/arcade/shield.webp'
  const full = '/art/shield.webp'
  const rule = await gallery.load(small)
  assert.equal(gallery.localBlobs.size, 0)
  gallery.displayed(small, rule, true)
  gallery.interrupt()
  for (const pixels of [780, 2000]) {
    const board = roundImages('snake', pixels, gallery.localBlobs)
    await board.ready([full], new AbortController().signal)
    assert(board.url(full).startsWith('blob:'))
    board.release()
  }
  assert.equal(await gallery.load(small), rule)
  assert.equal(await (await gallery.load(full)).text(), full)
  assert.deepEqual(calls, [small, full])
  gallery.close()
  assert.equal(await gallery.load(full, true), null)
  assert.equal(await gallery.load(small, true), null)
})

test('an aborted menu request cannot displace the preserved desktop cover or a reopened view', async (t) => {
  const gallery = menuGallery()
  const hold = Promise.withResolvers()
  const signals = []
  t.mock.method(globalThis, 'fetch', async (src, { signal }) => {
    signals.push(signal)
    await hold.promise
    return new Response(new Blob([src]))
  })
  const cover = '/art/game1.webp'
  const other = '/art/game2.webp'
  const chosen = gallery.load(cover)
  const hidden = gallery.load(other)
  gallery.interrupt(cover)
  assert.equal(signals[0].aborted, false)
  assert.equal(signals[1].aborted, true)
  assert.equal(gallery.load(cover, true), chosen)
  assert.equal(await gallery.load(other, true), null)
  gallery.interrupt()
  assert.equal(signals[0].aborted, true)
  const leaving = gallery.load(cover)
  gallery.close()
  const reopened = gallery.load(cover)
  hold.resolve()
  assert.deepEqual(await Promise.all([chosen, hidden, leaving]), [null, null, null])
  assert.equal(await gallery.load(cover), await reopened)
  assert.equal(signals.length, 4)
  gallery.close()
})

test('broken menu images are retried and a stale error cannot evict a newer copy', async (t) => {
  const gallery = menuGallery()
  const src = '/art/arc-lamp.webp'
  const get = t.mock.method(globalThis, 'fetch', async () => new Response(new Blob(['lamp'])))
  const bad = await gallery.load(src)
  gallery.displayed(src, bad, false)
  const good = await gallery.load(src)
  gallery.displayed(src, good, true)
  gallery.displayed(src, bad, false)
  assert.equal(await gallery.load(src), good)
  assert.equal(get.mock.callCount(), 2)
  sprites(t, async () => {
    throw Error('Decode failed')
  })
  const board = roundImages('lights', 780, gallery.localBlobs)
  await assert.rejects(board.ready([src], new AbortController().signal), /Decode failed/)
  board.release()
  assert.equal(await gallery.load(src, true), null)
  gallery.close()
})
