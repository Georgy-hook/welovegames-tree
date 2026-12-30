import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import { missingTwitchSettings, setupTwitch, twitchCatalog } from '../server/twitch.mjs'

const http = globalThis.fetch
const redirect = 'https://trees.example/auth/twitch/callback'

function configure(t) {
  const values = {
    TWITCH_CLIENT_ID: 'game',
    TWITCH_CLIENT_SECRET: 'secret',
    TWITCH_REDIRECT_URI: redirect,
    TWITCH_EMOTES: '1',
  }
  for (const [key, value] of Object.entries(values)) {
    const original = process.env[key]
    process.env[key] = value
    t.after(() => {
      if (original === undefined) delete process.env[key]
      else process.env[key] = original
    })
  }
}

test('setup diagnostics identify missing credentials by name without exposing values', (t) => {
  configure(t)
  assert.deepEqual(missingTwitchSettings(), [])
  delete process.env.TWITCH_CLIENT_ID
  process.env.TWITCH_CLIENT_SECRET = '   '
  assert.deepEqual(missingTwitchSettings(), ['TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET'])
  process.env.TWITCH_REDIRECT_URI = 'https://trees.example/'
  assert.ok(missingTwitchSettings().includes('TWITCH_REDIRECT_URI'))
})

async function start(t, callbacks = {}, view = '') {
  configure(t)
  const app = express()
  const users = []
  assert.equal(
    setupTwitch(app, {
      login(req, res, user) {
        users.push(user)
        res.cookie('session', 'local')
      },
      ...callbacks,
    }),
    true,
  )
  const srv = app.listen(0, '127.0.0.1')
  await once(srv, 'listening')
  t.after(() => srv.close())
  const get = (path, cookie = '') =>
    http('http://127.0.0.1:' + srv.address().port + path, { redirect: 'manual', headers: { cookie } })
  const begin = await get('/auth/twitch' + view)
  const target = new URL(begin.headers.get('location'))
  assert.equal(target.origin + target.pathname, 'https://id.twitch.tv/oauth2/authorize')
  assert.equal(target.searchParams.get('redirect_uri'), redirect)
  assert.equal(target.searchParams.get('scope'), '')
  assert.ok(!target.href.includes('secret'))
  const header = begin.headers.get('set-cookie')
  assert.match(header, /HttpOnly; Secure; SameSite=Lax/)
  const cookie = header.split(';')[0]
  const state = target.searchParams.get('state')
  const callback = (params = 'code=test', browser = cookie) =>
    get('/auth/twitch/callback?state=' + state + '&' + params, browser)
  return { callback, users }
}

test('disabled without credentials or with unsafe callback', (t) => {
  configure(t)
  for (const bad of ['http://example.org/auth/twitch/callback', redirect + '?redirect=/', 'bad']) {
    process.env.TWITCH_REDIRECT_URI = bad
    assert.equal(setupTwitch(express(), {}), false)
  }
  process.env.TWITCH_REDIRECT_URI = redirect
  delete process.env.TWITCH_CLIENT_SECRET
  assert.equal(setupTwitch(express(), {}), false)
})

test('login binds state to one browser, consumes it once and exposes only public fields', async (t) => {
  const { callback, users } = await start(t)
  const calls = t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/token')) return Response.json({ access_token: 'access', refresh_token: 'unused' })
    if (url.endsWith('/validate')) return Response.json({ client_id: 'game', user_id: '42', scopes: [] })
    return Response.json({
      data: [
        {
          id: '42',
          display_name: 'Fox',
          profile_image_url: 'https://static-cdn.jtvnw.net/avatar.png',
          email: 'private',
        },
      ],
    })
  })
  assert.equal((await callback('code=test', '')).headers.get('location'), '/?twitch=error')
  assert.equal(calls.mock.callCount(), 0)
  const res = await callback()
  assert.equal(res.headers.get('location'), '/')
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer')
  assert.match(res.headers.get('set-cookie'), /session=local/)
  assert.equal((await callback()).headers.get('location'), '/?twitch=error')
  assert.deepEqual(users, [{ id: '42', name: 'Fox', avatar: 'https://static-cdn.jtvnw.net/avatar.png' }])
  const [exchange, validation, profile] = calls.mock.calls.map((c) => c.arguments)
  assert.equal(calls.mock.callCount(), 3)
  assert.equal(exchange[0], 'https://id.twitch.tv/oauth2/token')
  assert.equal(exchange[1].body.get('client_secret'), 'secret')
  assert.equal(validation[1].headers.Authorization, 'OAuth access')
  assert.equal(profile[0], 'https://api.twitch.tv/helix/users')
  assert.equal(profile[1].headers.Authorization, 'Bearer access')
})

