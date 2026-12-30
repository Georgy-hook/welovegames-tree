// Run against dist. Compare this script on both builds on the same GPU.
// Report page frames separately from real WebGL submissions by the tree worker.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { shapes } from '../shared/baubles.mjs'
import { hardwareRenderer, launchGraphics } from './graphics-browser.mjs'
import { joinSpectators } from './spectators.mjs'
import { installFirMeter } from './world-watcher.mjs'

const browser = await launchGraphics({
  args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const sockets = []

function cadence(times) {
  if (times.length < 2) return { frames: times.length }
  const spans = times
    .slice(1)
    .map((t, i) => t - times[i])
    .sort((a, b) => a - b)
  const pct = (q) => Number(spans[Math.ceil(spans.length * q) - 1].toFixed(2))
  return {
    frames: times.length,
    fps: Math.round((1000 * spans.length) / (times.at(-1) - times[0])),
    medianMs: pct(0.5),
    p95Ms: pct(0.95),
    maxMs: pct(1),
    over50: spans.filter((n) => n > 50).length,
  }
}

function start() {
  const view = document.querySelector('.view[data-view=world]')
  const el = view.querySelector('.plant')
  const times = []
  const swings = new Set()
  const turns = new Set()
  const clock = () => performance.timeOrigin + performance.now()
  const from = clock()
  let raf
  function frame(t) {
    times.push(t + performance.timeOrigin)
    raf = requestAnimationFrame(frame)
  }
  raf = requestAnimationFrame(frame)
  const turnWatcher = new MutationObserver((records) => {
    for (const entry of records) turns.add(entry.target.dataset.turn)
  })
  turnWatcher.observe(el, { subtree: true, attributes: true, attributeFilter: ['data-turn'] })
  const swing = (e) => swings.add(e.detail.id)
  el.addEventListener('fir-swing', swing)
  window.finishLightSample = () => {
    cancelAnimationFrame(raf)
    turnWatcher.disconnect()
    el.removeEventListener('fir-swing', swing)
    return { from, until: clock(), times, swings: swings.size, turns: turns.size }
  }
}

async function turn(page, phone) {
  const { x, y } = await page.evaluate(() => {
    const list = Array.from(document.querySelectorAll('.view .hanging[data-solid]'), (el) => {
      const r = el.getBoundingClientRect()
      const x = r.x + r.width / 2,
        y = r.y + r.height / 2
      return { x, y, el, d: Math.hypot(x - innerWidth / 2, y - innerHeight * 0.56) }
    }).sort((a, b) => a.d - b.d)
    for (const { x, y, el } of list) if (el.contains(document.elementFromPoint(x, y))) return { x, y }
    throw Error('No visible glass')
  })
  const cdp = await page.context().newCDPSession(page)
  const target = (type, dx) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y, id: 1 }],
    })
  const move = (dx) => (phone ? target('touchMove', dx) : page.mouse.move(x + dx, y))
  if (phone) await target('touchStart', 0)
  else {
    await move(0)
    await page.mouse.down()
  }
  const now = performance.now(),
    pending = []
  for (let i = 1; i <= 120; i++) {
    await sleep(Math.max(0, now + (1000 * i) / 60 - performance.now()))
    pending.push(move(116 * Math.sin((i * Math.PI) / 40)))
  }
  await Promise.all(pending)
  if (phone) await target('touchEnd', 0)
  else await page.mouse.up()
  await cdp.detach()
}

