// Run against dist. Reproduce a missing needle pass without losing the WebGL context.
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { once } from 'node:events'
import { createGameServer } from '../server/app.mjs'

const browser = await launchGraphics()
const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
const { store } = app
const errors = []

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' })
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
  )
  await page.addInitScript(() => {
    const contexts = new Set()
    const gl = WebGL2RenderingContext.prototype
    const draw = gl.drawElementsInstanced
    const frames = (window.firVisits = {})
    // Test a late query result and a driver unable to allocate a query.
    const { createQuery, getQueryParameter } = gl
    const delayed = new WeakSet()
    const skipped = new WeakSet()
    gl.createQuery = function () {
      const fault = window.firFaults?.[this.canvas.closest('.view')?.dataset.view]
      if (fault === 'all') return null
      const query = createQuery.call(this)
      if (fault === 'screen' && query) delayed.add(query)
      return query
    }
    gl.getQueryParameter = function (query, key) {
      if (key === this.QUERY_RESULT_AVAILABLE && delayed.delete(query)) return false
      const value = getQueryParameter.call(this, query, key)
      // Some drivers report visible samples for an empty query with the
      // intercepted draw omitted. Simulate zero samples for that query only.
      // Keep native availability, all healthy draws and the actual retry.
      return key === this.QUERY_RESULT && skipped.has(query) ? 0 : value
    }
    // A routine ornament redraw can also hide a one-frame fault. Count actual
    // pine texture uploads after the drop to distinguish the recovery pass.
    for (const key of ['texImage2D', 'texSubImage2D']) {
      const upload = gl[key]
      gl[key] = function (...args) {
        const id = this.canvas.closest('.view')?.dataset.view
        const frame = frames[id]
        if (frame?.skipped && args.at(-1)?.src?.includes('/pine-') && this.canvas.closest('.winter-fir'))
          frame.reuploads++
        return upload.apply(this, args)
      }
    }
    gl.drawElementsInstanced = function (...args) {
      const view = this.canvas.closest('.view .winter-fir')?.closest('.view')
      if (!view || args[4] <= 1000) return draw.apply(this, args)
      contexts.add(this)
      const id = view.dataset.view
      const frame = (frames[id] ??= { reuploads: 0, skipped: 0, offscreen: 0 })
      frame.contexts = contexts.size
      const fault = window.firFaults?.[id]
      if (this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)) {
        if (fault === 'all') return
        frame.offscreen++
        return draw.apply(this, args)
      }
      if (fault === 'screen' || fault === 'all' || (fault === 'once' && !frame.skipped)) {
        frame.skipped++
        if (fault !== 'all') {
          const query = this.getQuery(this.ANY_SAMPLES_PASSED, this.CURRENT_QUERY)
          if (query) skipped.add(query)
        }
        return
      }
      draw.apply(this, args)
      // Count opaque pixels across the crown before the browser clears its back buffer.
      const w = this.drawingBufferWidth,
        h = this.drawingBufferHeight
      const pixels = new Uint8Array(w * h * 4)
      this.readPixels(0, 0, w, h, this.RGBA, this.UNSIGNED_BYTE, pixels)
      let filled = 0
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 127) filled++
      frame.coverage = filled / (w * h)
    }
  })
  const faults = {}
  function friend(name, fault) {
    const { id } = store.login().result
    store.act(id, { type: 'profile', name })
    const item = store.me(id).items[0]
    store.act(id, { type: 'place', id: item.id, x: 0.5, y: 0.55, shape: 'round' })
    faults[id] = fault
    return id
  }
  const normal = friend('Снежинка', 'none')
  const onceOnly = friend('Метель', 'once')
  const broken = friend('Север', 'screen')
  const absent = friend('Мороз', 'all')
  // Simulate two identical saplings. Coming home must discard the friend's
  // fallback even when none of the growth parameters have changed.
  const { id: home, token } = store.login().result
  await page.context().addCookies([{ name: 'wlgtree', value: token, url }])
  const { tree } = store
  const { seed, species, color, height } = tree(home)
  store.tree = (id) => (id === absent ? { ...tree(id), seed, species, color, height } : tree(id))
  const view = page.locator('.view')
  const canvas = view.locator('.winter-fir canvas')
  const topper = view.locator('.winter-star')
  const frame = (id) => page.evaluate((id) => window.firVisits[id], id)
  async function solid(id) {
    await expect(canvas).toBeVisible()
    await expect(topper).toHaveAttribute('data-solid', 'gold')
    await expect(view.locator('.winter-fir')).toHaveAttribute('data-presents', 'solid')
    await expect.poll(async () => (await frame(id))?.coverage ?? 0).toBeGreaterThan(0.14)
  }
  async function visit(id) {
    await page.locator('.shortcut.social').click()
    await page.locator('.soc-row[data-player="' + id + '"]').click()
    await page.getByRole('button', { name: 'Посмотреть ёлку', exact: true }).click()
    await expect(view).toHaveAttribute('data-view', id)
    const [item] = store.tree(id).items
    await expect(view.locator('[data-ornament="' + item.id + '"]')).toHaveAttribute(
      'data-shape',
      item.shape,
    )
  }
  await page.goto(url)
  await page.evaluate((faults) => (window.firFaults = faults), faults)
  await solid('my')
  await visit(normal)
  await solid(normal)
  await expect(view.locator('.hanging')).toHaveAttribute('data-solid', 'round')
  expect((await frame(normal)).contexts).toBe(1)
  await visit(onceOnly)
  await solid(onceOnly)
  await expect.poll(() => frame(onceOnly)).toMatchObject({ skipped: 1, reuploads: 1 })
  for (const id of [broken, absent, normal]) {
    await visit(id)
    if (id === normal) {
      await expect(view.locator('.hanging')).toHaveAttribute('data-solid', 'round')
      await canvas.evaluate((el) =>
        el.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(),
      )
    }
    await expect(view.locator('.winter-trunk')).toBeVisible()
    await expect(canvas).toBeHidden()
    const pine = view.locator('.winter-fir > img')
    await expect(pine).toBeVisible()
    await expect.poll(() => pine.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0)
    await expect(view.locator('.winter-shoot').first()).toHaveCSS('background-image', /pine-.*webp/)
    await expect(topper.locator('.topper-art')).toBeVisible()
    await expect(view.locator('.hanging .bauble-glass')).toBeVisible()
    const state = await frame(id)
    if (id !== normal) {
      expect(state.skipped).toBeGreaterThanOrEqual(2)
      expect(state.reuploads).toBe(1)
    }
    if (id === broken) expect(state.offscreen).toBeGreaterThan(0)
    await page.evaluate(() => delete window.firVisits.my)
    await page.getByRole('button', { name: 'К себе', exact: true }).click()
    await expect(view).toHaveAttribute('data-view', 'my')
    await solid('my')
  }
  expect(errors).toEqual([])
  console.log('Friend trees passed: shared GL context, needle retry, fallback and return home')
} finally {
  await browser.close()
  await app.close()
}
