// Exercise Three's real mip allocation, including an emote smaller than
// the CSS card. No Twitch account or live network connection is required.
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { twitchCatalog } from '../server/twitch.mjs'
import { shapes } from '../shared/baubles.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'
import { launchGraphics } from './graphics-browser.mjs'

const catalog = await twitchCatalog({ offline: true })
const duck = catalog.find((entry) => entry.name === 'wlgNyduck')
const party = catalog.find((entry) => entry.name === 'wlgParty' && entry.animated)
const app = createGameServer({ dbPath: ':memory:', extras: [duck, party], twitch: () => false })
const browser = await launchGraphics({ args: ['--mute-audio'] })
const { store } = app
const errors = []
const small = await readFile('public/art/hooks/round.webp')
const animation = await readFile('public/guide/1.gif')
const nativeFace = await readFile('public/arcade/present-duck.webp')
const capture = process.argv.includes('--capture')
const cdn = 'static-cdn.jtvnw.net'
const real = process.argv.includes('--live')
const responses = new Map()
const url = await start()

async function start() {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  return 'http://127.0.0.1:' + app.server.address().port
}

async function check(mobile) {
  const { id, token } = store.login().result
  store.reward(id, 5000)
  function buy(entry, shape) {
    const item =
      store.me(id).items.find((i) => i.key === entry.key && !i.shape) ||
      store.act(id, { type: 'buy', key: entry.key }).result
    const me = store.me(id)
    const { x, y } = arrange(me.items, me.height, item, growth(me)).suggest()
    store.act(id, { type: 'place', id: item.id, x, y, shape })
    store.act(id, { type: 'remove', id: item.id })
    return item.id
  }
  const ids = shapes.map((shape) => buy(duck, shape))
  const gif = buy(party, 'classic')
  store.act(id, { type: 'share', id: ids[0] })
  const copy = store.world().items.find((i) => i.authorId === id)
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 858 },
    isMobile: mobile,
    hasTouch: mobile,
    serviceWorkers: 'block',
  })
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (m) => {
    if (/GL_INVALID|WebGL: INVALID/.test(m.text())) errors.push(m.text())
  })
  await page.context().addCookies([{ url, name: 'wlgtree', value: token }])
  await page.addInitScript((id) => {
    localStorage.setItem('guide-' + id, '1')
    localStorage.setItem('lang', 'ru')
    localStorage.setItem('paradeMode', 'off')
    localStorage.setItem('valley-time', 'manual:0')
    if (window.ImageDecoder) {
      const { decode } = ImageDecoder.prototype
      window.decoded = 0
      ImageDecoder.prototype.decode = function (...args) {
        window.decoded++
        return decode.apply(this, args)
      }
    }
  }, id)
  let mode = 'ok'
  await page.route('**/*', async (route) => {
    const resource = new URL(route.request().url())
    if (resource.origin === url) return route.continue()
    if (resource.hostname !== cdn || mode === 'offline') return route.abort()
    const animated = resource.pathname.includes('/animated/')
    if (mode === 'still' && animated) return route.abort()
    // Routing disables Chromium's HTTP cache. Fetch each real emote only
    // once, including across both devices, and keep it solely in memory.
    if (real && mode === 'ok') {
      if (!responses.has(resource.href)) {
        responses.set(
          resource.href,
          route.fetch().then(async (response) => ({
            status: response.status(),
            headers: response.headers(),
            body: await response.body(),
          })),
        )
      }
      return route.fulfill(await responses.get(resource.href))
    }
    return route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': mode === 'nocors' ? 'https://example.test' : '*' },
      body: animated ? animation : mode === 'nocors' ? nativeFace : small,
      contentType: animated ? 'image/gif' : 'image/webp',
    })
  })
  const bag = page.locator('.modal-bag')
  const preview = page.locator('.paint-room [data-paint-preview]')
  const canvas = preview.locator(':scope > canvas')
  const face = preview.locator('.bauble-face')
  const back = () => bag.locator('.item-detail .textbtn').first().click()
  const shot = async (label) => {
    if (!capture) return
    await page.waitForTimeout(300)
    await page.locator('.shade .dialog').screenshot({
      path: 'work/emote-preview/' + (mobile ? 'mobile-' : 'desktop-') + label + '.png',
    })
  }
  async function ready() {
    await expect(preview).toHaveAttribute('data-render', mode === 'nocors' ? 'art' : '3d', {
      timeout: 10000,
    })
    const src = mode === 'offline' ? /snow.webp$/ : /jtvnw\.net/
    await expect(face).toHaveAttribute('src', src)
    await expect
      .poll(() => face.evaluate((img) => img.complete && img.naturalWidth > 0), { timeout: 12000 })
      .toBe(true)
    await preview.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    const width = await preview.evaluate((el) => el.clientWidth)
    if (mode === 'ok' && !mobile) expect(width).toBeGreaterThan(128)
    expect(await canvas.evaluate((el) => el.getContext('webgl2').getError())).toBe(0)
    if (mode === 'nocors') await expect(canvas).toBeHidden()
    else await expect(canvas).toBeVisible()
  }
  async function open(key) {
    await bag
      .locator('[data-item="' + key + '"]')
      .first()
      .click()
    await ready()
  }
  try {
    await page.goto(url)
    await page.locator('.shortcut.bag').click()
    for (const [index, key] of ids.entries()) {
      await open(key)
      await expect(preview.locator('.bauble-' + shapes[index])).toHaveCount(1)
      if (!index) await shot('bag')
      await canvas.press('Shift+ArrowRight')
      await expect(preview).toHaveAttribute('data-yaw', '90')
      await canvas.press('Home')
      await expect(preview).toHaveAttribute('data-yaw', '0')
      await back()
    }
    await open(gif)
    await expect(face).toHaveAttribute('data-animated', '')
    if (await page.evaluate(() => !!window.ImageDecoder)) {
      const frames = () => page.evaluate(() => window.decoded)
      await expect.poll(frames).toBeGreaterThan(2)
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { value: true, configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
      })
      const paused = await frames()
      await page.waitForTimeout(350)
      expect(await frames()).toBe(paused)
      await page.evaluate(() => {
        delete document.hidden
        document.dispatchEvent(new Event('visibilitychange'))
      })
      await expect.poll(frames).toBeGreaterThan(paused + 1)
    }
    await shot('party')
    await back()
    for (const failure of ['still', 'offline', 'nocors']) {
      mode = failure
      await open(failure === 'still' ? gif : ids[0])
      if (mode === 'still') await expect(face).toHaveAttribute('src', /\/static\//)
      if (mode === 'offline') await expect(page.locator('.emote-unavailable')).toBeVisible()
      if (mode === 'nocors') {
        await expect(face).toBeVisible()
        const frame = await preview.boundingBox()
        const art = await face.boundingBox()
        expect(art.width).toBeLessThan(frame.width * 0.6)
      }
      await shot(mode)
      mode = 'ok'
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      await expect(face).toHaveAttribute('crossorigin', 'anonymous')
      await ready()
      await expect(page.locator('.emote-unavailable')).toBeHidden()
      await back()
    }
    mode = 'nocors'
    for (const key of [...ids.slice(1), gif]) {
      await open(key)
      const ratio = await face.evaluate((img) => img.clientWidth / img.parentElement.clientWidth)
      expect(ratio).toBeLessThan(key === gif ? 0.53 : 0.48)
      await back()
    }
    mode = 'ok'
    await bag.locator('.close').click()
    await page.locator('.tree-tabs button').nth(1).click()
    await page.locator('.view .hanging[data-ornament="' + copy.id + '"]').click()
    await ready()
    await shot('shared')
    await page.locator('.modal-ornament .close').click()
    await page.locator('.market').click()
    await page.getByRole('button', { name: 'Игрушки', exact: true }).click()
    await page.locator('input[type=search]').fill('wlgNyduck')
    const card = page.locator('[data-buy="' + duck.key + '"]')
    await expect(card).toBeVisible()
    await expect
      .poll(() =>
        card
          .locator('img')
          .first()
          .evaluate((el) => el.naturalWidth),
      )
      .toBeGreaterThan(0)
    await card.click()
    await expect(page.locator('.reward.prize h3')).toContainText('wlgNyduck')
  } finally {
    await page.context().close()
  }
}

try {
  await check(false)
  await check(true)
  expect(errors).toEqual([])
  console.log(
    'Twitch previews: desktop + mobile, 7 shapes, GIF and static fallback, offline/CORS recovery, shared tree and shop.',
  )
} finally {
  await browser.close()
  await app.close()
}
