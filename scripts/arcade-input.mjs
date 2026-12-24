// Real touch contacts (including two thumbs), with 100 ms delay per direction.
// All game state comes from the isolated server. No moves are injected over the wire.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { io } from 'socket.io-client'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { detours } from './arcade-strategy.mjs'

const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const host = 'http://127.0.0.1:' + app.server.address().port
const { id, token } = app.store.login().result
const browser = await launchGraphics({ args: ['--mute-audio'] })
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
})
const input = await page.context().newCDPSession(page)
const get = (s) => page.locator(s)
const press = (key) => page.keyboard.press(key)
const tap = (s) => get(s).tap()
const errors = [],
  sent = [],
  packets = []
let game, rival
let oneWay = 100,
  lastLeave
const deadline = setTimeout(() => {
  throw Error('Arcade input test timed out')
}, 65000)

async function setup() {
  page.setDefaultTimeout(7500)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.context().addCookies([{ name: 'wlgtree', value: token, url: host, httpOnly: true }])
  await page.addInitScript((id) => {
    localStorage.setItem('guide-' + id, '1')
    localStorage.setItem('lang', 'ru')
    localStorage.setItem('virtualPad', 'on')
    localStorage.setItem('motion', 'off')
    localStorage.setItem('paradeMode', 'off')
  }, id)
  await page.route('**/*', (r) =>
    new URL(r.request().url()).origin === host ? r.continue() : r.abort(),
  )
  await page.routeWebSocket('**/socket.io/**', (client) => {
    const server = client.connectToServer()
    client.onMessage((msg) => {
      if (typeof msg === 'string' && msg.startsWith('42["game:move",'))
        sent.push(JSON.parse(msg.slice(2)).slice(2))
      setTimeout(() => {
        server.send(msg)
        if (typeof msg === 'string' && msg.startsWith('42["game:leave",'))
          lastLeave = JSON.parse(msg.slice(2))[1]
      }, oneWay)
    })
    server.onMessage((msg) =>
      setTimeout(() => {
        if (typeof msg === 'string' && msg.startsWith('42["game",')) {
          game = JSON.parse(msg.slice(2))[1]
          packets.push(game)
        }
        client.send(msg)
      }, oneWay),
    )
  })
  await page.goto(host)
  await tap('.shortcut.games')
  await get('.wg-choice:enabled').first().waitFor()
}

async function until(fn) {
  await expect.poll(fn, { timeout: 4900, intervals: [12, 20, 40] }).toBeTruthy()
}
async function points(selector) {
  return get(selector).evaluateAll((items) =>
    items.map((node, id) => {
      const { x, y, width, height } = node.getBoundingClientRect()
      return { x: x + width / 2, y: y + height / 2, id: id + 1 }
    }),
  )
}
const touch = (type, ...touchPoints) => input.send('Input.dispatchTouchEvent', { type, touchPoints })
const release = () => touch('touchEnd')
async function hit(point) {
  await touch('touchStart', point)
  await release()
}
async function pair(a, b) {
  await touch('touchStart', a)
  await touch('touchStart', a, b)
  await release()
}

async function play(kind) {
  sent.length = packets.length = 0
  await tap('.wg-choice[data-kind=' + kind + ']')
  await get('.wg-' + kind).waitFor()
  await until(() => game?.kind === kind)
}
async function leave() {
  await tap('.wg-back-button')
  await get('.wg-lobby').waitFor()
}

