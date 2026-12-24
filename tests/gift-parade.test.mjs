import { test } from 'node:test'
import assert from 'node:assert/strict'
import { giftParade, replaceFailedGift, streakName, wrappedGift } from '../src/games/giftParade.js'

const face = (name, id = name) => ({ name, key: 'twitch_' + id, image: '/emotes/' + id })
const channel = Array.from({ length: 9 }, (_, i) => face('wlgFace' + i))
const asset = (name) => '/arcade/present-' + name + '.webp'
const names = (items) => items.map((item) => item.name)

function fixture({ catalog = channel, messages = [], fail = [], hang = [] } = {}) {
  const requests = []
  const pending = Promise.withResolvers()
  const sprite = {}
  async function load(src, signal) {
    requests.push({ src, signal })
    if (fail.includes(src)) throw Error('unavailable')
    if (hang.includes(src)) return pending.promise
    return sprite
  }
  const images = {
    ready: ([src], signal) => load(src, signal),
    emote: load,
    url: (src) => 'blob:' + src,
  }
  const controller = new AbortController()
  return {
    requests,
    sprite,
    controller,
    pending,
    remote: () => requests.map(({ src }) => src).filter((src) => src.startsWith('/emotes/')),
    start: (budget) => giftParade({ images, catalog, messages }, controller.signal, budget),
  }
}

test('six distinct channel faces retain decoded sprites and rotate through the full course', async () => {
  const f = fixture({ catalog: [face('Kappa'), ...channel, ...channel] })
  const list = await f.start()
  assert.equal(f.remote().length, 6)
  assert.equal(new Set(f.remote()).size, 6)
  const reactions = list.filter((item) => item.box)
  assert.deepEqual(
    names(reactions),
    f.remote().map((src) => src.slice('/emotes/'.length)),
  )
  for (const item of reactions) {
    assert.match(item.name, /^wlg/)
    assert.equal(item.sprite, f.sprite)
    assert.equal(item.src, 'blob:/emotes/' + item.name)
    assert.equal(item.box, 'blob:' + asset('box'))
  }
  assert.ok(list[0].box && list[1].box && !list[2].box)
  for (let i = 0; i < 44; i++) assert.equal(wrappedGift(list, i), list[i % list.length])
  assert.equal(wrappedGift(list, -1), null)
  assert.deepEqual(wrappedGift([], 0, 'plain'), { name: 'gift', src: 'plain' })
})

test('a failed face falls back in the same slot for landing and every repeat this round', async () => {
  const original = await fixture().start()
  const failed = original[0]
  const list = replaceFailedGift(original, failed.src)
  for (let i = 0; i < 44; i++) {
    const item = wrappedGift(list, i, 'plain')
    if (i % original.length === 0) assert.deepEqual(item, { name: 'gift', src: 'plain' })
    else assert.equal(item, wrappedGift(original, i))
  }
  assert.equal(original[0], failed)
  assert.deepEqual(replaceFailedGift(list, failed.src), list)
})

test('no catalog skips box, failed box preserves local art, total failure leaves plain gifts', async () => {
  const local = fixture({ catalog: [] })
  const all = await local.start()
  assert.equal(all.length, 6)
  assert.equal(local.requests.length, 6)
  assert.deepEqual(local.remote(), [])
  const fail = [asset('box'), asset('cat')]
  const partial = fixture({ fail })
  assert.deepEqual(
    await partial.start(),
    all.filter((item) => item.name !== 'cat'),
  )
  assert.deepEqual(await fixture({ fail: [asset('box'), ...names(all).map(asset)] }).start(), [])
})

