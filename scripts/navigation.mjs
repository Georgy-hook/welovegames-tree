// Browser navigation, recovery and multi-client checks on an isolated local server.
import { once } from 'node:events'
import { BAG_CAPACITY } from '../shared/limits.mjs'
import { webkit, expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'

const useWebkit = process.env.BROWSER === 'webkit'
const browser = await (useWebkit ? webkit.launch() : launchGraphics())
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
const broadcastPreview = '/arcade/weloveyolki-small.webp'
async function checkBroadcast(page, lang) {
  const card = page.locator('.modal-about .broadcast-card')
  await expect(card).toHaveAccessibleName(
    lang === 'ru' ? 'Заставка для эфира Настроить слои' : 'Stream intro Customize layers',
  )
  await expect(card).toHaveAttribute('href', `/broadcast.html?lang=${lang}#layers`)
  await expect(card).toHaveAttribute('target', '_blank')
  await expect(card).toHaveAttribute('rel', /\bnoopener\b/)
  const preview = card.locator('img')
  await expect(preview).toHaveAttribute('src', broadcastPreview)
  await card.scrollIntoViewIfNeeded()
  await expect.poll(() => preview.evaluate((img) => img.naturalWidth)).toBe(300)
  await card.focus()
  await expect(card).toBeFocused()
  await expect(card).toBeInViewport({ ratio: 0.99 })
  expect(
    await card.evaluate((link) => {
      const dialog = link.closest('.dialog')
      const rect = link.getBoundingClientRect()
      return (
        dialog.scrollWidth <= dialog.clientWidth + 1 &&
        rect.height >= 44 &&
        rect.height <= 100 &&
        link.scrollWidth <= link.clientWidth + 1 &&
        [...link.children].every((child) => {
          const box = child.getBoundingClientRect()
          return box.width > 0 && box.left >= rect.left && box.right <= rect.right
        })
      )
    }),
  ).toBe(true)
}
try {
  // Hold back the game bundle. The entry screen must be readable before
  // React starts, and a completed login must outlive the 12s header timeout.
  const firstPaint = await tab()
  await firstPaint.addInitScript(() => {
    localStorage.setItem('lang', 'en')
    localStorage.setItem('valley-time', 'manual:720')
    localStorage.setItem('motion', 'off')
    const timer = window.setTimeout
    window.setTimeout = (fn, delay, ...args) => timer(fn, delay === 12000 ? 800 : delay, ...args)
  })
  const gate = Promise.withResolvers()
  const firstRequests = []
  firstPaint.on('request', (req) => firstRequests.push(new URL(req.url()).pathname))
  await firstPaint.route('**/assets/index-*.js', async (route) => {
    await gate.promise
    await route.continue()
  })
  await firstPaint.goto(origin, { waitUntil: 'commit' })
  try {
    await expect(firstPaint.locator('.loading.day [role=status]')).toHaveText('Turning on the lights…')
    await expect(firstPaint.locator('html')).toHaveAttribute('data-motion', 'off')
    await firstPaint.waitForFunction(() => window.wlgSession?.response)
    await firstPaint.evaluate(() => window.wlgSession.response.then(() => true))
    await firstPaint.waitForTimeout(900)
    expect(await firstPaint.evaluate(() => window.wlgSession.controller.signal.aborted)).toBe(false)
  } finally {
    gate.resolve()
  }
  await ready(firstPaint)
  expect(firstRequests.filter((path) => path === '/api/session')).toHaveLength(1)
  expect(firstRequests.filter((path) => /\/valley\/(?:night|day-wide)/.test(path))).toHaveLength(0)
  await firstPaint.close()

  // Deliver JS before CSS. The isolated loading panel should paint and
  // stay legible in either theme, without a flash of unstyled controls.
  for (const [width, height, day] of [
    [320, 455, true],
    [1366, 768, false],
  ]) {
    const slowCSS = await tab()
    await slowCSS.setViewportSize({ width, height })
    await slowCSS.addInitScript((day) => {
      if (day) localStorage.setItem('lang', 'en')
      localStorage.setItem('valley-time', day ? 'manual:720' : 'manual:0')
    }, day)
    let requests = 0
    const styles = Promise.withResolvers()
    await slowCSS.route('**/assets/index-*.css', async (route) => {
      requests++
      await styles.promise
      await route.continue()
    })
    await slowCSS.goto(origin, { waitUntil: 'commit' })
    try {
      const first = slowCSS.locator('.loading[data-initial] .loading-panel')
      await expect(first).toHaveCSS('background-color', day ? 'rgb(245, 251, 255)' : 'rgb(23, 44, 82)')
      await expect(first.locator('[role=status]')).toHaveText(
        day ? 'Turning on the lights…' : 'Зажигаем гирлянды…',
      )
      if (!useWebkit)
        await slowCSS.waitForFunction(
          () => performance.getEntriesByName('first-contentful-paint').length > 0,
        )
      await slowCSS.waitForFunction(() =>
        performance
          .getEntriesByType('resource')
          .some((r) => r.initiatorType === 'script' && r.name.includes('/assets/index-')),
      )
      const box = await first.boundingBox()
      expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(1)
      expect(Math.abs(box.y + box.height / 2 - height / 2)).toBeLessThan(1)
      expect(Math.min(box.x, box.y)).toBeGreaterThan(0)
      await expect(slowCSS.locator('.avatar')).toHaveCount(0)
    } finally {
      styles.resolve()
    }
    await ready(slowCSS)
    if (!useWebkit) expect(requests).toBe(1)
    await slowCSS.close()
  }

  for (const failed of ['css', 'js', 'both']) {
    const missing = await tab()
    const english = failed === 'js'
    if (english) await missing.addInitScript(() => localStorage.setItem('lang', 'en'))
    let blocked = true
    await missing.route(/\/assets\/index-[^/]+\.(?:css|js)$/, (r) =>
      blocked &&
      (failed === 'both' ||
        r
          .request()
          .url()
          .endsWith('.' + failed))
        ? r.abort()
        : r.continue(),
    )
    await missing.goto(origin)
    const panel = missing.locator('.loading[data-initial]')
    await expect(panel.locator('[role=alert]')).toHaveText(
      english
        ? 'The game didn’t load. Check your connection.'
        : 'Игра не загрузилась. Проверьте подключение.',
    )
    await expect(missing.locator('.avatar')).toHaveCount(0)
    const retry = panel.getByRole('button')
    await expect(retry).toHaveText(english ? 'Try again' : 'Попробовать снова')
    expect((await retry.boundingBox()).height).toBeGreaterThanOrEqual(44)
    blocked = false
    await retry.tap()
    await ready(missing)
    await missing.close()
  }

  // A slow entry can still finish. A real error before DOMContentLoaded
  // should take precedence without creating a second retry control.
  for (const failCSS of [true, false]) {
    const held = await tab()
    await held.addInitScript(() => {
      const timer = window.setTimeout
      window.setTimeout = (fn, delay, ...args) => timer(fn, delay === 25000 ? 300 : delay, ...args)
    })
    const code = Promise.withResolvers()
    await held.route('**/assets/index-*.js', async (r) => {
      await code.promise
      await r.continue()
    })
    if (failCSS) await held.route('**/assets/index-*.css', (r) => r.abort())
    await held.goto(origin, { waitUntil: 'commit' })
    try {
      const panel = held.locator('.loading[data-initial]')
      if (failCSS) await expect(panel.locator('[role=alert]')).toBeVisible()
      else await expect(panel.locator('[role=status]')).toContainText('Загрузка затянулась')
      await expect(panel.getByRole('button')).toHaveCount(1)
      expect(await held.evaluate(() => document.readyState)).not.toBe('complete')
    } finally {
      code.resolve()
    }
    if (failCSS) {
      await held.waitForLoadState('load')
      await expect(held.locator('.avatar')).toHaveCount(0)
    } else {
      await ready(held)
      await expect(held.locator('.loading[data-initial]')).toHaveCount(0)
    }
    await held.close()
  }

  // A bad module can return HTTP 200 yet throw while executing.
  const broken = await tab()
  await broken.route(
    '**/assets/index-*.js',
    (r) =>
      r.fulfill({
        status: 200,
        contentType: 'text/javascript',
        body: 'throw new Error("test entry exception")',
      }),
    { times: 1 },
  )
  const exception = broken.waitForEvent('pageerror')
  await broken.goto(origin)
  expect((await exception).message).toContain('test entry exception')
  expect(errors.length).toBe(1)
  expect(errors.pop()).toContain('test entry exception')
  await expect(broken.locator('.loading[data-initial] [role=alert]')).toBeVisible()
  await broken.locator('.loading[data-initial] button').tap()
  await ready(broken)
  await broken.close()

  const loadingSwap = await tab()
  await loadingSwap.addInitScript(() => localStorage.setItem('valley-time', 'manual:0'))
  const village = Promise.withResolvers()
  const login = Promise.withResolvers()
  await loadingSwap.route('**/valley/night.webp', async (r) => {
    await village.promise
    await r.continue()
  })
  await loadingSwap.route('**/api/session*', async (r) => {
    await login.promise
    await r.continue()
  })
  await loadingSwap.goto(origin, { waitUntil: 'domcontentloaded' })
  try {
    await loadingSwap.waitForFunction(
      () => !window.wlgSession && document.querySelector('.game.loading'),
    )
    await expect(loadingSwap.locator('.game.loading')).toHaveCSS('background-image', 'none')
    village.resolve()
    await expect(loadingSwap.locator('.game.loading')).toHaveCSS('background-image', /night\.webp/)
  } finally {
    village.resolve()
    login.resolve()
  }
  await ready(loadingSwap)
  await loadingSwap.close()

  // The tree is interactive before its panorama arrives. A late night image
  // must not expose a half-loaded day panorama after a theme switch.
  const slowSky = await tab()
  // Block the 3D set so this scenario genuinely exercises fallback recovery.
  await slowSky.route('**/valley/*.glb*', (r) => r.abort())
  await slowSky.addInitScript(() => localStorage.setItem('valley-time', 'manual:0'))
  const night = Promise.withResolvers()
  const day = Promise.withResolvers()
  await slowSky.route('**/valley/night.webp', async (r) => {
    await night.promise
    await r.continue()
  })
  await slowSky.route('**/valley/day.webp', async (r) => {
    await day.promise
    await r.continue()
  })
  await slowSky.goto(origin, { waitUntil: 'domcontentloaded' })
  try {
    await ready(slowSky)
    const surface = slowSky.locator('main.game')
    const panorama = surface.locator(':scope > .village')
    await expect(panorama).toHaveCSS('background-image', 'none')
    await slowSky.locator('.square').tap()
    await slowSky.locator('.menu-preferences .switch:first-child button:last-child').tap()
    await expect(surface).toHaveClass(/day/)
    night.resolve()
    await slowSky.waitForFunction(
      () => !!document.documentElement.style.getPropertyValue('--village-night'),
    )
    await expect(panorama).toHaveCSS('background-image', 'none')
    await expect(surface).toHaveCSS('background-color', 'rgb(206, 240, 255)')
    await slowSky.setViewportSize({ width: 640, height: 360 })
    await expect(panorama).toHaveCSS('background-image', /day-wide\.webp/)
    day.resolve()
    await slowSky.waitForFunction(
      () => !!document.documentElement.style.getPropertyValue('--village-day'),
    )
    await expect(panorama).toHaveCSS('background-image', /day-wide\.webp/)
    await slowSky.setViewportSize({ width: 320, height: 480 })
    await expect(panorama).toHaveCSS('background-image', /day\.webp/)
  } finally {
    night.resolve()
    day.resolve()
    await slowSky.close()
  }

  // Reopen the transport but keep the authoritative state in flight. All
  // six games must remain disabled until the session confirms it.
  const lobby = await tab()
  let disconnect, releaseState
  await lobby.routeWebSocket(/socket\.io/, (client) => {
    const server = client.connectToServer()
    if (!disconnect) {
      disconnect = () => client.close()
      return
    }
    server.onMessage((packet) => {
      if (typeof packet === 'string' && packet.startsWith('42["state",'))
        releaseState = () => client.send(packet)
      else client.send(packet)
    })
  })
  await lobby.goto(origin)
  await ready(lobby)
  await lobby.locator('.shortcut.games').tap()
  await expect(lobby.locator('.wg-choice:enabled')).toHaveCount(6)
  await disconnect()
  await expect.poll(() => !!releaseState).toBe(true)
  await expect(lobby.locator('.wg-lobby-footer .wg-network[role=status]')).toBeVisible()
  await expect(lobby.locator('.wg-trophies')).toBeInViewport({ ratio: 0.99 })
  await expect(lobby.locator('.offline')).toHaveCount(0)
  await expect(lobby.locator('.wg-choice:disabled')).toHaveCount(6)
  releaseState()
  await expect(lobby.locator('.wg-choice:enabled')).toHaveCount(6)
  await expect(lobby.locator('.wg-lobby-footer .wg-wallet')).toBeVisible()
  await expect(lobby.locator('.wg-network')).toHaveCount(0)
  await lobby.close()

  const missingArt = await tab()
  await missingArt.route(/\/hud\/(?:green|blue|bubble)\.webp$/, (r) => r.abort())
  await missingArt.goto(origin)
  await ready(missingArt)
  const visibleButtons = await missingArt
    .locator('.actions .gamebtn')
    .evaluateAll((nodes) => nodes.map((button) => getComputedStyle(button).backgroundColor))
  expect(visibleButtons).toEqual(['rgb(17, 114, 77)', 'rgb(41, 83, 181)'])
  await missingArt.unroute(/\/hud\/(?:green|blue|bubble)\.webp$/)
  // No network change. A temporary response failure should recover by itself.
  await expect(missingArt.locator('.actions .emerald')).toHaveCSS('background-image', /green\.webp/)
  await missingArt.close()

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
  const introRequests = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if ([broadcastPreview, '/arcade/weloveyolki.jpg', '/broadcast.html'].includes(path))
      introRequests.push(path)
  })
  await page.goto(origin + '/?tree=bad-name&tag=winter')
  await ready(page)
  await expect(find('.toast')).toContainText('повреждена')
  await expect(page).toHaveURL(origin + '/?tag=winter')
  await tap('.square')
  expect(introRequests).toEqual([])
  await page.getByRole('button', { name: 'Правила и приватность', exact: true }).tap()
  await page.setViewportSize({ width: 280, height: 480 })
  await checkBroadcast(page, 'ru')
  await page.setViewportSize({ width: 320, height: 480 })
  await tap('.modal-about .textbtn')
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
  await checkBroadcast(page, 'en')
  expect(introRequests).toContain(broadcastPreview)
  expect(introRequests.every((path) => path === broadcastPreview)).toBe(true)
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
  // A generated nickname can itself contain "120". Only the height field
  // with its unit proves the visitor actually received a new snapshot.
  const heightLabel = visitor.locator('.growth')
  await expect(heightLabel).toHaveAttribute('aria-label', new RegExp(' · ' + height + ' (см|cm) · '))
  const feed = await neighbor.timeout(3000).emitWithAck('act', { type: 'feed' })
  expect(feed.ok).toBe(true)
  await expect(heightLabel).toHaveAttribute(
    'aria-label',
    new RegExp(' · ' + (height + 10) + ' (см|cm) · '),
  )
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
