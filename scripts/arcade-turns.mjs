// Measure browser event to the next visible steering update. Separate the
// time spent waiting for event dispatch from the work done by the game.
// This includes keyboard and real pointer events on the virtual pad.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { ahead } from '../shared/snake.mjs'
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
  const packets = []
  const sent = []
  await page.routeWebSocket('**/socket.io/**', (client) => {
    const server = client.connectToServer()
    client.onMessage((msg) => {
      if (typeof msg === 'string' && msg.startsWith('42["game:')) sent.push(JSON.parse(msg.slice(2)))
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
  assert.equal(packets.length, 1)
  const [initial] = packets
  assert.equal(initial.kind, 'snake')
  assert.equal(initial.tick, 0)
  assert.ok(Number.isInteger(initial.snakeSeed))
  const start = sent.find(([event]) => event === 'game:start')
  assert.deepEqual(start, ['game:start', 'snake', initial.request, true, 'local-snake-v1'])
  const rink = await get('.wg-rink').boundingBox()
  const pitch = rink.width / 12
  await get('.wg-part-head')
    .first()
    .evaluate((h) => {
      const region = h.closest('.wg-rink')
      const board = h.closest('.wg-snake')
      // Motion can lead the committed step. Read the actual committed board
      // after React updates all three attributes instead of trusting a preview.
      const steps = (window.snakeSteps = [])
      let wake
      window.waitStep = (seq) =>
        new Promise((resolve) => {
          wake = () => {
            const arrival = seq ? steps.find((s) => s.ack === seq) : null
            if (steps.at(-1).tick < (seq ? (arrival?.tick ?? Infinity) + 2 : 8)) return
            wake = null
            resolve(true)
          }
          wake()
        })
      const record = () => {
        const { tick, head, ack } = board.dataset
        steps.push({ tick: Number(tick), head: Number(head), ack: Number(ack) })
        wake?.()
      }
      record()
      const observe = new MutationObserver(record)
      observe.observe(board, { attributes: true, attributeFilter: ['data-tick'] })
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
        keys.push({
          time: e.timeStamp,
          at: performance.now(),
          initial: h.style.rotate,
          tick: Number(board.dataset.tick),
        })
      }
      window.addEventListener('keydown', down, true)
      window.addEventListener('pointerdown', down, true)
      const span = h.parentElement
      const bounds = region.getBoundingClientRect()
      const pitch = bounds.width / 12
      const links = region.getElementsByClassName('wg-piece')
      const delta = (d) => d - Math.round(d / 12) * 12
      let moved = false,
        frames = 0
      function sample() {
        const now = performance.now()
        const key = keys.at(-1)
        if (key && key.ms == null && h.style.rotate !== key.initial) key.ms = now - key.time
        // Only position spans matter. The decorative rotation, outline,
        // and the temporary exit copy must never change collision geometry.
        const head = span.getBoundingClientRect()
        const x = wrap((head.x + head.width * 0.5 - bounds.x) / pitch)
        const y = wrap((head.y + head.height * 0.5 - bounds.y) / pitch)
        if (Math.abs(x - 5.5) > 0.02 || Math.abs(y - 6.5) > 0.02) moved = true
        if (moved) {
          let gap = 0
          let previous = head
          for (let i = 1; i < links.length; i++) {
            const node = links[i]
            if (node.hidden || node.classList.contains('wg-exit')) continue
            const box = node.getBoundingClientRect()
            const dx = (box.x - previous.x + (box.width - previous.width) * 0.5) / pitch
            const dy = (box.y - previous.y + (box.height - previous.height) * 0.5) / pitch
            gap = Math.max(gap, Math.hypot(delta(dx), delta(dy)))
            previous = box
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
        observe.disconnect()
        cancelAnimationFrame(token)
        const part = region.querySelector('.wg-part-segment')
        return { trace, keys, steps, frames, body: parseFloat(getComputedStyle(part).width) }
      }
    })
  await get('.wg-countdown').waitFor({ state: 'hidden', timeout: 7000 })
  // Repeated turns with space between them, including two wraparounds.
  // Aim away from the first bonus so all cases use the same path.
  await page.waitForFunction(() => window.waitStep(0), null, { timeout: 3500 })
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
    // At a corner the first acknowledgement can precede the reserved cell
    // by one step. Also observe the subsequent straight step before turning.
    await page.waitForFunction((seq) => window.waitStep(seq), j + 1, { timeout: 1800 })
  }
  const { keys, trace, steps, frames, body } = await page.evaluate(() => window.stopSample())
  assert.equal(steps[0].head, initial.body[0])
  for (const [j, dir] of commands.entries()) {
    const seq = j + 1
    const ack = steps.findIndex((s) => s.ack === seq)
    assert.ok(ack > 0 && steps[ack].tick <= keys[j].tick + 2, 'missing local turn ' + seq)
    // Under CPU throttling React can commit two simulated steps together.
    // Check every observed head against a complete legal path, including
    // the following straight step, instead of assuming one tick per render.
    const before = steps[ack - 1]
    const after = steps.slice(ack).filter((s) => s.ack === seq)
    const candidates = [before.tick + 1, before.tick + 2]
    const turn = candidates.find((target) => {
      let { head, tick } = before
      for (const step of after) {
        while (tick < step.tick) head = ahead(head, ++tick < target ? (commands[j - 1] ?? 1) : dir)
        if (head !== step.head) return false
      }
      return tick > target
    })
    assert.ok(turn, 'turn ' + seq + ' at RTT ' + delay * 2 + ' ' + JSON.stringify({ before, after }))
  }
  // Abandoning a live round must stop its clock without sending a partial
  // journal. Wait through a full round trip to catch a delayed server echo.
  const inGame = () => sent.filter(([event]) => event !== 'game:balance')
  assert.deepEqual(inGame(), [start])
  await get('.wg-back-button').click()
  await expect(get('.wg-lobby')).toBeVisible()
  await sleep(delay * 2 + 300)
  assert.deepEqual(inGame(), [start, ['game:leave', initial.request]])
  assert.equal(packets.length, 1, 'local steering must not stream ticks')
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
    localTicks: steps.at(-1).tick,
    turnPackets: sent.filter(([event]) => event === 'game:move').length,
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
