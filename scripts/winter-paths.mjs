// Observe browser positions on real frames; no renders or retained frame dumps.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'

const browser = await launchGraphics({ args: ['--mute-audio'] })
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const errors = []
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const { token, id } = app.store.login().result
  const item = app.store.me(id).items[0]
  app.store.act(id, { type: 'place', id: item.id, x: 0.39, y: 0.61 })
  app.store.act(id, { type: 'tinsel', turns: 2, phase: 90, sag: 58 })
  const page = await browser.newPage({
    viewport: { width: 1024, height: 690 },
    hasTouch: true,
    reducedMotion: 'no-preference',
  })
  page.setDefaultTimeout(9000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.context().addCookies([{ name: 'wlgtree', value: token, url }])
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  await page.addInitScript(() => {
    localStorage.setItem('lang', 'ru')
    localStorage.setItem('paradeMode', 'off')
    localStorage.setItem('motion', 'on')
    localStorage.setItem('giftSound', 'off')
    window.gusts = []
    window.addEventListener('weloveyolki:wind', (e) => window.gusts.push(e.detail.active))
    window.impulses = []
    window.addEventListener('fir-cue', (e) => window.impulses.push(e.detail.kind), true)
  })
  const q = (s) => page.locator(s)
  async function show(id, expected = id) {
    await q('.top .square').tap()
    await q('[data-parade]').tap()
    await q('button[data-scene="' + id + '"]').tap()
    await expect(q('.parade')).toHaveAttribute('data-scene', expected, { timeout: 16000 })
  }
  await page.goto(url)
  await q('.view canvas[data-tinsel="2"]').waitFor()
  await show('wind-gust')
  await expect(q('.parade')).toHaveAttribute('data-wind', /left|right/)
  await expect
    .poll(() =>
      page.evaluate(() => ({
        wind: window.gusts[0],
        moving: document
          .querySelector('.plant')
          .getAnimations()
          .some((a) => a.effect.getKeyframes().some((k) => k.transform?.includes('skewX'))),
        snow: [...document.querySelectorAll('.falling-snow img')].some((el) =>
          el.getAnimations().some((a) => a.effect.getKeyframes().some((k) => k.translate)),
        ),
        touched: window.impulses.includes('breeze'),
      })),
    )
    .toEqual({ wind: true, moving: true, snow: true, touched: true })
  await expect(q('.parade')).not.toHaveAttribute('data-wind', /./, { timeout: 10000 })
  expect(await page.evaluate(() => window.gusts)).toEqual([true, false])
  console.log('Wind moved the snow, tree and branch shader; stopped cleanly.')
  await show('duet', 'airmail-loop')
  await expect(q('.parade')).toHaveAttribute('data-companion', /cat-chase|elf-juggle/)
  await expect(q('.parade-cast>[data-act]')).toHaveCount(2)
  await page.waitForFunction(() =>
    document.querySelector('.parade-cast [data-actor="cat"],.parade-cast [data-actor="elf"]'),
  )
  const sample = await page.evaluate(async () => {
    const layer = document.querySelector('.parade')
    let together = 0,
      gap = Infinity
    const until = performance.now() + 24000
    while (layer.dataset.companion && layer.querySelectorAll('[data-act]').length > 1) {
      if (performance.now() > until) throw Error('Timed out waiting for exit: ' + layer.dataset.scene)
      await new Promise((resolve) => setTimeout(resolve, 20))
      const ground = layer.querySelector('[data-actor=cat],[data-actor=elf]')
      const plane = layer.querySelector('canvas[data-model], [data-actor=airmail]')
      if (!ground || !plane) continue
      const a = plane.getBoundingClientRect(),
        b = ground.getBoundingClientRect()
      if (a.right < 0 || a.left > innerWidth || b.right < 0 || b.left > innerWidth) continue
      together++
      gap = Math.min(gap, b.top - a.bottom)
    }
    return { together, gap }
  })
  console.log('Duet simultaneous frames and minimum gap in pixels', sample)
  expect(sample.together).toBeGreaterThan(5)
  expect(sample.gap).toBeGreaterThan(0)
  await expect(q('.parade')).toBeHidden({ timeout: 15000 })
  await show('keeper-window')
  await q('.parade canvas[data-model=keeper], .parade img[data-actor=keeper]').first().waitFor()
  const trip = await page.evaluate(async () => {
    const layer = document.querySelector('.parade')
    const box = document.querySelector('.view .plant').getBoundingClientRect()
    const margin = layer.getBoundingClientRect()
    const direction = layer.dataset.side === 'left' ? 1 : -1
    let visible = 0,
      dim = 0,
      end,
      crossed = false,
      width
    const until = performance.now() + 45000
    while (layer.dataset.scene === 'keeper-window') {
      const guest = layer.querySelector('canvas[data-model=keeper], img[data-actor=keeper]')
      if (guest) {
        const rect = guest.getBoundingClientRect()
        const center = rect.left + rect.width * 0.5
        width = rect.width
        end = direction > 0 ? center - margin.right : margin.left - center
        if (center > margin.left && center < margin.right) {
          visible++
          if (Number(getComputedStyle(guest).opacity) < 0.99) dim++
          if (direction > 0 ? center > box.right : center < box.left) crossed = true
        }
      }
      if (performance.now() > until) throw Error('Timed out waiting for exit: ' + layer.dataset.scene)
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    return { visible, dim, crossed, clearance: end / width }
  })
  console.log('Keeper behind a sapling, final clearance in actor widths', trip)
  expect(trip.visible).toBeGreaterThan(10)
  expect(trip.dim).toBe(0)
  expect(trip.crossed).toBe(true)
  expect(trip.clearance).toBeGreaterThan(0.1)
  expect(errors).toEqual([])
} finally {
  await browser.close()
  await app.close()
}
