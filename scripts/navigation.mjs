// Browser navigation, recovery and multi-client checks on an isolated local server.
import { once } from 'node:events'
import { BAG_CAPACITY } from '../shared/limits.mjs'
import { chromium, webkit, expect } from '@playwright/test'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'

const useWebkit = process.env.BROWSER === 'webkit'
const browser = await (useWebkit ? webkit : chromium).launch(
  useWebkit ? {} : { args: ['--enable-unsafe-swiftshader'] },
)
const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const origin = 'http://127.0.0.1:' + app.server.address().port
const clients = []
const errors = []
async function client(token) {
  const socket = io(origin, {
    extraHeaders: { Cookie: 'wlgtree=' + token },
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
  })
  clients.push(socket)
  await Promise.race([
    once(socket, 'connect'),
    once(socket, 'connect_error').then(([err]) => {
      throw err
    }),
  ])
  return socket
}
async function tab() {
  const page = await browser.newPage({
    viewport: { width: 320, height: 480 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.route('**/*', (r) =>
    new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
  )
  return page
}
async function ready(page) {
  await expect(page.locator('.avatar')).toBeVisible()
  await expect(page.locator('.offline')).toHaveCount(0)
}
try {
  const page = await tab()
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Denied')
      },
    })
  })
  const find = (s) => page.locator(s)
  const tap = (s) => find(s).first().tap()
  await page.goto(origin + '/?tree=bad-name&tag=winter')
  await ready(page)
  await expect(find('.toast')).toContainText('повреждена')
  await expect(page).toHaveURL(origin + '/?tag=winter')
  await tap('.square')
  await tap('button[lang=en]')
  await tap('.menu-preferences .switch:first-child button:last-child')
  await expect(find('main')).toHaveClass(/day/)
  await expect(find('html')).toHaveAttribute('lang', 'en')
  await tap('.share-tree')
  const url = await find('.share-feedback input').inputValue()
  expect(url.startsWith(origin + '/?tree=')).toBeTruthy()
  expect(await find('.share-feedback input').evaluate((n) => n.selectionEnd - n.selectionStart)).toBe(
    url.length,
  )
  await page.getByRole('button', { name: 'Rules and privacy', exact: true }).tap()
  await expect(find('.modal-about')).toBeVisible()
  await page.goBack({ waitUntil: 'commit' })
  await expect(find('.shade')).toHaveCount(0)
  await expect(page).toHaveURL(origin + '/?tag=winter')
  const length = () => page.evaluate(() => history.length)
  const initial = await length()
  for (let i = 0; i < 3; i++) {
    await tap('.market')
    await tap('.close')
    await expect.poll(() => page.evaluate(() => !!history.state?.wlgOverlay)).toBe(false)
  }
  expect(await length()).toBe(initial)
  await tap('.shortcut.bag')
  await tap('.product-card')
  await page.getByRole('button', { name: 'Hang on tree' }).tap()
  await expect(find('.view')).toHaveAttribute('data-placing', 'true')
  await page.goBack({ waitUntil: 'commit' })
  await expect(find('.view')).not.toHaveAttribute('data-placing', 'true')
  await expect(find('.actions')).toBeVisible()
  await page.close()
  console.log('Back, closed storage, sharing and invalid links passed')
  const friend = app.store.login().result
  const other = app.store.login().result
  const neighbor = await client(friend.token)
  const visitor = await tab()
  const visitLink = origin + '/?tree=' + friend.id
  let requests = 0
  visitor.on('request', (req) => {
    if (req.url().includes('/api/tree/')) requests++
  })
  await visitor.goto(visitLink)
  await ready(visitor)
  await expect(visitor.locator('.view')).toHaveAttribute('data-view', friend.id)
  const height = app.store.me(friend.id).height
  const feed = await neighbor.timeout(3000).emitWithAck('act', { type: 'feed' })
  expect(feed.ok).toBe(true)
  await expect(visitor.locator('.growth')).toContainText(String(height + 10))
  expect(requests).toBeGreaterThanOrEqual(2)
  await visitor.locator('.actions .emerald').tap()
  await expect(visitor.locator('.view')).toHaveAttribute('data-view', 'my')
  await expect(visitor).toHaveURL(origin + '/')
  await visitor.reload()
  await ready(visitor)
  await expect(visitor.locator('.view')).toHaveAttribute('data-view', 'my')
  // Hold a real response until the player has left the screen that requested it.
  async function delayTree() {
    const gate = Promise.withResolvers()
    await visitor.route(
      '**/api/tree/' + friend.id,
      async (route) => {
        const response = await route.fetch()
        await gate.promise
        await route.fulfill({ response })
      },
      { times: 1 },
    )
    return gate.resolve
  }
  const view = visitor.locator('.view')
  for (const [tab, key] of [
    [0, 'my'],
    [1, 'world'],
  ]) {
    const release = await delayTree()
    await visitor.goto(visitLink + '&tag=winter#test')
    await ready(visitor)
    await expect(visitor.locator('.toast')).toContainText('Открываем ёлку')
    await visitor.locator('.tree-tabs button').nth(tab).tap()
    release()
    await expect(visitor).toHaveURL(origin + '/?tag=winter#test')
    await expect(view).toHaveAttribute('data-view', key)
  }
  await visitor.reload()
  await ready(visitor)
  await expect(view).toHaveAttribute('data-view', 'my')
  const release = await delayTree()
  await visitor.locator('.shortcut.social').tap()
  const profile = (id) => visitor.locator('.soc-row[data-player="' + id + '"]').tap()
  const visit = visitor.getByRole('button', { name: 'Посмотреть ёлку', exact: true })
  await profile(friend.id)
  await visit.tap()
  await expect(visitor.locator('.toast')).toContainText('Открываем ёлку')
  await visitor.locator('.social > .soc-link').tap()
  await profile(other.id)
  await expect(visitor.locator('.toast')).toHaveCount(0)
  release()
  await visit.tap()
  await expect(view).toHaveAttribute('data-view', other.id)
  await expect(visitor).toHaveURL(origin + '/?tag=winter&tree=' + other.id + '#test')
  await visitor.close()
  console.log('Live tree updates and returning from a link passed')
  // Drop only the response to a paid operation, after SQLite has committed.
  const buyer = await tab()
  const requestsSent = []
  let missing
  await buyer.routeWebSocket(/socket\.io/, (client) => {
    const server = client.connectToServer()
    client.onMessage((msg) => {
      const match = /^42(\d+)\["act",(.+)\]$/.exec(msg)
      if (match) {
        const payload = JSON.parse(match[2])
        if (payload.type === 'buy') {
          if (!requestsSent.length) missing = match[1]
          requestsSent.push(payload)
        }
      }
      server.send(msg)
    })
    server.onMessage((msg) => {
      if (!missing || !msg.startsWith('43' + missing + '[')) client.send(msg)
    })
  })
  await buyer.goto(origin)
  await ready(buyer)
  const account = async () =>
    (await (await buyer.request.post(origin + '/api/session', { headers: { Origin: origin } })).json())
      .me
  const before = await account()
  await buyer.locator('.market').tap()
  await buyer.locator('[data-buy=food]').tap()
  await expect(buyer.locator('.toast')).toContainText('+1', { timeout: 11000 })
  const after = await account()
  expect(requestsSent).toHaveLength(2)
  expect(requestsSent[1]).toEqual(requestsSent[0])
  expect(after.coins).toBe(before.coins - 25)
  expect(after.food).toBe(before.food + 1)
  await buyer.close()
  console.log('Retry after a lost payment response charged exactly once')
  // A full bag must not consume the gift or start its one-hour timer.
  const full = app.store.login().result
  const atStart = app.store.me(full.id)
  app.store.reward(full.id, 50000)
  for (let i = atStart.items.length; i < BAG_CAPACITY; i++)
    app.store.act(full.id, { type: 'buy', key: 'toy4' })
  const collector = await tab()
  await collector.context().addCookies([{ url: origin, name: 'wlgtree', value: full.token }])
  await collector.goto(origin)
  await ready(collector)
  await collector.locator('.hourly').tap()
  await expect(collector.locator('.modal-bag')).toBeVisible()
  await expect(collector.locator('.toast')).toContainText('Рюкзак полон')
  expect(app.store.me(full.id).giftAt).toBe(atStart.giftAt)
  await collector.close()
  console.log('Full bag preserves the hourly gift')
  const limited = await tab()
  const denied = '**/api/session*'
  await limited.route(denied, (r) => r.fulfill({ status: 429, json: { error: 'RATE' } }), { times: 1 })
  await limited.goto(origin)
  await expect(limited.getByRole('alert')).toContainText('много входов')
  await limited.locator('.loading-panel button').tap()
  await ready(limited)
  await limited.close()
  const user = app.store.login().result
  const tabs = await Promise.all(Array.from({ length: 8 }, () => client(user.token)))
  const extra = await tab()
  await extra.context().addCookies([{ url: origin, name: 'wlgtree', value: user.token }])
  await extra.goto(origin)
  await expect(extra.locator('button.offline')).toContainText('8 вкладок')
  tabs[0].disconnect()
  await extra.locator('.square').tap()
  await extra.locator('.offline').tap()
  await ready(extra)
  await expect(extra.locator('.modal-menu')).toBeVisible()
  await extra.locator('.close').tap()
  const response = await extra.request.post(origin + '/api/logout', { headers: { Origin: origin } })
  expect(response.ok()).toBeTruthy()
  await expect(extra.locator('button.offline')).toContainText('Сеанс завершён')
  await extra.locator('.offline').tap()
  await ready(extra)
  expect(errors).toEqual([])
  console.log('Rate limits, tab limits, session expiration and reconnect passed')
} finally {
  for (const socket of clients) socket.disconnect()
  await browser.close()
  await app.close()
}