for (const cdnOnly of [true, false]) {
  test(
    'deadline freezes decoded gifts when ' + (cdnOnly ? 'CDN' : 'local and CDN') + ' stall',
    async (t) => {
      t.mock.timers.enable({ apis: ['setTimeout'] })
      const catalog = channel.slice(0, 3)
      const hang = cdnOnly ? catalog.map((item) => item.image) : [asset('deer'), catalog[0].image]
      const f = fixture({ catalog, hang, fail: [catalog[1].image, asset('cat')] })
      const ready = f.start(40)
      await Promise.resolve()
      t.mock.timers.tick(39)
      assert.ok(f.requests.every(({ signal }) => !signal.aborted))
      t.mock.timers.tick(1)
      const list = await ready
      assert.ok(f.requests.every(({ signal }) => signal.aborted))
      assert.equal(f.controller.signal.aborted, false)
      assert.ok(!names(list).includes('cat'))
      assert.equal(names(list).includes('deer'), cdnOnly)
      assert.deepEqual(names(list.filter((item) => item.box)), cdnOnly ? [] : ['wlgFace2'])
      const frozen = names(list)
      f.pending.resolve(f.sprite)
      await Promise.resolve()
      assert.deepEqual(names(list), frozen)
    },
  )
}

test('closed or expired rounds request nothing, closing during preparation drops every result', async () => {
  const f = fixture({ hang: [asset('cookie')] })
  assert.deepEqual(await f.start(0), [])
  assert.equal(f.requests.length, 0)
  const ready = f.start()
  f.controller.abort()
  assert.deepEqual(await ready, [])
  assert.ok(f.requests.length && f.requests.every(({ signal }) => signal.aborted))
  const count = f.requests.length
  assert.deepEqual(await f.start(), [])
  assert.equal(f.requests.length, count)
})

test('streak references change every four catches and stop at the channel name', () => {
  assert.deepEqual([0, 3, 4, 7, 8, 12, 16, 20, 44].map(streakName), [
    undefined,
    undefined,
    'Juice',
    'Juice',
    'Tabula',
    'BRB',
    'harronis',
    'WELOVEGAMES',
    'WELOVEGAMES',
  ])
})

test('only three distinct recent exact channel codes lead the parade, newest first', async (t) => {
  // Keep the random fill at the front of the catalog, away from all chat candidates.
  t.mock.method(Math, 'random', () => 0.999)
  const catalog = [
    ...channel,
    ...['wlgNick', 'wlgLink', 'wlgPart', 'wlgFourth', 'wlgA', 'wlgB', 'wlgC'].map((name) => face(name)),
    face('wlgC', 'fresh'),
    { ...face('wlgHidden'), hidden: true },
    { ...face('wlgGif'), animated: true },
    face('Kappa'),
  ]
  const messages = [
    { text: 'wlgFourth' },
    { text: 'wlgA' },
    { text: 'wlgC' },
    { text: 'wlgB' },
    { text: 'wlgC' },
    { text: 'wlgHidden wlgGif Kappa' },
    { text: 'wlgPartExtra' },
    { text: 'https://twitch.tv/wlgLink' },
    { text: 'hello', nickname: 'wlgNick', name: 'wlgNick' },
  ]
  const f = fixture({ catalog, messages })
  const list = await f.start()
  assert.equal(wrappedGift(list, 0).name, 'wlgC')
  assert.deepEqual(names(list.filter((item) => item.box)).slice(0, 3), ['wlgC', 'wlgB', 'wlgA'])
  assert.equal(f.remote().length, 6)
  const fromChat = f.remote().filter((src) => !src.startsWith('/emotes/wlgFace'))
  assert.deepEqual(new Set(fromChat), new Set(['/emotes/fresh', '/emotes/wlgB', '/emotes/wlgA']))
})

test('message 20 still counts, message 21 does not, and a failed chat face yields to the next', async (t) => {
  t.mock.method(Math, 'random', () => 0.999)
  const f = fixture({
    catalog: [...channel, face('wlgOld'), face('wlgEdge'), face('wlgNew')],
    messages: [
      { text: 'wlgOld' },
      { text: 'wlgEdge' },
      ...Array(18).fill({ text: 'hello' }),
      { text: 'wlgNew' },
    ],
    fail: ['/emotes/wlgNew'],
  })
  const list = await f.start()
  assert.ok(f.remote().includes('/emotes/wlgNew'))
  assert.ok(!f.remote().includes('/emotes/wlgOld'))
  assert.equal(wrappedGift(list, 0).name, 'wlgEdge')
})
