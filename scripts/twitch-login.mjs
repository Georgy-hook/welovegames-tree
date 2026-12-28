// After a production build: node scripts/twitch-login.mjs
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'

// OAuth needs a fixed callback before createGameServer installs the routes.
const host = '127.0.0.1'
const probe = createServer().listen(0, host)
await once(probe, 'listening')
const { port } = probe.address()
await new Promise((resolve) => probe.close(resolve))
const origin = 'http://' + host + ':' + port
const callback = origin + '/auth/twitch/callback'
const oauth = 'https://id.twitch.tv/oauth2/'
const avatar = 'https://static-cdn.jtvnw.net/qa.webp'
const user = { id: '12345', display_name: 'SnowFinch', profile_image_url: avatar }
Object.assign(process.env, {
  TWITCH_CLIENT_ID: 'qa-client',
  TWITCH_CLIENT_SECRET: 'qa-placeholder',
  TWITCH_REDIRECT_URI: callback,
  TWITCH_EMOTES: '0',
})
const calls = []
let scopes = []
globalThis.fetch = async (url, { body, headers }) => {
  calls.push(url)
  if (url === oauth + 'token' && body.get('code') === 'qa-code' && body.get('redirect_uri') === callback)
    return Response.json({ access_token: 'qa-access' })
  if (url === oauth + 'validate' && headers.Authorization === 'OAuth qa-access')
    return Response.json({ client_id: 'qa-client', user_id: user.id, scopes })
  if (url === 'https://api.twitch.tv/helix/users' && headers.Authorization === 'Bearer qa-access')
    return Response.json({ data: [user] })
  throw Error('Unexpected request')
}
const app = createGameServer({ dbPath: ':memory:' })
let browser
try {
  app.server.listen(port, host)
  await once(app.server, 'listening')
  browser = await launchGraphics({
    args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  const page = await browser.newPage({ locale: 'ru-RU', serviceWorkers: 'block' })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const photo = await readFile('dist/art/toy1.webp')
  // Only the mock provider and its images use HTTPS. Leave the local HTTP
  // game alone: navigation can cancel its pending model and image requests
  // before CDP processes a continueRequest. DNS remains disabled above.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] })
  cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
    const url = new URL(request.url)
    if (request.url === avatar || url.origin + url.pathname === oauth + 'authorize') {
      const image = request.url === avatar
      return cdp.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: image ? 'image/webp' : 'text/html' }],
        body: (image ? photo : Buffer.from('<title>QA Twitch</title>')).toString('base64'),
      })
    }
    await cdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
  })
  const profile = page.locator('.modal-profile')
  const signIn = profile.getByRole('link', { name: 'Войти через Twitch' })
  const feed = page.getByRole('button', { name: /Подкормить/ })
  const session = async () =>
    (await page.context().cookies(origin)).find((c) => c.name === 'wlgtree')?.value
  const current = async () => app.store.session(await session())
  async function ready() {
    await expect(page.locator('.avatar')).toBeVisible()
    await expect(page.locator('.offline')).toBeHidden()
    await expect(page).toHaveURL(origin + '/')
  }
  const states = new Set()
  async function authorize(result) {
    await page.locator('.avatar').click()
    await signIn.click()
    await expect(page).toHaveTitle('QA Twitch')
    const params = new URL(page.url()).searchParams
    assert.deepEqual([...params.keys()].sort(), [
      'client_id',
      'redirect_uri',
      'response_type',
      'scope',
      'state',
    ])
    assert.equal(params.get('scope'), '')
    assert.equal(params.get('client_id'), 'qa-client')
    assert.equal(params.get('response_type'), 'code')
    assert.equal(params.get('redirect_uri'), callback)
    const state = params.get('state')
    assert(state && !states.has(state))
    states.add(state)
    const redirect = callback + '?' + new URLSearchParams({ state, ...result })
    // Navigate from the provider origin to exercise SameSite cookie handling.
    await page.evaluate((href) => {
      location.assign(href)
    }, redirect)
    await page.waitForURL(origin + '/**', { waitUntil: 'commit' })
  }
  await page.goto(origin)
  await ready()
  const guest = await session()
  const id = await current()
  const before = app.store.me(id)
  await feed.click()
  await expect(feed.locator('strong')).toHaveText(String(before.food - 1))
  const tree = app.store.me(id)
  assert(tree.height > before.height && tree.items.length > 0)
  function checkTree() {
    const after = app.store.me(id)
    for (const key of ['height', 'seed', 'species', 'color', 'food', 'coins', 'items', 'contribution'])
      assert.deepEqual(after[key], tree[key])
  }
  async function rejected(message) {
    await expect(page.locator('.toast')).toHaveText(message)
    await expect(page.locator('.toast')).toBeVisible()
    await ready()
    assert.equal(await session(), guest)
    assert.equal(app.store.me(id).twitch, false)
    checkTree()
  }
  await authorize({ error: 'access_denied' })
  await rejected('Вход отменён')
  assert.deepEqual(calls, [])
  scopes = ['user:read:email']
  await authorize({ code: 'qa-code' })
  await rejected('Не удалось войти через Twitch')
  assert.deepEqual(calls.splice(0), [oauth + 'token', oauth + 'validate'])
  scopes = []
  async function login(first) {
    const old = await session()
    await authorize({ code: 'qa-code' })
    await ready()
    assert.equal(await current(), id)
    assert(!app.store.session(old))
    assert.deepEqual(calls.splice(0), [
      oauth + 'token',
      oauth + 'validate',
      'https://api.twitch.tv/helix/users',
    ])
    checkTree()
    if (first) await page.getByRole('button', { name: 'Пропустить' }).click()
    await page.locator('.avatar').click()
    await expect(signIn).toHaveCount(0)
    await expect(profile.getByRole('img', { name: 'Twitch привязан' })).toBeVisible()
    await expect(profile.getByText(user.display_name, { exact: true })).toBeVisible()
    await expect(profile.locator('input[autocomplete=nickname]')).toHaveValue(user.display_name)
    const img = profile.locator('.look-photo')
    await expect(img).toHaveAttribute('src', avatar)
    await expect.poll(() => img.evaluate((el) => el.complete && el.naturalWidth > 0)).toBe(true)
  }
  await login(true)
  const linked = await session()
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    profile.getByRole('button', { name: 'Выйти', exact: true }).click(),
  ])
  await ready()
  assert(!app.store.session(linked))
  const fresh = await current()
  assert(fresh && fresh !== id && !app.store.me(fresh).twitch)
  assert(!app.store.hasTwitchSession(user.id))
  await login(false)
  assert.deepEqual(errors, [])
  console.log(
    'Twitch login passed: cancellation, unexpected scopes, guest progress, avatar, logout, returning user',
  )
} finally {
  await browser?.close()
  await app.close()
}
