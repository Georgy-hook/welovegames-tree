// Stress the live 3D preview on a filled tree, including a reduced-motion finale.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { shapes } from '../shared/baubles.mjs'
import { launchGraphics } from './graphics-browser.mjs'

let offset = 0
const game = createGameServer({
  dbPath: ':memory:',
  extras: [],
  twitch: () => false,
  now: () => Date.now() + offset,
  percent: () => 99,
  mutagenRoll: () => 0,
})
const { store } = game
const browser = await launchGraphics({
  args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
try {
  const people = Array.from({ length: 150 }, (_, i) => {
    const player = store.login().result
    if (i < 3) store.act(player.id, { type: 'profile', name: 'Dense' + i })
    for (let n = 0; n < (i < 90 ? 3 : 2); n++) store.act(player.id, { type: 'feed' })
    return player
  })
  for (const [i, { id }] of people.entries()) {
    const item = store.act(id, { type: 'buy', key: 'toy' + (1 + (i % 6)) }).result
    store.act(id, { type: 'place', id: item.id, x: 0.5, y: 0.55, shape: shapes[i % shapes.length] })
    store.act(id, { type: 'share', id: item.id })
  }
  for (const { id } of people.slice(0, 3)) store.act(id, { type: 'labDonate', round: 1 })
  for (const { id } of people.slice(0, 3)) store.act(id, { type: 'labVote', round: 1, key: 'aurora' })
  const original = store.world().items.map((i) => [i.id, i.shape])
  expect(original).toHaveLength(150)
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  const url = 'http://127.0.0.1:' + game.server.address().port
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
    reducedMotion: 'no-preference',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(11000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const account = people[0]
  await page.context().addCookies([{ url, name: 'wlgtree', value: account.token }])
  await page.addInitScript((id) => {
    localStorage.setItem('guide-' + id, '1')
    localStorage.setItem('paradeMode', 'off')
    localStorage.setItem('motion', 'on')
    localStorage.setItem('lang', 'ru')
  }, account.id)
  // Exercise the non-worker path on browsers without transferable canvases.
  if (process.argv.includes('--local'))
    await page.addInitScript(() => {
      delete HTMLCanvasElement.prototype.transferControlToOffscreen
    })
  await page.goto(url)
  await page.locator('.tree-tabs button').last().tap()
  const view = page.locator('.view[data-view=world]')
  const canvas = view.locator('.winter-fir canvas')
  const toys = view.locator('.hanging[data-solid][data-projected]')
  const ready = async () => {
    await expect(toys).toHaveCount(150, { timeout: 15000 })
    await expect(view.locator('.winter-star')).toHaveAttribute('data-solid', 'community')
    expect(
      await toys.evaluateAll((list) => list.map((b) => [b.dataset.ornament, b.dataset.solid])),
    ).toEqual(original)
  }
  await ready()
  const renderer = await canvas.elementHandle()
  await page.locator('.growth [data-lab-open]').tap()
  await page.locator('[data-lab-try=aurora]').tap()
  await ready()
  await view.evaluate((el) => {
    const report = (window.report = {
      frames: 0,
      minCards: 150,
      minSolid: 150,
      minProjected: 150,
      noStar: 0,
    })
    function sample() {
      if (window.endReport) return
      report.frames++
      report.minCards = Math.min(report.minCards, el.querySelectorAll('.hanging').length)
      report.minSolid = Math.min(report.minSolid, el.querySelectorAll('.hanging[data-solid]').length)
      report.minProjected = Math.min(
        report.minProjected,
        el.querySelectorAll('.hanging[data-projected]').length,
      )
      if (!el.querySelector('.winter-star[data-solid=community]')) report.noStar++
      requestAnimationFrame(sample)
    }
    sample()
  })
  const next = page.locator('[data-preview-step=next]')
  for (let turn = 0; turn < 3; turn++) {
    for (const color of ['orange', 'violet', 'green', 'blue']) {
      await next.click()
      await expect(view).toHaveAttribute('data-tree-color', color)
      if (turn === 0) await ready()
    }
  }
  await next.tap()
  await ready()
  expect(store.world().genome).toBeUndefined()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  offset = store.world().lab.endsAt - Date.now() + 1
  await expect(view.locator('.mutation-reveal[data-reduced]')).toBeVisible()
  await expect(view).toHaveAttribute('data-tree-color', 'blue')
  await expect(page.locator('.world-lab[data-phase=done]')).toBeVisible()
  await ready()
  const report = await page.evaluate(() => {
    window.endReport = true
    return window.report
  })
  const worker = await renderer.evaluate((c) => c.hasAttribute('data-worker'))
  console.log({ worker, ...report, errors })
  if (process.argv.includes('--local')) expect(worker).toBe(false)
  expect(await renderer.evaluate((c) => c.isConnected)).toBe(true)
  expect(report.frames).toBeGreaterThan(12)
  expect(report).toMatchObject({ minCards: 150, minSolid: 150, minProjected: 150, noStar: 0 })
  expect(errors).toEqual([])
} finally {
  await browser.close()
  await game.close()
}
