// Measure browser event to the next visible steering update. Separate the
// time spent waiting for event dispatch from the work done by the game.
// This includes keyboard and real pointer events on the virtual pad.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { launchGraphics } from './graphics-browser.mjs'

const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const host = 'http://127.0.0.1:' + app.server.address().port
const browser = await launchGraphics({ args: ['--mute-audio'] })
const errors = []
async function run({ mobile, delay, reduce }) {
  const { id, token } = app.store.login().result
  const viewport = mobile ? { width: 360, height: 640 } : { width: 1366, height: 768 }
  const page = await browser.newPage({
    viewport,
    deviceScaleFactor: mobile ? 2 : 1,
    hasTouch: true,
    isMobile: mobile,
    reducedMotion: reduce ? 'reduce' : 'no-preference',
  })
  const cdp = await page.context().newCDPSession(page)
  const get = (s) => page.locator(s)
  await page.context().addCookies([{ name: 'wlgtree', value: token, url: host, httpOnly: true }])
  await page.addInitScript(
    ({ id, mobile, reduce }) => {
      localStorage.setItem('guide-' + id, '1')
      localStorage.setItem('lang', 'ru')
      localStorage.setItem('motion', reduce ? 'off' : 'on')
      localStorage.setItem('virtualPad', mobile ? 'on' : 'off')
      localStorage.setItem('paradeMode', 'off')
    },
    { id, mobile, reduce },
  )
  page.on('pageerror', (err) => errors.push(err.message))
  await page.route('**/*', (r) =>
    new URL(r.request().url()).origin === host ? r.continue() : r.abort(),
  )
  let packets = [],
    sent = []
  await page.routeWebSocket('**/socket.io/**', (client) => {
    const server = client.connectToServer()
    client.onMessage((msg) => {
      if (typeof msg === 'string' && msg.startsWith('42["game:move",'))
        sent.push(JSON.parse(msg.slice(2)).slice(2))
      setTimeout(() => server.send(msg), delay)
    })
    server.onMessage((msg) => {
      setTimeout(() => {
        if (typeof msg === 'string' && msg.startsWith('42["game",'))
          packets.push(JSON.parse(msg.slice(2))[1])
        client.send(msg)
      }, delay)
    })
  })
  await page.goto(host)
  await get('.shortcut.games').click()
  await get('.wg-choice:enabled').first().waitFor()
  if (mobile) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  await get('.wg-medal').click()
  await get('.wg-choice[data-kind=snake]').click()
  await get('.wg-rink').waitFor()
  const rink = await get('.wg-rink').boundingBox()
  const pitch = rink.width / 12
  await get('.wg-part-head')
    .first()
    .evaluate((h) => {
      const region = h.closest('.wg-rink')
      const keys = []
      const trace = []
      const wrap = (v) => (v < 0 ? v + 12 : v >= 12 ? v - 12 : v)
      let token
      const down = (e) => {
        if (
          !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) &&
          e.type !== 'pointerdown'
        )
          return
        keys.push({ time: e.timeStamp, at: performance.now(), initial: h.style.rotate })
      }
      window.addEventListener('keydown', down, true)
      window.addEventListener('pointerdown', down, true)
      const span = h.parentElement
      let moved = false,
        frames = 0
      function sample() {
        const now = performance.now()
        const key = keys.at(-1)
        if (key && key.ms == null && h.style.rotate !== key.initial) key.ms = now - key.time
        // Only position spans matter. The decorative rotation, outline,
        // and the temporary exit copy must never change collision geometry.
        const bounds = region.getBoundingClientRect()
        const pitch = bounds.width / 12
        const center = (el) => {
          const r = el.getBoundingClientRect()
          return [
            wrap((r.x + r.width * 0.5 - bounds.x) / pitch),
            wrap((r.y + r.height * 0.5 - bounds.y) / pitch),
          ]
        }
        const [x, y] = center(span)
        if (Math.abs(x - 5.5) > 0.02 || Math.abs(y - 6.5) > 0.02) moved = true
        if (moved) {
          const path = [...region.querySelectorAll('.wg-piece:not(.wg-exit,[hidden])')].map(center)
          const delta = (d) => d - Math.round(d / 12) * 12
          let gap = 0
          for (let i = 1; i < path.length; i++) {
            const [a, b] = path[i],
              [c, d] = path[i - 1]
            gap = Math.max(gap, Math.hypot(delta(a - c), delta(b - d)))
          }
          trace.push({ x, y, gap, now })
        }
        frames++
        token = requestAnimationFrame(sample)
      }
      token = requestAnimationFrame(sample)
      window.stopSample = () => {
        window.removeEventListener('keydown', down, true)
        window.removeEventListener('pointerdown', down, true)
        cancelAnimationFrame(token)
        const part = region.querySelector('.wg-part-segment')
        return { trace, keys, frames, body: parseFloat(getComputedStyle(part).width) }
      }
    })
  await get('.wg-countdown').waitFor({ state: 'hidden', timeout: 7000 })
  const until = async (n) =>
    expect
      .poll(() => packets.at(-1)?.tick, { timeout: 3500, intervals: [10, 20, 30] })
      .toBeGreaterThanOrEqual(n)
  // Repeated turns with space between them, including two wraparounds.
  // Aim away from the first bonus so all cases use the same path.
  await until(8)
  const commands = [0, 3, 2, 1, 2, 3]
  for (const [j, dir] of commands.entries()) {
    if (mobile && j % 2 === 0) {
      const b = await get('.wg-pad [data-slot="' + dir + '"]').boundingBox()
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 }],
      })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else await page.keyboard.press(['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'][dir])
    await expect.poll(() => sent.length, { timeout: 1000, intervals: [8, 16] }).toBe(j + 1)
    const { tick: target, seq } = sent.at(-1)[1]
    const latest = packets.at(-1).tick
    await until(target + 2)
    const arrival = packets.find((p) => p.ack >= seq)
    const arrived = packets.find((p) => p.tick === target)
    assert.equal(
      arrived?.dir,
      dir,
      'accepted turn reaches the marked cell ' +
        JSON.stringify({
          latest,
          seq,
          target,
          ack: arrived?.ack,
          receivedAt: arrival?.tick,
          actual: arrival?.dir,
          rtt: delay * 2,
        }),
    )
  }
  const { keys, trace, frames, body } = await page.evaluate(() => window.stopSample())
  await get('.wg-back-button').click()
  const times = keys.map((k) => Math.round(k.ms))
  const delays = [],
    jumps = [],
    gaps = []
  let wraps = 0
  for (let i = 1; i < trace.length; i++) {
    const a = trace[i - 1],
      b = trace[i]
    const dx = Math.abs(b.x - a.x),
      dy = Math.abs(b.y - a.y)
    const d = Math.hypot(Math.min(dx, 12 - dx), Math.min(dy, 12 - dy))
    if (dx > 9 || dy > 9) wraps++
    gaps.push(b.gap)
    delays.push(b.now - a.now)
    jumps.push(d)
  }
  const p95 = (list) => +list.sort((a, b) => a - b)[Math.floor(list.length * 0.95)].toFixed(1)
  const stats = {
    viewport,
    reduce,
    rtt: delay * 2,
    bodyRatio: +(body / pitch).toFixed(3),
    feedbackMs: times,
    dispatchMs: keys.map((k) => Math.round(k.at - k.time)),
    handlerToFrameMs: keys.map((k) => Math.round(k.ms + k.time - k.at)),
    frames,
    wraps,
    frameP95: p95(delays),
    stalls50: delays.filter((n) => n > 50).length,
    maxJumpCells: +Math.max(...jumps).toFixed(3),
    maxLinkDistance: +Math.max(...gaps).toFixed(3),
  }
  console.log(stats)
  assert.equal(times.length, commands.length)
  assert.ok(
    times.every((ms) => ms >= 0 && ms < 150),
    'expected visual steering feedback well before the next step',
  )
  assert.ok(body / pitch < 0.8 && body / pitch > 0.6)
  assert.ok(wraps > 0)
  assert.ok(trace.length > 90)
  assert.ok(stats.maxLinkDistance < 0.725, 'a broken link in the visible path')
  assert.ok(stats.maxJumpCells < 0.8, 'head jumped instead of gliding')
  await page.close()
}
try {
  await run({ mobile: false, delay: 0, reduce: false })
  await run({ mobile: true, delay: 100, reduce: false })
  await run({ mobile: true, delay: 150, reduce: true })
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await app.close()
}
