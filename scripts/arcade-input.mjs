// Real touch contacts (including two thumbs), with 100 ms delay per direction.
// Test the isolated server and local snake. No moves are injected over the wire.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { io } from 'socket.io-client'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { matchPlans } from '../shared/match-input.mjs'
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
  receipts = [],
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
  // Match the exact MP3 before decodeAudioData detaches its bytes. A download
  // alone, a silent buffer or the shared snow thud is not a themed impact.
  const sounds = ['bets', 'casino', 'gust', 'syberia'].map((topic) => {
    const bytes = readFileSync('dist/sounds/duel-' + topic + '.mp3')
    return [topic, bytes.length, bytes.toString('base64')]
  })
  await page.addInitScript((sounds) => {
    const topics = new WeakMap()
    const { decodeAudioData } = BaseAudioContext.prototype
    const { start } = AudioBufferSourceNode.prototype
    window.impacts = []
    BaseAudioContext.prototype.decodeAudioData = function (bytes, ...args) {
      const clip = sounds.find(
        ([, size, data]) => bytes.byteLength === size && new Uint8Array(bytes).toBase64() === data,
      )
      const ready = decodeAudioData.call(this, bytes, ...args)
      if (clip)
        ready.then(
          (buffer) => {
            if (buffer.getChannelData(0).some((sample) => Math.abs(sample) > 0.01))
              topics.set(buffer, clip[0])
          },
          () => {},
        )
      return ready
    }
    AudioBufferSourceNode.prototype.start = function (...args) {
      const result = start.apply(this, args)
      const topic = topics.get(this.buffer)
      if (topic && this.context.state === 'running') window.impacts.push(topic)
      return result
    }
  }, sounds)
  await page.route('**/*', (r) =>
    new URL(r.request().url()).origin === host ? r.continue() : r.abort(),
  )
  await page.routeWebSocket('**/socket.io/**', (client) => {
    const server = client.connectToServer()
    client.onMessage((msg) => {
      if (typeof msg === 'string' && msg.startsWith('42["game:move",'))
        sent.push(JSON.parse(msg.slice(2)).slice(2))
      if (typeof msg === 'string' && msg.startsWith('42["game:snake",'))
        receipts.push(JSON.parse(msg.slice(2)).slice(1))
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

async function warmup() {
  sent.length = 0
  // The drill must still show the hit if its sample fails. The match below
  // needs the same file again, so a failed decode cannot poison the cache.
  await page.route('**/sounds/duel-casino.mp3', (route) => route.abort(), { times: 1 })
  await page.setViewportSize({ width: 320, height: 568 })
  await tap('.wg-choice[data-kind=snow]')
  const drill = get('.duel-drill')
  const target = drill.locator('[data-target]')
  await target.tap()
  await expect(drill.locator('[data-result=hit][data-topic=bets] .duel-splat')).toBeVisible()
  await page.setViewportSize({ width: 568, height: 320 })
  await target.waitFor()
  const number = await target.locator('span').textContent()
  await press(number.trim())
  await expect(drill.locator('[data-result=hit][data-topic=casino] .duel-splat')).toBeVisible()
  assert.deepEqual(sent, [])
  assert.equal(game.searching, true)
  await leave()
  await page.setViewportSize({ width: 390, height: 844 })
}

async function virtualPad() {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await play('lights')
  const cells = get('.wg-lights button')
  const held = get('.wg-pad [data-held]')
  const [up, right, down, left, action] = await points('.wg-pad [data-slot]')
  const slide = (point) => touch('touchMove', { ...point, id: right.id })
  await touch('touchStart', right)
  await expect(held).toHaveAttribute('data-slot', '1')
  await expect(cells.nth(2)).toBeFocused() // held from the left edge to the right
  const reduced = await held.evaluate((b) =>
    [getComputedStyle(b, '::before'), getComputedStyle(b.querySelector('svg'))].every(
      (style) => style.scale === 'none' || style.scale === '1',
    ),
  )
  assert(reduced, 'Press feedback should remain still with reduced motion')
  await slide(action)
  await expect(held).toHaveCount(0)
  await slide(left)
  await slide({ x: 8, y: left.y })
  await release()
  await sleep(350)
  await expect(held).toHaveCount(0)
  await expect(cells.nth(1)).toBeFocused()

  await touch('touchStart', down)
  await touch('touchCancel')
  await sleep(350)
  await expect(cells.nth(4)).toBeFocused()
  await expect(held).toHaveCount(0)
  await page.mouse.move(up.x, up.y)
  await page.mouse.down()
  await page.mouse.move(right.x, right.y)
  await expect(held).toHaveAttribute('data-slot', '1')
  await page.mouse.move(8, 8)
  await page.mouse.up()
  await expect(held).toHaveCount(0)
  await expect(cells.nth(2)).toBeFocused()
  assert.deepEqual(sent, [], 'Sliding across the action button must never select a tile')

  await page.keyboard.down('ArrowDown')
  await expect(get('.wg-pad [data-keyboard]')).toHaveAttribute('data-slot', '2')
  await page.keyboard.up('ArrowDown')
  await expect(get('.wg-pad [data-keyboard]')).toHaveCount(0)
  await press('Home')
  await expect(cells.nth(3)).toBeFocused()
  await press('Control+End')
  await expect(cells.nth(8)).toBeFocused()
  await touch('touchStart', left)
  await press('Tab')
  await expect(held).toHaveCount(0)
  await sleep(350)
  await expect(cells.nth(6)).not.toBeFocused()
  await release()
  await get('.wg-pad [data-slot="0"]').focus()
  await press('g')
  await expect(cells.nth(7)).toBeFocused()
  await press('g')
  await press('Control+End')
  await touch('touchStart', left)
  await press('g')
  await get('.wg-pad').waitFor({ state: 'detached' })
  await release()
  await sleep(350)
  await expect(cells.nth(7)).toBeFocused()
  await press('g')
  await get('.wg-pad').waitFor()
  await expect(held).toHaveCount(0)
  // Rotating the phone must cancel the hold in the new layout.
  await press('Home')
  await touch('touchStart', right)
  await expect(cells.nth(7)).toBeFocused()
  await page.setViewportSize({ width: 640, height: 360 })
  await expect(held).toHaveCount(0)
  await sleep(350)
  await release()
  await expect(cells.nth(7)).toBeFocused()
  const [sideKey] = await points('.wg-pad [data-slot="1"]')
  await hit(sideKey)
  await expect(cells.nth(8)).toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })
  await press('ArrowLeft')
  await tap('.wg-pad [data-slot="action"]')
  await until(() => game.turn === 1)
  assert.deepEqual(sent, [[7, 0]])
  await leave()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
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
  // The final pair now remains on screen for its flip. Wait on animation
  // frames, since locator retry backoff can outrun the Replay guard itself.
  await page.waitForFunction(() => !!document.querySelector('.wg-final[data-result="win"]'))
  await press('Enter')
  await sleep(350)
  await expect(get('.wg-final')).toHaveAttribute('data-result', 'win')
  assert.equal(game.hintUsed, true)
  // Start the harder run from the result. Lobby and Replay must keep
  // that difficulty until the player switches back.
  await tap('.wg-challenge')
  await get('.wg-memory').waitFor()
  assert.equal(game.medal, true)
  assert.equal(game.moves, 15)
  await leave()
  await expect(get('.wg-medal')).toHaveAttribute('aria-pressed', 'true')
  await tap('.wg-normal')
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
  await expect(get('.wg-lights .lights-miss').first()).toBeVisible()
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

// Capture the first committed pending state in the page itself. This avoids
// racing the 200 ms round trip with multiple Playwright assertions.
async function observePending(selector) {
  const record = await get(selector).evaluateHandle((board) => {
    const snapshot = {}
    const observer = new MutationObserver(() => {
      if (board.dataset.phase === 'pending') {
        snapshot.clean = !board.querySelector('.duel-splat, .duel-effect')
        snapshot.sounds = window.impacts.slice()
        observer.disconnect()
        return
      }
      if (board.getAttribute('aria-busy') !== 'true') return
      const buttons = Array.from(board.children)
      snapshot.pending = buttons.flatMap((b, i) => (b.hasAttribute('data-pending') ? [i] : []))
      snapshot.lit = buttons.map((b) => b.getAttribute('aria-pressed') === 'true')
      snapshot.blocked = board.hasAttribute('data-blocked')
      snapshot.note = document.querySelector('.memory-note, .match-result')?.textContent
      snapshot.closed = buttons.filter(
        (b) => b.hasAttribute('data-pending') && b.classList.contains('wg-back'),
      ).length
      observer.disconnect()
    })
    observer.observe(board, { attributes: true, attributeFilter: ['aria-busy', 'data-phase'] })
    return snapshot
  })
  return async () => {
    const result = await record.jsonValue()
    await record.dispose()
    return result
  }
}

async function lampContacts() {
  await play('lights')
  const buttons = get('.wg-lights button')
  const cells = await points('.wg-lights button')
  const center = cells[4]
  const { x, width } = await buttons.nth(4).boundingBox()
  const right = x + width
  const projected = game.lamps.map((v, i) => ([1, 3, 4, 5, 7].includes(i) ? !v : v))
  // Two overlapping crosses affect the centre and the right tile twice.
  async function forecast(active) {
    await expect(get('.wg-lights[data-planning]')).toHaveCount(active ? 1 : 0)
    await expect(get('.lights-forecast[data-count="2"]')).toHaveCount(active ? 1 : 0)
    await expect(get('.wg-lights [data-effect="same"]')).toHaveCount(active ? 2 : 0)
  }
  for (const returnToStart of [false, true]) {
    await touch('touchStart', center)
    await touch('touchMove', { ...cells[5], id: center.id })
    await forecast(true)
    if (returnToStart) await touch('touchMove', center)
    await release()
    await forecast(false)
  }
  await buttons.nth(4).focus()
  await page.keyboard.down('p')
  await press('ArrowRight')
  await forecast(true)
  await page.keyboard.up('p')
  await forecast(false)
  await page.mouse.move(center.x, center.y)
  await page.mouse.down()
  await page.mouse.move(cells[5].x, cells[5].y)
  await forecast(true)
  await page.mouse.move(center.x, center.y)
  await page.mouse.up()
  await forecast(false)
  await sleep(220)
  assert.deepEqual(sent, [])
  assert.equal(game.turn, 0)
  const read = await observePending('.wg-lights')
  await touch('touchStart', { ...center, x: right - 3 })
  await expect(buttons.nth(4)).toHaveAttribute('data-target', 'true')
  await expect(get('.wg-lights [data-neighbor]')).toHaveCount(4)
  assert.deepEqual(sent, [])
  // Drift four CSS pixels beyond the edge and immediately tap again.
  await touch('touchMove', { ...center, x: right + 4 })
  await release()
  await until(() => sent.length === 1)
  assert.deepEqual(sent, [[4, 0]], 'Edge release should activate the original lamp')
  await hit(center)
  await until(() => game.turn === 1)
  const snapshot = await read()
  assert.deepEqual(snapshot.pending, [4])
  assert.deepEqual(snapshot.lit, projected)
  assert.deepEqual(game.lamps, projected)
  await expect(get('.wg-lights')).toHaveAttribute('aria-busy', 'false')
  await sleep(120)
  assert.deepEqual(sent, [[4, 0]])
  await leave()
}

async function groupPreview() {
  await play('match')
  const cells = await points('.wg-match button')
  const plans = matchPlans(game).cells
  const group = plans.find((plan) => plan?.join)?.group ?? game.choices[0]
  const first = group[0]
  const pointsExpected = group.length * (game.board[first] === game.bonus ? 2 : 1)
  // The keyboard may already be on a scoring group on entry.
  const other = cells.findIndex((_, i) => !group.includes(i))
  if (other >= 0) {
    await get('.wg-match button').nth(other).focus()
    await expect(get('.wg-match button').nth(first)).not.toHaveClass(/match-group/)
  }
  const start = cells[first]
  await touch('touchStart', start)
  await expect(get('.wg-match .match-group')).toHaveCount(group.length)
  const join = plans[first].join
  if (join) {
    const marked = await get('.wg-match button').evaluateAll((buttons) =>
      buttons.flatMap((b, i) => (b.hasAttribute('data-join') ? [i] : [])),
    )
    assert.deepEqual(
      marked,
      [...join.source].sort((a, b) => a - b),
    )
  }
  await touch('touchMove', { ...start, x: start.x + (first % 6 < 3 ? 36 : -36) })
  await expect(get('.wg-match .match-group')).toHaveCount(0)
  await release()
  assert.deepEqual(sent, [])
  const read = await observePending('.wg-match')
  await touch('touchStart', cells[first])
  await expect(get('.wg-match .match-group')).toHaveCount(group.length)
  await expect(get('.match-result')).toContainText('+' + pointsExpected + ' →')
  assert.deepEqual(sent, [])
  await release()
  await until(() => game.turn === 1)
  const snapshot = await read()
  assert.deepEqual(
    snapshot.pending,
    [...group].sort((a, b) => a - b),
  )
  assert.ok(snapshot.note.startsWith('+' + pointsExpected + ' →'))
  assert.equal(game.gain, pointsExpected)
  await expect(get('.wg-match')).toHaveAttribute('aria-busy', 'false')
  await expect(get('.wg-match .match-group')).toHaveCount(0)
  assert.deepEqual(sent, [[first, 0]])
  await leave()
}

async function memoryMiss() {
  await play('memory')
  const cells = await points('.wg-memory button')
  for (let i = 0; i < 4; i += 2) {
    await pair(cells[i], cells[i + 1])
    await until(() => game.tries === i / 2 + 1)
    if (game.blocked) break
    await get('.wg-memory[aria-busy=false]').waitFor()
  }
  // Even two lucky pairs guarantee a miss on demand. Spend the earned
  // hint, then deliberately pick a different card from the visible match.
  if (!game.blocked) {
    assert(game.hintReady)
    await hit(cells[4])
    await press('h')
    await expect(get('.memory-preview')).toBeVisible()
    await hit(cells[game.hint === 5 ? 6 : 5])
    await until(() => game.blocked)
  }
  const turn = game.turn
  const checkpoint = sent.length
  const read = await observePending('.wg-memory[data-blocked][aria-busy=false]')
  await page.waitForFunction(() => document.querySelector('.wg-memory[data-blocked][data-buffering]'))
  await hit(cells[7])
  await until(() => game.first === 7)
  const snapshot = await read()
  assert.equal(snapshot.blocked, true)
  await expect(get('.wg-memory .wg-back .memory-mark')).toHaveCount(2)
  assert.deepEqual(snapshot.pending, [7])
  assert.equal(snapshot.closed, 1)
  assert.equal(snapshot.note, 'Следующая карта — 8')
  assert.equal(game.turn, turn)
  assert.equal(game.tries, turn)
  assert.deepEqual(sent.slice(checkpoint), [[7, turn]])
  await expect(get('.wg-memory button').nth(7)).toHaveClass(/wg-face/)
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
  await sleep(70)
  await press('1')
  await press('1')
  await press('5')
  await until(() => sent.length >= 11)
  await expect(get('.catch-lane').last()).toHaveAttribute('aria-pressed', 'true')
  assert.deepEqual(sent.slice(9), [
    [0, 10],
    [4, 11],
  ])
  await leave()
}

async function snake() {
  const before = app.store.me(id).coins
  await play('snake')
  const round = game.request
  assert.equal(game.snakeSeed, game.snakeSeed >>> 0)
  const board = get('.wg-snake')
  await board.evaluate((node) => {
    const steps = (window.snakeSteps = [])
    const read = () => {
      const { tick, head, ack } = node.dataset
      steps[Number(tick)] = { head: Number(head), ack: Number(ack), at: performance.now() }
    }
    read()
    new MutationObserver(read).observe(node, { attributes: true, attributeFilter: ['data-tick'] })
  })
  // An L-shaped swipe during countdown reserves both turns. First up,
  // then right. On reaching the fourth tile on that row a physical key
  // or pad can request a second corner with 200 ms RTT.
  const [center] = await points('.wg-snake')
  await touch('touchStart', center)
  await touch('touchMove', { ...center, y: center.y - 55 })
  await touch('touchMove', { ...center, x: center.x + 60, y: center.y - 55 })
  await release()
  await expect(get('.wg-turn:not(.wg-danger)')).toHaveCount(2)
  const [up] = await points('.wg-pad [data-slot="0"]')
  // The local clock runs without subtracting the 100 ms transport delay.
  // Wait past the fifth glide's late-turn window to reserve ticks 6 and 7.
  await page.waitForFunction(() => performance.now() - window.snakeSteps[4]?.at >= 205)
  await hit(up)
  await press('ArrowRight')
  await page.waitForFunction(() => window.snakeSteps[7])
  const steps = await page.evaluate(() => window.snakeSteps.slice(0, 8))
  assert.deepEqual(
    steps.map((s) => s.head),
    [77, 65, 66, 67, 68, 69, 57, 58],
  )
  assert.equal(steps[1].ack, 2)
  assert.equal(steps[6].ack, 4)
  await expect(get('.wg-track')).toContainText('1/10')
  await expect(board.locator('.wg-power')).toBeVisible()
  const fuse = get('.wg-streak[role=meter]')
  await expect(fuse).toHaveAttribute('aria-valuemax', '12')
  await expect(fuse.locator('.wg-fuse-tip')).toBeVisible()
  const remaining = Number(await fuse.getAttribute('aria-valuenow'))
  assert.ok(remaining > 0 && remaining <= 12)
  await leave()
  await until(() => lastLeave === round)
  assert.deepEqual(sent, [], 'snake turns must remain local')
  assert.deepEqual(receipts, [], 'leaving a round must not submit a score')
  assert.deepEqual(
    packets.map((p) => p.tick),
    [0],
    'only the initial board crosses the network',
  )
  assert.equal(app.store.me(id).coins, before)
}

async function snow() {
  await page.evaluate(() => (window.impacts.length = 0))
  const { token } = app.store.login().result
  rival = io(host, { transports: ['websocket'], extraHeaders: { Cookie: 'wlgtree=' + token } })
  let received, fired, duration
  rival.on('game:echo', (reply) => reply())
  rival.on('game', (g) => {
    // Let the opponent hit Casino after our intentional gutter miss.
    // This covers their splash without another round or a synthetic result.
    if (g.turn === 5 && g.rivalMissed && g.target >= 0) {
      rival.emit('game:move', g.id, g.target, g.turn)
      return
    }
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
  async function checkTarget(topic, caption, fullName = caption) {
    const tile = get('.wg-target[data-topic=' + topic + ']')
    await tile.waitFor()
    const target = await tile.evaluate((el) => {
      const art = el.querySelector('img.duel-poster')
      const label = el.querySelector('.duel-topic')
      const poster = art.getBoundingClientRect()
      const cell = el.getBoundingClientRect()
      return {
        src: art.src,
        bounds: [poster.left - cell.left, poster.top - cell.top, poster.width, poster.height],
        label: label.textContent.trim(),
        name: el.getAttribute('aria-label'),
        visible: !!label.offsetWidth,
        clear: poster.bottom <= label.getBoundingClientRect().top + 0.5,
        fixed: getComputedStyle(art).animationName === 'none',
        warning: !!el.querySelector('.duel-deadline'),
        clean: !el.querySelector('.duel-splat, .duel-effect'),
      }
    })
    assert.equal(target.label, caption)
    assert(target.name.includes(fullName), target.name)
    assert(target.fixed && target.warning && target.clean, 'Only the deadline moves while aiming')
    if (topic !== 'syberia') assert(target.visible)
    if (target.visible) assert(target.clear, 'Caption overlapped the artwork')
    return target
  }

  async function checkHit(topic, target, seat = 'self') {
    const selector = '.wg-snow [data-topic=' + topic + '][data-hit=' + seat + ']'
    // This state lasts only until the next target. Sample both layers on
    // the same frame and wait for actual decoded images, not just IMG tags.
    const snapshot = await page.waitForFunction(
      (selector) => {
        const tile = document.querySelector(selector)
        const art = tile?.querySelector('.duel-poster')
        const splash = tile?.querySelector('img.duel-splat')
        const effect = tile?.querySelector('.duel-effect')
        if (!splash?.naturalWidth || (tile.dataset.topic !== 'gust' && !art?.naturalWidth)) return false
        const cell = tile.getBoundingClientRect()
        const poster = art?.getBoundingClientRect() ?? cell
        const snow = splash.getBoundingClientRect()
        const x = poster.left + poster.width / 2
        const y = poster.top + poster.height / 2
        return {
          src: art?.src,
          bounds: [poster.left - cell.left, poster.top - cell.top, poster.width, poster.height],
          fixed: !art || getComputedStyle(art).animationName === 'none',
          effect: effect?.dataset.effect,
          still: effect && getComputedStyle(effect).display === 'none' && !splash.getAnimations().length,
          covered: x > snow.left && x < snow.right && y > snow.top && y < snow.bottom,
          visible:
            getComputedStyle(splash).visibility === 'visible' && +getComputedStyle(splash).opacity > 0,
        }
      },
      selector,
      { timeout: 1600 },
    )
    const hit = await snapshot.jsonValue()
    await snapshot.dispose()
    assert.equal(hit.effect, topic)
    assert(hit.still, topic + ' effect ignored reduced motion')
    if (topic === 'gust') assert.equal(hit.src, undefined, 'Gust portrait remained on hit')
    else {
      assert.equal(hit.src, target.src, topic + ' changed art after hit')
      assert(
        hit.bounds.every((px, i) => Math.abs(px - target.bounds[i]) < 1),
        topic + ' jumped on hit',
      )
    }
    assert(hit.fixed && hit.covered && hit.visible, topic + ' missing snow over the target')
  }
  const bets = await checkTarget('bets', 'Ставки')
  const target = game.target
  const read = await observePending('.wg-snow')
  await touch('touchStart', cells[target])
  await until(() => game.mine === 1)
  await release()
  await checkHit('bets', bets)
  assert.deepEqual(await read(), { clean: true, sounds: [] }, 'Impact before confirmation')
  await expect(get('.wg-feedback')).toContainText('Ставки в бан!')
  const casino = await checkTarget('casino', 'Казино')
  assert.notEqual(casino.src, bets.src)
  assert.deepEqual(sent, [[target, 1]])
  // No second shot if a finger stays down until after the visible timer.
  const end = game.remaining
  await get('.wg-target').waitFor({ state: 'hidden', timeout: end + 300 })
  await hit(cells[target])
  assert.equal(sent.length, 1)
  assert.equal(await get('.wg-snow :is(.duel-splat, .duel-effect)').count(), 0)
  // The actual browser's echo takes 200 ms. The local rival gets no credit.
  // Its first correct throw must leave the measured window for our response.
  await get('.wg-target[data-topic=gust]').waitFor()
  await until(() => game.turn === 3 && game.theirs === 1)
  assert.ok(duration >= 135 && duration < 600, 'Close race settled after ' + duration + ' ms')
  // Gust's portrait is replaced by the snow itself. It must not be animated
  // or kept underneath the splash like the three inanimate targets.
  await checkHit('gust', null, 'rival')
  assert.equal(sent.length, 1)
  // Aim one quarter and three quarters of the way through the gap.
  // The target has no larger hit box than any competing cell.
  for (const fraction of [0.23, 0.77]) {
    const turn = fraction < 0.5 ? 4 : 5
    await until(() => game.turn === turn && game.target >= 0)
    const cell = game.target
    const art =
      turn === 4
        ? await checkTarget('syberia', 'Syberia 3', 'Прохождение Syberia 3')
        : await checkTarget('casino', 'Казино')
    if (turn === 4) {
      assert.notEqual(art.src, bets.src)
      assert.notEqual(art.src, casino.src)
      await expect(get('.wg-feedback')).toContainText('Прохождение Syberia 3')
    }
    const direction = cell % 3 === 2 ? -1 : 1
    const side = cell + direction
    const dx = Math.abs(cells[side].x - cells[cell].x)
    const { width } = await get('.wg-target').boundingBox()
    const gap = dx - width
    assert.ok(gap >= 4)
    await hit({ ...cells[cell], x: cells[cell].x + direction * (width / 2 + fraction * gap) })
    await until(() => sent.length === turn - 2)
    assert.deepEqual(sent.at(-1), [fraction < 0.5 ? cell : side, turn])
    if (turn === 4) {
      await until(() => game.mine === 2)
      await checkHit('syberia', art)
      await expect(get('.wg-feedback')).toContainText('Завтра, чат!')
    } else {
      await until(() => game.theirs === 2)
      await checkHit('casino', art, 'rival')
    }
  }
  // One sound per confirmed hit, including both rival hits. No sound for
  // the expired Casino target or our off-centre throw at the last one.
  const sounds = () => page.evaluate(() => window.impacts)
  const expected = ['bets', 'gust', 'syberia', 'casino']
  await expect.poll(sounds).toEqual(expected)
  await tap('.wg-sound')
  await expect(get('.wg-sound')).toHaveAttribute('aria-pressed', 'false')
  const muted = await checkTarget('bets', 'Ставки')
  await hit(cells[game.target])
  await until(() => game.mine === 3)
  await checkHit('bets', muted)
  await get('.wg-target').waitFor()
  assert.deepEqual(await sounds(), expected, 'Muted hit played a clip')
  await leave()
}

try {
  await setup()
  if (process.argv.includes('--snake')) {
    await snake()
    assert.deepEqual(errors, [])
    console.log(
      'Snake passed at +200 ms RTT: L-swipe, pad, keyboard, 1 initial board, no turns or receipt on exit',
    )
  } else {
    await warmup()
    await virtualPad()
    if (!(await memory())) assert(await memory())
    await lights()
    await match()
    await lampContacts()
    await groupPreview()
    await memoryMiss()
    await sled()
    await snake()
    await snow()
    assert.deepEqual(errors, [])
    console.log(
      'Passed at +200 ms RTT: directional holds and slides, cancel, keyboard focus, reduced motion, two-thumb pairs, queued hint, replay guard, restore during tap, early group, edge release, drag rejection, lamp projection, double tap, group preview, buffered card after miss, network change, center lane, pad and drag takeover, L-swipe, queued pickup, all four snow targets and sounds, mute, player and rival splashes, deadline and compensated duel',
    )
  }
} catch (error) {
  console.error('Browser errors:', errors)
  console.error('Visible panel:', await page.locator('.wg-games').allTextContents())
  throw error
} finally {
  clearTimeout(deadline)
  rival?.disconnect()
  await browser.close()
  await app.close()
}
