// Launch against a build in ./dist with an isolated account and the real browser renderers.
import { once } from 'node:events'
import { chromium, expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { scenes } from '../src/parade/catalog.js'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--mute-audio'] })
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const issues = []
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const { store } = app
  const { id, token } = store.login().result
  store.reward(id, 2860)
  for (let i = 0; i < 32; i++) {
    if (i >= 3) store.act(id, { type: 'buy', key: 'food' })
    store.act(id, { type: 'feed' })
  }
  // Both entrances have a real ornament within reach, even on a narrow tree.
  for (const x of [0.32, 0.68]) {
    const item = store.act(id, { type: 'buy', key: 'toy1' }).result
    store.act(id, { type: 'place', id: item.id, x, y: 0.77, shape: 'round' })
  }
  const inventory = store.me(id).items
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'no-preference',
  })
  page.on('pageerror', (err) => issues.push(err.message))
  page.setDefaultTimeout(6000)
  await page.context().addCookies([{ name: 'wlgtree', value: token, url }])
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  const find = (selector) => page.locator(selector)
  const scene = (key) => find(`button[data-scene="${key}"]`)
  const mode = (key) => find(`button[data-mode="${key}"]`)
  const parade = find('.parade')
  const next = find('[data-next-scene]')
  const stop = find('[data-stop-scenes]')
  const catalog = find('.scene-catalog button')
  const ids = () => catalog.evaluateAll((list) => list.map((el) => el.dataset.scene))
  async function open() {
    await find('.top .square').tap()
    await find('[data-parade]').tap()
    await expect(scene('playlist')).toBeVisible()
  }
  async function active(key) {
    await expect(find('.shade')).toHaveCount(0)
    await expect(parade).toHaveAttribute('data-scene', key)
    await expect(parade).toHaveAttribute('data-side', /^(left|right)$/)
    await expect(parade).toBeVisible()
  }
  async function idle() {
    await expect(parade).toBeHidden()
    await expect(find('.parade[data-scene]')).toHaveCount(0)
    await expect(stop).toBeHidden()
    await expect(next).toBeHidden()
  }
  const requests = []
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/parade/')) requests.push(r.url())
  })
  await page.goto(url)
  await expect(find('.view .hanging')).toHaveCount(2)
  expect(requests).toEqual([])
  await expect(parade).toHaveAttribute('data-scene', /.+/, { timeout: 12500 })
  const autoScene = await parade.getAttribute('data-scene')
  expect(scenes.map((s) => s.id)).toContain(autoScene)
  await find('.camera button').last().tap()
  await expect(find('.view[data-detail]')).toBeVisible()
  await idle()
  await open()
  await expect(mode('normal')).toHaveAttribute('aria-pressed', 'true')
  expect(await ids()).toEqual(scenes.map((s) => s.id))
  const dialog = page.getByRole('dialog')
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  for (const key of ['rare', 'often', 'off']) {
    await mode(key).tap()
    await expect(mode(key)).toHaveAttribute('aria-pressed', 'true')
  }
  await page.reload()
  await find('.camera button').last().tap()
  await expect(find('.view[data-detail]')).toBeVisible()
  await open()
  await expect(mode('off')).toHaveAttribute('aria-pressed', 'true')
  await find('.scene-showcase select').selectOption('cat')
  expect(await ids()).toEqual(scenes.filter((s) => s.actor === 'cat').map((s) => s.id))
  // Autoplay off must still allow explicit previews. Check the actual pendulum reaction.
  await scene('cat-paw').tap()
  await expect(find('.view[data-detail]')).toHaveCount(0)
  await active('cat-paw')
  const kitten = parade.locator('img[data-actor=cat]')
  await expect(kitten).toBeInViewport()
  await expect.poll(() => kitten.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0)
  await page.waitForFunction(
    () => {
      return (
        document.querySelector('.parade[data-touched=true]') &&
        [...document.querySelectorAll('.hanging .bauble')].some((el) => el.getAnimations().length)
      )
    },
    null,
    { timeout: 7500 },
  )
  await page.keyboard.press('Escape')
  await idle()
  expect(store.me(id).items).toEqual(inventory)

  await open()
  await scene('playlist').tap()
  await active(scenes[0].id)
  const remote = find('.parade-remote')
  expect(
    await remote.evaluate((el) => {
      const title = el.querySelector('span > span').getBoundingClientRect()
      const frame = el.getBoundingClientRect()
      return (
        title.left >= frame.left &&
        title.right <= frame.right &&
        title.top >= frame.top &&
        title.bottom <= frame.bottom
      )
    }),
  ).toBe(true)
  const firstModel = scenes.findIndex((s) => s.kind === '3d')
  for (let i = 1; i <= firstModel; i++) {
    await next.tap()
    await active(scenes[i].id)
  }
  const canvas = parade.locator('canvas')
  await expect(canvas).toHaveAttribute('data-model', scenes[firstModel].actor)
  await expect(canvas).toBeInViewport()
  // Sample a live frame before the browser clears the transparent WebGL buffer.
  await page.waitForFunction(() => {
    const el = document.querySelector('.parade canvas[data-model]')
    const gl = el?.getContext('webgl2')
    if (!gl || gl.isContextLost()) return false
    const pixels = new Uint8Array(el.width * el.height * 4)
    gl.readPixels(0, 0, el.width, el.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 128) return true
    return false
  })
  await stop.tap()
  await idle()

  await page.setViewportSize({ width: 1280, height: 720 })
  await open()
  await scene('playlist').press('Enter')
  await active(scenes[0].id)
  await find('.market').click()
  await expect(find('.modal-shop')).toBeVisible()
  await idle()
  await page.keyboard.press('Escape')
  await expect(find('.shade')).toHaveCount(0)
  await idle()
  await open()
  await scene('random').press('Enter')
  await active(/.+/)
  expect(scenes.map((s) => s.id)).toContain(await parade.getAttribute('data-scene'))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await idle()
  await open()
  await expect(find('.scene-showcase button[data-scene]:enabled')).toHaveCount(0)
  await expect(find('.scene-paused')).toBeVisible()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(scene('playlist')).toBeEnabled()
  await expect(mode('off')).toHaveAttribute('aria-pressed', 'true')
  // A device without a second 3D context can still show a pre-rendered flight.
  await page.evaluate(() => {
    const canvas = document.querySelector('.parade canvas')
    canvas.getContext = () => null
  })
  const before = requests.length
  await scene('flamingo-glide').click()
  await active('flamingo-glide')
  const fallback = parade.locator('img[data-actor=flamingo]')
  await expect(fallback).toHaveAttribute('src', /fallback\/Cruise\//)
  const frame = await fallback.getAttribute('src')
  await expect.poll(() => fallback.getAttribute('src')).not.toBe(frame)
  expect(requests.slice(before).some((url) => url.endsWith('.glb'))).toBe(false)
  expect(issues).toEqual([])
  console.log(
    'Parade passed: catalog, preferences, cat and bauble, WebGL, playlist, interruption and reduced motion',
  )
} finally {
  await browser.close()
  await app.close()
}
