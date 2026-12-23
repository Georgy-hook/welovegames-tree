// Run after npm run build. A single shared toy makes the three independent
// failure modes visible without running a full crowd benchmark.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'

const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
let browser
try {
  const { store } = app
  const { id, token } = store.login().result
  const item = store.act(id, { type: 'buy', key: 'toy1' }).result
  store.act(id, { type: 'place', id: item.id, x: 0.5, y: 0.55, shape: 'round' })
  store.act(id, { type: 'share', id: item.id })
  expect(store.world().items).toHaveLength(1)
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  browser = await launchGraphics()
  const page = await browser.newPage({
    viewport: { width: 360, height: 800 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  const context = page.context()
  await context.addCookies([{ name: 'wlgtree', value: token, url }])
  await page.addInitScript(() => localStorage.setItem('paradeMode', 'off'))
  const check = expect.configure({ timeout: 20000 })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const blocked = new Set(['pine', 'glass', 'print'])
  const failed = { pine: 0, glass: 0, print: 0 }
  const loaded = { pine: 0, glass: 0, print: 0 }
  await page.route('**/*', (route) => {
    const { origin, pathname } = new URL(route.request().url())
    if (origin !== url) return route.abort()
    const asset = pathname.startsWith('/assets/pine-')
      ? 'pine'
      : pathname === '/tree/baubles.glb'
        ? 'glass'
        : pathname === '/art/snow.webp'
          ? 'print'
          : null
    if (blocked.has(asset)) {
      failed[asset]++
      return route.abort('internetdisconnected')
    }
    if (asset) loaded[asset]++
    return route.continue()
  })
  async function restore(asset) {
    await check.poll(() => failed[asset]).toBeGreaterThan(0)
    blocked.delete(asset)
    // Keep game traffic live. Only the broken resource routes lose connectivity.
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
  }
  await page.goto(url + '/?stream=1', { waitUntil: 'domcontentloaded' })
  const view = page.locator('.view[data-view="world"]')
  const canvas = view.locator('.winter-fir canvas')
  const toy = view.locator('.hanging')
  await check(view.locator('.winter-trunk')).toBeVisible()
  await check(canvas).toHaveCount(1)
  await check(canvas).toBeHidden()
  await restore('pine')
  await check(view.locator('.winter-star')).toHaveAttribute('data-solid', 'community')
  await check(canvas).toBeVisible()
  await check(toy).toBeVisible()
  await check(toy).not.toHaveAttribute('data-solid')
  await restore('glass')
  await check(toy).toHaveAttribute('data-solid', 'round')
  await check(toy).not.toHaveAttribute('data-projected')
  await restore('print')
  await check(toy).toHaveAttribute('data-projected', '')
  expect(loaded.glass).toBe(1)
  expect(loaded.print).toBe(1)
  await canvas.evaluate((node) =>
    node.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(),
  )
  await check(view.locator('.winter-trunk')).toBeVisible()
  await check(canvas).toBeHidden()
  const fallback = await canvas.elementHandle()
  await page.evaluate(async () => {
    window.dispatchEvent(new Event('online'))
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  })
  expect(await fallback.evaluate((node) => node.isConnected && node.hidden)).toBe(true)
  expect(errors).toEqual([])
  console.log('Tree recovery passed: pine, glass, print and GPU failure', { failed, loaded })
} finally {
  await browser?.close()
  await app.close()
}