test('denial consumes state and duplicate codes never reach Twitch', async (t) => {
  const { callback, users } = await start(t)
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.error())
  assert.equal((await callback('error=access_denied')).headers.get('location'), '/?twitch=cancelled')
  assert.equal((await callback()).headers.get('location'), '/?twitch=error')
  const second = await start(t)
  assert.equal((await second.callback('code=a&code=b')).headers.get('location'), '/?twitch=error')
  assert.equal(calls.mock.callCount(), 0)
  assert.deepEqual(users, [])
})

test('mismatched token owner cannot sign in', async (t) => {
  const { callback, users } = await start(t)
  t.mock.method(globalThis, 'fetch', async (url) =>
    Response.json(
      url.endsWith('/token') ? { access_token: 'access' } : { client_id: 'another-game', user_id: '42' },
    ),
  )
  assert.equal((await callback()).headers.get('location'), '/?twitch=error')
  assert.deepEqual(users, [])
})

test('OAuth restores only local tree views and never sends them to Twitch', async (t) => {
  const id = '0177eeb5-e95c-40ee-b410-c48bd2d958bd'
  const stream = await start(t, {}, '?stream=1&next=https://example.com')
  const visit = await start(t, {}, '?tree=' + id)
  const invalid = await start(t, {}, '?tree=//example.com&stream=2')
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/token')) return Response.json({ access_token: 'access' })
    if (url.endsWith('/validate')) return Response.json({ client_id: 'game', user_id: '42', scopes: [] })
    return Response.json({ data: [{ id: '42', display_name: 'Fox' }] })
  })
  assert.equal((await stream.callback()).headers.get('location'), '/?stream=1')
  assert.equal(
    (await visit.callback('error=access_denied')).headers.get('location'),
    '/?tree=' + id + '&twitch=cancelled',
  )
  assert.equal((await invalid.callback()).headers.get('location'), '/')
})

test('catalog survives API failure and respects disabled mode', async (t) => {
  configure(t)
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.error())
  const fallback = await twitchCatalog()
  delete process.env.TWITCH_CLIENT_ID
  assert.deepEqual(await twitchCatalog(), fallback)
  assert.equal(fallback.filter((x) => !x.animated && x.name.startsWith('wlg')).length, 17)
  assert.ok(fallback.some((x) => x.name === 'Kappa'))
  process.env.TWITCH_EMOTES = '0'
  assert.deepEqual(await twitchCatalog(), [])
  assert.equal(calls.mock.callCount(), 1)
})

test('channel and global requests fail independently, only valid static IDs are added', async (t) => {
  configure(t)
  const calls = t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/token')) return Response.json({ access_token: 'app' })
    if (url.endsWith('/global')) return Response.error()
    return Response.json({
      data: ['25', '123', '../unsafe'].map((id) => ({
        name: 'wlgExample',
        id,
        format: ['static'],
      })),
    })
  })
  const catalog = await twitchCatalog()
  assert.equal(calls.mock.calls[0].arguments[1].body.get('grant_type'), 'client_credentials')
  assert.equal(
    calls.mock.calls[1].arguments[0],
    'https://api.twitch.tv/helix/chat/emotes?broadcaster_id=30814134',
  )
  assert.equal(calls.mock.calls[2].arguments[0], 'https://api.twitch.tv/helix/chat/emotes/global')
  assert.deepEqual(
    catalog.filter((x) => x.name === 'wlgExample').map((x) => x.image),
    ['https://static-cdn.jtvnw.net/emoticons/v2/123/static/light/3.0'],
  )
})

