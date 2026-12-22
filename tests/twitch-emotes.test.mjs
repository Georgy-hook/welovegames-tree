import assert from 'node:assert/strict'
import test from 'node:test'
import { twitchCatalog } from '../server/twitch.mjs'

function mockCatalog(t, channel, global) {
  const env = process.env
  t.after(() => {
    process.env = env
  })
  process.env = { TWITCH_CLIENT_ID: 'game', TWITCH_CLIENT_SECRET: 'test', TWITCH_EMOTES: '1' }
  return t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/token')) return Response.json({ access_token: 'app' })
    const data = url.endsWith('/global') ? global : channel
    return data ? Response.json({ data }) : new Response(null, { status: 429 })
  })
}

const emote = { name: 'Example', id: 'example', format: ['animated', 'static'] }

test('Helix uses the largest advertised scale and keeps the same theme for the GIF and PNG', async (t) => {
  mockCatalog(
    t,
    [
      { ...emote, scale: ['1.0', '2.0'], theme_mode: ['dark'] },
      { ...emote, id: 'invalid', scale: ['../3.0'] },
      { ...emote, id: 'missing', theme_mode: [] },
    ],
    [],
  )
  const catalog = await twitchCatalog()
  const base = 'https://static-cdn.jtvnw.net/emoticons/v2/example/'
  const added = catalog.filter((item) => item.name === emote.name)
  assert.deepEqual(
    added.map((item) => item.image),
    [base + 'static/dark/2.0', base + 'animated/dark/2.0'],
  )
  assert.equal(added[1].staticImage, added[0].image)
})

test('refreshing a bundled pair preserves both prices and rarities without using new slots', async (t) => {
  const channel = []
  mockCatalog(t, channel, [])
  const fallback = await twitchCatalog({ offline: true })
  const pair = fallback.filter((item) => item.name === 'wlgParty')
  const id = pair[0].key.slice('twitch_'.length)
  channel.push({ ...emote, id, scale: ['1.0'], theme_mode: ['dark'] })
  for (let i = 0; i < 40; i++) channel.push({ ...emote, id: 'channel' + i })
  const catalog = await twitchCatalog()
  assert.equal(catalog.length, fallback.length + 32 + 8)
  assert.deepEqual(
    catalog.filter((item) => item.name === 'wlgParty'),
    pair.map((item) => ({
      ...item,
      image: item.image.replace('light/3.0', 'dark/1.0'),
      ...(item.animated && { staticImage: item.staticImage.replace('light/3.0', 'dark/1.0') }),
    })),
  )
})

test('channel rate limit keeps bundled items and the independent global quotas', async (t) => {
  const data = Array.from({ length: 20 }, (_, i) => ({ ...emote, id: 'global' + i }))
  const calls = mockCatalog(t, null, data)
  const warn = t.mock.method(console, 'warn', () => {})
  const fallback = await twitchCatalog({ offline: true })
  const catalog = await twitchCatalog()
  assert.deepEqual(catalog.slice(0, fallback.length), fallback)
  assert.equal(catalog.length, fallback.length + 12 + 4)
  assert.equal(catalog.filter((item) => item.animated && item.name === emote.name).length, 4)
  assert.equal(calls.mock.callCount(), 3)
  assert.equal(warn.mock.callCount(), 1)
  assert.match(warn.mock.calls[0].arguments[0], /channel/)
})