async function run(url, token, phone) {
  const viewport = phone ? { width: 390, height: 844 } : { width: 1366, height: 768 }
  const page = await browser.newPage({
    viewport,
    deviceScaleFactor: phone ? 2 : 1,
    isMobile: phone,
    hasTouch: phone,
    reducedMotion: 'no-preference',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (/WebGL: INVALID|Shader Error/.test(msg.text())) errors.push(msg.text())
  })
  await page.context().addCookies([{ url, name: 'wlgtree', value: token }])
  await page.addInitScript(() => {
    if (window !== window.top) return
    localStorage.setItem('motion', 'on')
    localStorage.setItem('paradeMode', 'off')
    localStorage.setItem('valley-time', 'manual:0')
    localStorage.setItem('snow-cover', '100')
  })
  const meters = new Map()
  page.on('worker', (worker) => {
    meters.set(
      worker,
      worker.evaluate(installFirMeter).catch(() => false),
    )
    worker.on('close', () => meters.delete(worker))
  })
  const q = (s) => page.locator(s)
  await page.goto(url + '/?stream=1')
  if (!phone) await q('.chat-dock .switch button').first().click()
  const cards = q('.game.night .view[data-view=world] .hanging[data-solid][data-projected]')
  await expect(cards).toHaveCount(150, { timeout: 20000 })
  const canvas = q('.view .winter-fir canvas[data-worker]')
  await canvas.waitFor()
  await expect(q('.view .winter-star')).toHaveAttribute('data-solid', 'community')
  await page.waitForTimeout(2300)
  let fir
  for (const [w, installed] of meters) if (await installed) fir = w
  assert(fir, 'No dedicated fir worker')
  const renderer = await fir.evaluate(() => self.firSample.renderer)
  assert(hardwareRenderer(renderer), 'Hardware WebGL required: ' + renderer)
  console.log(
    viewport.width,
    renderer,
    await canvas.evaluate((c) => [c.width, c.height]),
    await cards.count(),
    'glass',
  )
  async function measure(label, action) {
    await page.evaluate(start)
    await action()
    const { from, until, times, swings, turns } = await page.evaluate(() => window.finishLightSample())
    // Flush the last submission before collecting the worker's frame buckets.
    await page.waitForTimeout(70)
    const draws = await fir.evaluate(
      ([from, until]) => self.firSample.draws.filter(([t]) => t >= from && t <= until),
      [from, until],
    )
    const calls = draws.map(([, n]) => n).sort((a, b) => a - b)
    console.log(
      label,
      JSON.stringify({
        page: cadence(times),
        tree: cadence(draws.map(([t]) => t)),
        callsPerDrawnFrame: calls[Math.floor(calls.length / 2)] ?? 0,
        turns,
        swings,
      }),
    )
    if (label === 'idle') assert.equal(draws.length, 0, 'Idle canopy should sleep')
    else {
      assert(draws.length > 10, 'No active GPU frames')
      assert(label === 'turn' ? turns > 10 : swings > 1, 'No ' + label + ' movement')
    }
    await expect(cards).toHaveCount(150)
  }
  await measure('idle', () => sleep(1500))
  await measure('turn', () => turn(page, phone))
  await sleep(1750)
  await q('.top .square').click()
  await q('[data-parade]').click()
  await q('button[data-scene="wind-gust"]').click()
  await expect(q('.parade')).toHaveAttribute('data-wind', /left|right/)
  // Sample one gust only. The worker deliberately sleeps for half a second
  // between the two fronts; including that gap would misreport a dropped frame.
  await measure('wind', () => sleep(3120))
  assert.deepEqual(errors.concat(await fir.evaluate(() => self.firSample.errors)), [])
  await page.close()
}

try {
  const { store } = app
  const people = Array.from({ length: 150 }, () => store.login().result)
  for (const { id } of people) for (let j = 0; j < 3; j++) store.act(id, { type: 'feed' })
  for (const [i, { id }] of people.entries()) {
    const item = store.act(id, { type: 'buy', key: 'toy' + (1 + (i % 6)) }).result
    store.act(id, { type: 'place', id: item.id, x: 0.5, y: 0.55, shape: shapes[i % shapes.length] })
    store.act(id, { type: 'share', id: item.id })
  }
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  // Put the shared tree on its real crowd rendering path without a synthetic load generator.
  await joinSpectators(url, people.slice(0, 60), sockets)
  for (const phone of [false, true]) await run(url, store.login().result.token, phone)
} finally {
  for (const client of sockets) client.close()
  await browser.close()
  await app.close()
}