async function memory() {
  await play('memory')
  const cells = await points('.wg-memory button')
  // Discover the actual layout by turning over the cards in order, two
  // at a time. Even a lucky discovery still uses regular game controls.
  const seen = []
  for (let i = 0; i < 16; i += 2) {
    await pair(cells[i], cells[i + 1])
    await until(() => game.tries === i / 2 + 1)
    seen.push(...game.cards.slice(i, i + 2))
    if (game.result) break
    // Route callbacks see the reply just before React commits it. A fast
    // selector can accidentally match the previous, still-enabled board.
    await until(() => !game.blocked)
    await get('.wg-memory[aria-busy=false]:not([data-blocked])').waitFor()
  }
  const pairs = []
  for (let i = 0; i < 16; i++)
    if (!game.cards[i] && seen.lastIndexOf(seen[i]) > i)
      pairs.push([cells[i], cells[seen.lastIndexOf(seen[i])]])
  if (pairs.length < 3) {
    await leave()
    return false
  }
  const count = game.pairs
  const checkpoint = sent.length
  await pair(...pairs[0])
  await pair(...pairs[1])
  await until(() => game.pairs === count + 2)
  assert.deepEqual(
    sent.slice(checkpoint).map(([, turn]) => turn),
    [8, 8, 9, 9],
  )
  assert(game.hintReady)
  await get('.wg-memory[aria-busy=false]').waitFor()
  await hit(pairs[2][0])
  await press('h')
  await press('Enter')
  await until(() => game.hint != null)
  assert.equal(game.turn, 10)
  await expect(get('.memory-preview')).toBeFocused()
  await press('Enter')
  await until(() => game.pairs === count + 3)
  for (const [i, pairPoints] of pairs.slice(3).entries()) {
    await pair(...pairPoints)
    await until(() => game.pairs === count + 4 + i)
  }
  await expect(get('.wg-final')).toHaveAttribute('data-result', 'win')
  await press('Enter')
  await sleep(350)
  await expect(get('.wg-final')).toHaveAttribute('data-result', 'win')
  assert.equal(game.hintUsed, true)
  await leave()
  return true
}

async function lights() {
  await play('lights')
  const cells = await points('.wg-lights button')
  const initial = game.lamps
  // Queue Restore before the response reaches us.
  const [i] = detours(game)
  await hit(cells[i])
  await press('r')
  await until(() => game.action === 'restore')
  assert.deepEqual(game.lamps, initial)
  assert.deepEqual(sent, [
    [i, 0],
    [17, 1],
  ])
  await leave()
}

async function match() {
  await play('match')
  const cells = await points('.wg-match button')
  const first = game.choices[0][0]
  await hit(cells[first])
  await until(() => game.turn === 1)
  await page.waitForFunction(
    (score) => document.querySelector('.match-progress b')?.textContent.startsWith(score + '/'),
    game.score,
  )
  const next = game.choices[0][0]
  await hit(cells[next])
  await hit(cells[next])
  await until(() => game.turn === 2)
  assert.deepEqual(sent, [
    [first, 0],
    [next, 1],
  ])
  await leave()
}

async function sled() {
  // A fast round must not poison the timing of the next one after a
  // connection change. Both runs use the same open arcade and socket.
  // Drain the simulated slow uplink before removing its delay. The new
  // start cannot overtake the previous leave on a real WebSocket.
  await until(() => lastLeave === game.request)
  oneWay = 0
  await play('catch')
  await expect(get('.catch-notice')).toContainText('Монета за')
  await leave()
  oneWay = 100
  await play('catch')
  await expect(get('.catch-notice')).toContainText('меняйте полосу')
  const [left, right] = await points('.catch-pad button')
  const lanes = await points('.catch-lane')
  // An intentional choice of the initial lane counts once, even before
  // a directional command. Staying there must not send duplicate packets.
  await hit(lanes[2])
  await hit(lanes[2])
  await until(() => sent.length > 0)
  assert.deepEqual(sent, [[2, 1]])
  await sleep(70)
  await touch('touchStart', left)
  await touch('touchStart', left, right)
  await release()
  await until(() => sent.length === 3)
  assert.deepEqual(sent, [
    [2, 1],
    [1, 2],
    [2, 3],
  ])
  await sleep(260)
  assert.equal(sent.length, 3)
  // Second thumb grabs the board even while the first holds the pad.
  // Advancing the first pointer must not bring its old repeat timer back.
  await touch('touchStart', left)
  await until(() => sent.length === 4)
  await touch('touchStart', left, lanes[4])
  await sleep(235)
  await touch('touchMove', left, { ...lanes[3], id: lanes[4].id })
  await until(() => sent.length >= 6)
  await release()
  assert.deepEqual(sent.slice(3), [
    [1, 4],
    [4, 5],
    [3, 6],
  ])
  // Reverse the order. The old drag must not reclaim control on movement.
  await sleep(70)
  await touch('touchStart', lanes[2])
  await until(() => sent.length === 7)
  await touch('touchStart', lanes[2], right)
  await touch('touchMove', { ...lanes[0], id: lanes[2].id }, right)
  await until(() => sent.length >= 9)
  await release()
  assert.deepEqual(sent.slice(6), [
    [2, 7],
    [3, 8],
    [4, 9],
  ])
  await leave()
}

