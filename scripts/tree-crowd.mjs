// A real room crosses the offscreen threshold. Verify interaction and recovery
// independently of the 300-client timing run, including rapid owner changes.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { joinSpectators } from './spectators.mjs'
import { createGameServer } from '../server/app.mjs'
import { launchGraphics } from './graphics-browser.mjs'
import { finishes, shapes } from '../shared/baubles.mjs'

const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const { store } = app
const browser = await launchGraphics({
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
const clients = []
try {
  const people = Array.from({ length: 150 }, () => store.login().result)
  const account = store.login().result
  const incoming = new Map()
  // Save two bursts of food to move filled branches without changing the
  // list of ornaments. The second burst arrives while a card has focus.
  for (const [index, { id }] of people.entries())
    for (let i = 0; i < (index < 50 ? 3 : 2); i++) store.act(id, { type: 'feed' })
  for (const [i, { id }] of people.entries()) {
    const item = store.act(id, { type: 'buy', key: 'toy' + (1 + (i % 6)) }).result
    store.act(id, {
      type: 'place',
      id: item.id,
      x: 0.5,
      y: 0.55,
      shape: shapes[i % shapes.length],
      finish: finishes[i % finishes.length],
    })
    if (i < 40) store.act(id, { type: 'share', id: item.id })
    else incoming.set(id, item.id)
  }
  let copies = store.world().items
  expect(copies).toHaveLength(40)
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'no-preference',
    serviceWorkers: 'block',
  })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await page.context().addCookies([{ url, name: 'wlgtree', value: account.token }])
  await page.addInitScript((origin) => {
    if (window !== window.top || location.origin !== origin) return
    localStorage.setItem('motion', 'on')
    localStorage.setItem('paradeMode', 'off')
    localStorage.setItem('snow-cover', '0')
  }, url)
  await page.goto(url + '/?stream=1')
  const view = page.locator('.view')
  const canvas = view.locator('.winter-fir canvas')
  const cards = view.locator('button.hanging')
  async function ready(threaded) {
    await expect(view).toHaveAttribute('data-view', 'world')
    await expect(view.locator('.winter-star')).toHaveAttribute('data-solid', 'community', {
      timeout: 15000,
    })
    await expect(view.locator('.hanging[data-solid][data-projected]')).toHaveCount(copies.length, {
      timeout: 15000,
    })
    await expect(view.locator('.winter-shoot')).toHaveCount(0)
    await expect(view.locator('.winter-fir')).toHaveAttribute('data-presents', 'solid')
    expect(await canvas.evaluate((c) => c.hasAttribute('data-worker'))).toBe(threaded)
    expect(
      await cards.evaluateAll((list) =>
        list.map((b) => [b.dataset.ornament, b.dataset.solid, b.dataset.finish]),
      ),
    ).toEqual(copies.map((i) => [i.id, i.shape, i.finish || 'original']))
  }
  await ready(false)
  const original = await canvas.elementHandle()
  await joinSpectators(url, people.slice(40), clients)
  // The GPU fits new hooks while buttons stay interactive. After the last
  // interpolation, every centre must agree with a clean render at this height.
  async function centers() {
    await page.waitForTimeout(730)
    return cards.evaluateAll((list) =>
      list.map((b) => {
        const r = b.getBoundingClientRect()
        return [r.left + r.width / 2, r.top + r.height / 2, r.width]
      }),
    )
  }
  async function sendGifts(from, to) {
    await Promise.all(
      clients.slice(from - 40, to - 40).map(async (client, i) => {
        const ack = await client.timeout(6000).emitWithAck('act', {
          type: 'share',
          id: incoming.get(people[from + i].id),
          requestId: 'gift-' + (from + i),
        })
        expect(ack.ok, ack.error).toBeTruthy()
      }),
    )
    copies = store.world().items
    expect(copies).toHaveLength(to)
  }
  async function feed(from) {
    await Promise.all(
      clients.slice(from - 40, from - 40 + 50).map(async (client, i) => {
        const ack = await client.timeout(6000).emitWithAck('act', {
          type: 'feed',
          requestId: 'refit-' + (from + i),
        })
        expect(ack.ok, ack.error).toBeTruthy()
      }),
    )
    await expect(page.locator('.growth.glass')).toHaveAttribute(
      'aria-label',
      new RegExp('Очки помощи общей ёлке ' + store.world().contribution + ' ·'),
    )
  }
  await sendGifts(40, 90)
  await ready(false)
  expect(await canvas.evaluate((current, prev) => current === prev, original)).toBe(true)
  await original.dispose()
  await switchTabs([0])
  await expect(view).toHaveAttribute('data-view', 'my')
  await switchTabs([1])
  await ready(true)
  await feed(50)
  await sendGifts(90, 150)
  await ready(true)
  await cards.nth(59).focus()
  // Rotate a burst of copies during a refit on the worker. A turn must
  // preserve the hit boxes and all already decoded texture layers.
  const turns = new Map()
  const keep = await cards.nth(59).elementHandle()
  await Promise.all([
    feed(100),
    ...clients.map(async (client, i) => {
      const copy = copies.find((item) => item.authorId === people[i + 40].id)
      const degree = i + 63
      turns.set(copy.id, degree)
      const watching = await client.timeout(5000).emitWithAck('turn:watch', 'world')
      expect(watching.ok).toBeTruthy()
      const answer = await client.timeout(5000).emitWithAck('turn:set', 'world', copy.id, degree)
      expect(answer.ok).toBeTruthy()
    }),
  ])
  async function checkTurns() {
    await expect
      .poll(async () => cards.evaluateAll((ns) => ns.map((n) => Number(n.dataset.turn ?? 0))))
      .toEqual(copies.map((item) => turns.get(item.id) ?? 0))
  }
  await checkTurns()
  expect(await cards.nth(59).evaluate((b, prev) => b === prev, keep)).toBe(true)
  await keep.dispose()
  // The held height can arrive 280 ms later and the growth wave itself
  // lasts 860 ms. Check focus both during and after that animation.
  await expect(cards.nth(59)).toBeFocused()
  await page.waitForTimeout(1000)
  const refitted = await centers()
  await expect(cards.nth(59)).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(cards.nth(60)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('.ornament-author')).toContainText(store.me(copies[60].authorId).name)
  await page.keyboard.press('Escape')
  await expect(page.locator('.ornament-author')).toHaveCount(0)
  async function tapAuthor() {
    const touch = await cards.evaluateAll((list) =>
      list
        .map((b, i) => {
          const r = b.getBoundingClientRect()
          const x = r.left + r.width / 2,
            y = r.top + r.height / 2
          if (b.contains(document.elementFromPoint(x, y))) return { x, y, i }
        })
        .filter(Boolean)
        .at(-1),
    )
    expect(touch).toBeTruthy()
    await page.touchscreen.tap(touch.x, touch.y)
    await expect(page.locator('.ornament-author')).toContainText(store.me(copies[touch.i].authorId).name)
    await page.keyboard.press('Escape')
    await expect(page.locator('.ornament-author')).toHaveCount(0)
  }
  await tapAuthor()
  const gift = view.locator('[data-present]').first()
  await gift.evaluate((b) => b.click())
  await expect(gift).toHaveAttribute('data-rocking', '')
  await expect(gift).not.toHaveAttribute('data-rocking', '', { timeout: 4000 })
  await cards.first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(cards.nth(1)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('.ornament-author')).toContainText(store.me(copies[1].authorId).name)
  await page.keyboard.press('Escape')
  await expect(page.locator('.ornament-author')).toHaveCount(0)
  async function switchTabs(indices) {
    await page.evaluate(async (list) => {
      const tabs = document.querySelectorAll('.tree-tabs button')
      for (const i of list) {
        tabs[i].click()
        await new Promise(requestAnimationFrame)
      }
    }, indices)
  }
  await switchTabs([0, 1, 0, 1, 0])
  await expect(view).toHaveAttribute('data-view', 'my')
  await expect(view.locator('.winter-star')).toHaveAttribute('data-solid', 'gold')
  await expect(cards).toHaveCount(0)
  await switchTabs([1])
  await ready(true)
  await checkTurns()
  const fresh = await centers()
  const delta = Math.max(...fresh.flatMap((row, i) => row.map((n, j) => Math.abs(n - refitted[i][j]))))
  expect(delta, 'displacement of a refitted button, in CSS pixels').toBeLessThan(0.5)
  await page.setViewportSize({ width: 1152, height: 720 })
  await expect
    // The backing buffer follows the displayed tree, including its
    // compositor scale. The layout box stays the same during a pinch.
    .poll(() =>
      canvas.evaluate((c) => {
        const height = c.getBoundingClientRect().height
        const target = Math.min(2048, Math.max(512, 1.2 * devicePixelRatio * height))
        return Math.abs(c.height - target)
      }),
    )
    .toBeLessThan(2)
  await ready(true)
  // Keep the worker's own canvas for a single visit to test a real WebGL
  // loss *after* transfer. No test hooks are exposed in the game bundle.
  const engine = /\/assets\/view-[\w-]+\.js$/
  await page.route(engine, async (route) => {
    const response = await route.fetch()
    const hook = `if (self.name === 'weloveyolki-fir') {
      self.addEventListener('message', ({data}) => {
        if (data.type === 'init') self.testCanvas = data.canvas
      })
    }\n`
    await route.fulfill({ contentType: 'application/javascript', body: hook + (await response.text()) })
  })
  await page.goto(url + '/?stream=1')
  await ready(true)
  const fir = page.workers().find((w) => engine.test(w.url()))
  expect(fir).toBeTruthy()
  await fir.evaluate(() => {
    const lose = self.testCanvas.getContext('webgl2').getExtension('WEBGL_lose_context')
    if (!lose) throw new Error('Cannot simulate context loss')
    setTimeout(() => lose.loseContext(), 50)
  })
  await expect(canvas).not.toHaveAttribute('data-worker', '')
  await ready(false)
  await expect.poll(() => page.workers().includes(fir)).toBe(false)
  await page.unroute(engine)
  // A transient loss shouldn't pin the game to the main thread forever.
  await switchTabs([0])
  await expect(view).toHaveAttribute('data-view', 'my')
  await expect(view.locator('.winter-star')).toHaveAttribute('data-solid', 'gold')
  await switchTabs([1])
  await ready(true)
  // Block the second renderer on purpose. The normal view must be mounted
  // on a fresh HTML canvas, preserving the same users and their buttons.
  await page.addInitScript(() => {
    if (window !== window.top) return
    // Older mobile GPUs can draw the glass but lack the extension that
    // combines multiple shapes. Keep hardware WebGL and deny only that path.
    const get = WebGL2RenderingContext.prototype.getExtension
    WebGL2RenderingContext.prototype.getExtension = function (name) {
      if (name === 'WEBGL_multi_draw' && this.canvas.closest?.('.winter-fir')) {
        this.canvas.dataset.testSerial = ''
        return null
      }
      return get.call(this, name)
    }
    const transfer = HTMLCanvasElement.prototype.transferControlToOffscreen
    HTMLCanvasElement.prototype.transferControlToOffscreen = function (...args) {
      if (this.closest('.winter-fir')) throw new DOMException('Unavailable', 'NotSupportedError')
      return transfer.apply(this, args)
    }
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(url + '/?stream=1')
  await ready(false)
  await expect(canvas).toHaveAttribute('data-test-serial', '')
  await tapAuthor()
  expect(errors).toEqual([])
  console.log(
    'Crowded tree passed: 40→90→150 authors, shapes and glass colours, 100 live feeds, 110 live turns, touch, gift, keyboard, rapid switches, rotation, worker context loss, local fallback without multi-draw. Max drift in CSS pixels:',
    delta,
  )
} finally {
  for (const client of clients) client.disconnect()
  await browser.close()
  await app.close()
}