test('revocation logs out the Twitch account at the next validation', async (t) => {
  const loggedOut = []
  const { callback } = await start(t, { logoutTwitch: (id) => loggedOut.push(id) })
  let recheck
  const realTimer = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (fn, delay, ...args) => {
    if (delay !== 55 * 60_000) return realTimer(fn, delay, ...args)
    recheck = fn
    return { unref() {} }
  })
  let revoked = false
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (revoked) return new Response(null, { status: 401 })
    if (url.endsWith('/token')) return Response.json({ access_token: 'access' })
    if (url.endsWith('/validate')) return Response.json({ client_id: 'game', user_id: '42', scopes: [] })
    return Response.json({ data: [{ id: '42', display_name: 'Fox' }] })
  })
  assert.equal((await callback()).headers.get('location'), '/')
  await recheck()
  assert.deepEqual(loggedOut, [])
  revoked = true
  await recheck()
  assert.deepEqual(loggedOut, ['42'])
})

test('animated variants have higher rarity, distinct keys and a static alternative', async (t) => {
  configure(t)
  delete process.env.TWITCH_CLIENT_ID
  const catalog = await twitchCatalog()
  const animated = catalog.filter((x) => x.animated)
  assert.equal(animated.filter((x) => x.name.startsWith('wlg')).length, 7)
  assert.equal(animated.length, 9)
  assert.equal(new Set(catalog.map((x) => x.key)).size, catalog.length)
  for (const item of animated) {
    const still = catalog.find((x) => x.key === item.key.replace('twitch_anim_', 'twitch_'))
    assert.equal(still.name, item.name)
    assert.equal(still.image, item.staticImage)
    assert.equal(item.image, still.image.replace('/static/', '/animated/'))
    assert.ok(['common', 'rare'].includes(still.rarity))
    assert.ok(['epic', 'legendary'].includes(item.rarity))
    assert.ok(item.price > still.price)
  }
})

test('Helix honors explicit format support, updates cached IDs and limits GIFs', async (t) => {
  configure(t)
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/token')) return Response.json({ access_token: 'app' })
    const format = ['static', 'animated']
    if (url.endsWith('/global'))
      return Response.json({
        data: [
          { id: '25', name: 'Kappa', format },
          { id: '26', name: 'NoStill', format: ['animated'] },
          { id: '27', name: 'BadFormat', format: 'static animated' },
        ],
      })
    const data = Array.from({ length: 40 }, (_, i) => ({
      id: String(100 + i),
      name: 'wlg' + i,
      format: i < 30 ? ['static'] : format,
    }))
    return Response.json({ data })
  })
  const catalog = await twitchCatalog()
  assert.equal(catalog.filter((x) => x.animated).length, 9 + 8 + 1)
  assert.equal(catalog.filter((x) => x.name === 'Kappa').length, 2)
  assert.equal(catalog.filter((x) => ['NoStill', 'BadFormat'].includes(x.name)).length, 0)
  assert.equal(new Set(catalog.map((x) => x.key)).size, catalog.length)
})
test('OAuth rejects guest changes before and during the callback', async (t) => {
  let current = 'guest'
  const first = await start(t, { sessionId: () => current })
  const second = await start(t, { sessionId: () => current })
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/token')) return Response.json({ access_token: 'access' })
    if (url.endsWith('/validate')) return Response.json({ client_id: 'game', user_id: '42', scopes: [] })
    current = 'another'
    return Response.json({ data: [{ id: '42', display_name: 'Fox' }] })
  })
  current = 'other'
  assert.equal((await first.callback()).headers.get('location'), '/?twitch=error')
  assert.equal(fetch.mock.callCount(), 0)
  current = 'guest'
  assert.equal((await second.callback()).headers.get('location'), '/?twitch=error')
  assert.equal(fetch.mock.callCount(), 3)
  assert.deepEqual(second.users, [])
})

test('offline startup catalog keeps bundled emotes without fetching or overriding opt-out', async (t) => {
  configure(t)
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.error())
  const entries = await twitchCatalog({ offline: true })
  assert.ok(entries.some((c) => c.name.startsWith('wlg')))
  process.env.TWITCH_EMOTES = '0'
  assert.deepEqual(await twitchCatalog({ offline: true }), [])
  assert.equal(fetch.mock.callCount(), 0)
})