async function snake() {
  await play('snake')
  // An L-shaped swipe during countdown reserves both turns. First up,
  // then right. On reaching the fourth tile on that row a physical key
  // or pad can request a second corner with 200 ms RTT.
  const [center] = await points('.wg-snake')
  await touch('touchStart', center)
  await touch('touchMove', { ...center, y: center.y - 55 })
  await touch('touchMove', { ...center, x: center.x + 60, y: center.y - 55 })
  await release()
  await expect(get('.wg-turn:not(.wg-danger)')).toHaveCount(2)
  await until(() => game.tick === 1)
  assert.equal(game.dir, 0)
  assert.deepEqual(game.queued, [1])
  await until(() => game.tick === 2)
  assert.equal(game.dir, 1)
  const [up] = await points('.wg-pad [data-slot="0"]')
  await until(() => game.tick === 4)
  // The key pair is sent after the upcoming tick's cutoff, to turn just
  // as the head is vertically aligned with the first piece of food.
  await sleep(175)
  await hit(up)
  await press('ArrowRight')
  await until(() => game.tick >= 7)
  const pickup = packets.find((s) => s.tick === 6)
  assert.equal(pickup.count, 1)
  assert(pickup.power)
  assert.deepEqual(pickup.queued, [1])
  assert.equal(game.dir, 1)
  assert.deepEqual(sent, [
    [0, 1],
    [1, 2],
    [0, 3],
    [1, 4],
  ])
  await leave()
}

async function snow() {
  const { token } = app.store.login().result
  rival = io(host, { transports: ['websocket'], extraHeaders: { Cookie: 'wlgtree=' + token } })
  let received, fired, duration
  rival.on('game:echo', (reply) => reply())
  rival.on('game', (g) => {
    if (g.turn !== 3) return
    if (g.target >= 0 && !received) {
      received = performance.now()
      setTimeout(() => {
        fired = performance.now()
        rival.emit('game:move', g.id, g.target, g.turn)
      }, 230)
    } else if (g.hit === true) duration = performance.now() - fired
  })
  await once(rival, 'connect')
  rival.emit('game:start', 'snow')
  await play('snow')
  const cells = await points('.wg-snow button')
  await get('.wg-target').waitFor()
  const target = game.target
  await touch('touchStart', cells[target])
  await until(() => game.mine === 1)
  await release()
  await get('.wg-target').waitFor()
  assert.deepEqual(sent, [[target, 1]])
  // No second shot if a finger stays down until after the visible timer.
  const end = game.remaining
  await get('.wg-target').waitFor({ state: 'hidden', timeout: end + 300 })
  await hit(cells[target])
  assert.equal(sent.length, 1)
  // The actual browser's echo takes 200 ms. The local rival gets no credit.
  // Its first correct throw must leave the measured window for our response.
  await until(() => game.turn === 3 && game.theirs === 1)
  assert.ok(duration >= 135 && duration < 600, 'Close race settled after ' + duration + ' ms')
  assert.equal(sent.length, 1)
  await leave()
}

try {
  await setup()
  if (!(await memory())) assert(await memory())
  await lights()
  await match()
  await sled()
  await snake()
  await snow()
  assert.deepEqual(errors, [])
  console.log(
    'Passed at +200 ms RTT: two-thumb pairs, queued hint, replay guard, restore during tap, early group, network change, center lane, pad and drag takeover, L-swipe, queued pickup, snow press, deadline and compensated duel',
  )
} finally {
  clearTimeout(deadline)
  rival?.disconnect()
  await browser.close()
  await app.close()
}
