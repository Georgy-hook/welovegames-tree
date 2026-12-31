// Play every game to a real server result. No time travel, seeded decks, or
// fabricated incoming packets. Optional --capture writes only to work/arcade.
// Use --snake for the short, isolated contact and swallow regression.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { kinds, coinLimit } from '../shared/arcade.mjs'
import { targetTheme } from '../shared/duel.mjs'
import { HINT } from '../shared/lights.mjs'
import { ahead, project, steerAt } from '../shared/snake.mjs'
import { snakeSimulation } from '../shared/snakeRound.mjs'
import { clips } from '../src/music/fxClips.js'
import { lightSamples } from '../src/games/lightsFeedback.js'
import { matchSamples } from '../src/games/matchFeedback.js'
import { choose, detours, toggle } from './arcade-strategy.mjs'
import { launchGraphics } from './graphics-browser.mjs'

const capture = process.argv.includes('--capture')
const desktop = process.argv.includes('--desktop')
const slow = process.argv.includes('--slow')
const snakeOnly = process.argv.includes('--snake')
const viewport = desktop ? { width: 1366, height: 768 } : { width: 390, height: 844 }
const timeout = setTimeout(
  () => {
    throw Error('Arcade test timed out')
  },
  slow ? 420000 : 260000,
)
// Only this fixture can stand in for the Twitch CDN. In the slow run keep
// the same catalog but let the real fallback deal with an unavailable face.
const emote = {
  key: 'twitch_qa',
  name: 'wlgLove',
  image: 'https://static-cdn.jtvnw.net/emoticons/v2/qa/static/light/3.0',
  rarity: 'common',
  price: 36,
}
const flavors = ['pizza', 'dodo', 'gg', 'twitch']
const memoryClips = ['flip', 'miss', 'pair', 'double', 'triple', 'frost'].map((name) => 'memory-' + name)
const snakeClips = ['eat', 'gold', 'shield', 'save', 'snow', 'leaf'].map((name) => 'snake-' + name)
const app = createGameServer({ dbPath: ':memory:', extras: [emote], twitch: () => false })
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const host = 'http://127.0.0.1:' + app.server.address().port
const browser = await launchGraphics({ args: ['--mute-audio'] })
const page = await browser.newPage({
  viewport,
  locale: 'ru-RU',
  deviceScaleFactor: desktop ? 1 : 2,
  hasTouch: !desktop,
  isMobile: !desktop,
})
const { id, token } = app.store.login().result
const baseline = app.store.me(id).coins
let g,
  rival,
  earned = 0
const errors = []
const get = (s) => page.locator(s)
const press = (key) => page.keyboard.press(key)
const interact = (target) => (desktop ? target.click() : target.tap())
const tap = (s) => interact(get(s))
const take = async (name, delay = 0) => {
  if (!capture) return
  if (delay) await sleep(delay)
  await page.screenshot({ path: 'work/arcade/' + (desktop ? 'desktop-' : 'phone-') + name + '.png' })
}

const snakeContacts = new Map()
const snakeWire = { inbound: [], outbound: [], start: 0 }
function outgoing(payload) {
  if (typeof payload !== 'string' || !payload.startsWith('42["game:')) return
  const [event, ...args] = JSON.parse(payload.slice(2))
  if (
    (event === 'game:start' && args[0] === 'snake') ||
    event === 'game:snake' ||
    (g?.kind === 'snake' && (event === 'game:move' || event === 'game:sync'))
  )
    snakeWire.outbound.push([event, ...args])
}
function inspect(payload) {
  if (typeof payload === 'string' && payload.startsWith('42["game",')) {
    g = JSON.parse(payload.slice(2))[1]
    if (g.kind === 'snake') {
      if (!g.result) snakeWire.start = performance.now()
      snakeWire.inbound.push(g)
    }
  }
}
async function until(test, ms = 6500) {
  const end = Date.now() + ms
  while (!test()) {
    if (Date.now() > end) throw Error('Timed out waiting for ' + test + ' after ' + JSON.stringify(g))
    await sleep(12)
  }
}
async function next(before) {
  await until(() => g !== before)
}

async function openArcade() {
  const button = get('.shortcut.games')
  await button.waitFor()
  const start = performance.now()
  await interact(button)
  await get('.wg-choice:enabled').first().waitFor()
  await expect(get('.wg-choice:enabled')).toHaveCount(kinds.length)
  console.log('Arcade ready in %d ms', Math.round(performance.now() - start))
}

async function setup() {
  page.setDefaultTimeout(slow ? 45000 : 9500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.context().addCookies([{ name: 'wlgtree', value: token, url: host, httpOnly: true }])
  await page.route('**/*', (r) =>
    new URL(r.request().url()).origin === host ? r.continue() : r.abort(),
  )
  if (!slow)
    await page.route(emote.image, (r) =>
      r.fulfill({ path: 'dist/hud/love.webp', headers: { 'Access-Control-Allow-Origin': host } }),
    )
  if (slow) {
    await page.routeWebSocket('**/socket.io/**', (client) => {
      const server = client.connectToServer()
      client.onMessage((msg) => {
        outgoing(msg)
        setTimeout(() => server.send(msg), 100)
      })
      server.onMessage((msg) =>
        setTimeout(() => {
          inspect(msg)
          client.send(msg)
        }, 100),
      )
    })
  } else
    page.on('websocket', (ws) => {
      ws.on('framereceived', ({ payload }) => inspect(payload))
      ws.on('framesent', ({ payload }) => outgoing(payload))
    })
  const samples = [
    ...flavors.map((f) => 'catch-' + f),
    ...snakeClips,
    ...memoryClips,
    ...lightSamples,
    ...matchSamples,
  ].map((name) => {
    const bytes = readFileSync('dist/sounds/' + name + '.mp3')
    return [name, bytes.length, bytes.toString('base64')]
  })
  await page.addInitScript(
    ({ id, desktop, clips, samples }) => {
      localStorage.setItem('guide-' + id, '1')
      localStorage.setItem('lang', 'ru')
      localStorage.setItem('valley-time', 'manual:0')
      localStorage.setItem('virtualPad', desktop ? 'off' : 'on')
      localStorage.setItem('paradeMode', 'off')
      const start = AudioBufferSourceNode.prototype.start
      const byOffset = new Map(Object.entries(clips).map(([name, [offset]]) => [offset, name]))
      // Local one-shots all start at offset zero. Identify the actual bytes
      // before decode detaches them and only count starts on non-silent audio.
      const byBuffer = new WeakMap()
      window.decodedSamples = []
      const decode = BaseAudioContext.prototype.decodeAudioData
      BaseAudioContext.prototype.decodeAudioData = function (bytes, ...args) {
        const sample = samples.find(
          ([, size, data]) => bytes.byteLength === size && new Uint8Array(bytes).toBase64() === data,
        )
        const ready = decode.call(this, bytes, ...args)
        if (sample)
          ready.then(
            (buffer) => {
              if (buffer.getChannelData(0).some((n) => Math.abs(n) > 0.01)) {
                byBuffer.set(buffer, sample[0])
                window.decodedSamples.push(sample[0])
              }
            },
            () => {},
          )
        return ready
      }
      window.cues = []
      window.roundURLs = new Set()
      const makeURL = URL.createObjectURL
      const revokeURL = URL.revokeObjectURL
      URL.createObjectURL = (blob) => {
        const url = makeURL(blob)
        if (blob?.type === 'image/webp') window.roundURLs.add(url)
        return url
      }
      URL.revokeObjectURL = (url) => {
        window.roundURLs.delete(url)
        revokeURL(url)
      }
      AudioBufferSourceNode.prototype.start = function (...args) {
        const result = start.apply(this, args)
        const cue = byOffset.get(args[1]) ?? byBuffer.get(this.buffer)
        if (cue) window.cues.push(cue)
        return result
      }
    },
    { id, desktop, clips, samples },
  )
  await page.goto(host)
  await get('.gamebtn.emerald').waitFor()
  await get('.offline').waitFor({ state: 'hidden' })
  if (slow) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 100,
      downloadThroughput: 90000,
      uploadThroughput: 45000,
    })
  }
  await openArcade()
  await expect(get('.wg-sound')).toHaveAttribute('aria-pressed', 'true')
  if (snakeOnly) return tap('.wg-medal')
  await press('m')
  await expect(get('.wg-sound')).toHaveAttribute('aria-pressed', 'false')
  assert.equal(await page.evaluate(() => localStorage.getItem('arcade-sounds')), 'off')
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.wg-poster')].every((i) => i.naturalWidth),
  )
  await take('lobby', 350)
  await rapidLights()
  await tap('.wg-medal')
  await tap('.wg-help')
  // Help opens at the last played game, and wraps from six back to one.
  const first = kinds.indexOf('lights')
  for (const kind of [...kinds.slice(first), ...kinds.slice(0, first)]) {
    await expect(get('.wg-guide')).toBeVisible()
    await expect(get('.wg-games')).toHaveAttribute('data-game', kind)
    if (kind === 'snake') await take('rules', 230)
    assert.equal(g, undefined)
    await press('ArrowRight')
  }
  await press('Escape')
  await get('.wg-lobby').waitFor()
  assert.equal(g, undefined)
}

// Four quick contacts must produce three distinct moves even when the first
// server reply arrives after the last tap. Use real pointer events.
async function rapidLights() {
  await tap('.wg-choice[data-kind=lights]')
  const buttons = get('.wg-lights > button')
  await buttons.first().waitFor()
  await until(() => g?.kind === 'lights')
  const board = g.lamps
  assert.equal(g.distance, 2)
  const centers = await buttons.evaluateAll((items) =>
    items.map((button) => {
      const { x, y, width, height } = button.getBoundingClientRect()
      return [x + width / 2, y + height / 2]
    }),
  )
  const [a, b, c] = detours(g)
  const muted = await page.evaluate(() => window.cues.length)
  for (const index of [a, a, b, c]) {
    const [x, y] = centers[index]
    if (desktop) await page.mouse.click(x, y)
    else await page.touchscreen.tap(x, y)
  }
  await until(() => g.taps === 3)
  await expect(get('.wg-lights [data-pending]')).toHaveCount(0)
  assert.equal(g.turn, 3)
  assert(g.canRestore)
  const duringMute = await page.evaluate((from) => window.cues.slice(from), muted)
  assert(
    !duringMute.some((name) =>
      ['switch', 'light', 'combo', 'bonus', 'pad', ...lightSamples].includes(name),
    ),
  )
  await press('m')
  await expect(get('.wg-sound')).toHaveAttribute('aria-pressed', 'true')
  if (!desktop) {
    await tap('.wg-key[data-slot="1"]')
    await expect.poll(() => page.evaluate(() => window.cues)).toContain('pad')
  }
  await get('.wg-pad-switch').focus()
  await press('r')
  await until(() => g.action === 'restore')
  assert.deepEqual(g.lamps, board)
  await get(desktop ? '.wg-pad-switch' : '.wg-key')
    .first()
    .focus()
  await press('h')
  await until(() => g.hint !== null)
  await expect(get('.wg-lights [data-hint]')).toBeFocused()
  assert.equal(g.turn, 5)
  await tap('.wg-back-button')
  await get('.wg-lobby').waitFor()
  assert.equal(app.store.me(id).coins, baseline)
  g = undefined
}

function turn({ body, food, power, shield, dir }) {
  const seen = new Set([...snakeContacts.values()].map(({ name }) => name))
  // With five or more cells, three right turns bite a non-departing link.
  // The shield must already be active before attempting this.
  if (seen.has('shield') && !seen.has('save') && shield >= 4 && body.length >= 5) return (dir + 1) % 4
  // After a rescue the leaf may skip a rotation until the tail grows back.
  const goal = power && !seen.has(power.kind) ? power.cell : food
  const queue = [{ head: body[0], dir }]
  const occupied = new Set(body.slice(0, -1))
  for (const step of queue) {
    for (const direction of [step.dir, (step.dir + 1) % 4, (step.dir + 3) % 4]) {
      const head = ahead(step.head, direction)
      if (occupied.has(head)) continue
      const first = step.first ?? direction
      if (head === goal) return first
      occupied.add(head)
      queue.push({ head, dir: direction, first })
    }
  }
  return queue[1]?.first ?? dir
}

// Only record what's painted. No game instance, input hook or mock clock in the page.
function watchSnake(board) {
  const rink = board.querySelector('.wg-rink')
  const meals = new WeakMap()
  const effects = (window.snakeEffects = [])
  const trace = (window.snakeTrace = { steps: [], lastVisible: false, lastWithPower: false })
  const read = () => {
    const { tick, head } = board.dataset
    trace.steps.push({ tick: Number(tick), head: Number(head) })
  }
  read()
  new MutationObserver(read).observe(board, { attributes: true, attributeFilter: ['data-tick'] })
  const food = []
  board.addEventListener('animationstart', ({ target, animationName, pseudoElement }) => {
    if (pseudoElement || !target.matches('.wg-power-token')) return
    const layer = target.closest('.wg-power-burst')
    if (!layer?.checkVisibility({ visibilityProperty: true })) return
    const moving = target
      .getAnimations()
      .some((a) => a.animationName === animationName && a.effect.getTiming().duration > 40)
    if (moving) effects.push({ ...layer.dataset, animationName })
  })
  let next = 0
  function sample(now) {
    if (!board.isConnected) return
    requestAnimationFrame(sample)
    if (now < next) return
    next = now + 40
    const snack = rink.querySelector('.wg-food img')
    if (snack && food.at(-1) !== snack) food.push(snack)
    if (snack?.parentElement.hasAttribute('data-last')) {
      trace.lastWithPower ||= !!rink.querySelector('.wg-power')
      trace.lastVisible ||= !!(
        snack.naturalWidth &&
        snack.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
        getComputedStyle(snack.parentElement).boxShadow !== 'none'
      )
    }
    for (const layer of rink.querySelectorAll('.wg-swallow')) {
      if (!meals.has(layer)) {
        const event = { ...layer.dataset, travel: 0 }
        meals.set(layer, event)
        effects.push(event)
      }
      const event = meals.get(layer)
      const field = rink.getBoundingClientRect()
      const joints = rink.querySelectorAll('.wg-joint:not(.wg-exit)')
      // Check the visible copy against the actual links on a wrapping
      // board. A floating sprite or a face stuck to the head must fail.
      for (const image of layer.querySelectorAll('img')) {
        if (
          !image.naturalWidth ||
          !image.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        )
          continue
        const box = image.getBoundingClientRect()
        const x = box.left + box.width / 2
        const y = box.top + box.height / 2
        if (box.width < 2 || x < field.left || x > field.right || y < field.top || y > field.bottom)
          continue
        event.same = image.src === food[event.meal - 1]?.src
        const wrap = (d) => d - Math.round(d / field.width) * field.width
        for (const [index, joint] of joints.entries()) {
          const part = joint.getBoundingClientRect()
          const dx = wrap(part.left + part.width / 2 - x)
          const dy = wrap(part.top + part.height / 2 - y)
          if (Math.hypot(dx, dy) >= part.width * 0.7) continue
          if (index <= Math.max(1, (joints.length - 1) * 0.22)) event.head ??= now
          if (now > event.head) event.travel = Math.max(event.travel, index / (joints.length - 1))
        }
      }
    }
  }
  requestAnimationFrame(sample)
}

// The start seed determines the course. Track it independently in Node, but
// drive the real UI with physical keys. Match observed steps after the round.
async function playSnake(initial) {
  const { snakeSeed, medal, request } = initial
  assert.equal(snakeSeed, snakeSeed >>> 0, 'missing local snake seed')
  assert.deepEqual(snakeWire.outbound, [['game:start', 'snake', request, medal, 'local-snake-v1']])
  const sim = snakeSimulation(medal, snakeSeed)
  const pressed = []
  const heads = [sim.state.body[0]]
  let shot
  while (!sim.result) {
    sim.advance(sim.next)
    const s = sim.state
    heads[s.tick] = s.body[0]
    if (s.grew || s.saved || s.picked) {
      const name = s.grew ? (s.count % 3 ? 'eat' : 'gold') : s.saved ? 'save' : s.picked
      snakeContacts.set(s.tick, { name, meal: s.grew ? s.count : 0, cell: s.body[0] })
    }
    if (s.count >= 9) assert.equal(s.power, null)
    if (sim.result) break
    // Key timing follows the same clock as the round, starting at receipt of
    // the initial packet. A slow paint must not shift the next press by a tick.
    const board = { ...s, medal, end: sim.duration }
    const when = sim.next - 75
    const { frame, turns } = project(board, [], when)
    if (turns.length) continue
    const dir = turn(frame)
    const tick = steerAt(board, [], when, dir)
    if (tick == null) continue
    await sleep(snakeWire.start + when - performance.now())
    await press(['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'][dir])
    const seq = pressed.push([dir, pressed.length + 1, tick])
    sim.move(dir, { seq, tick })
    if (capture && !shot && s.power && s.count >= 2) shot = take('snake')
  }
  assert.equal(sim.result, 'win', 'snake path failed for seed ' + snakeSeed)
  await shot
  await until(() => g.result, 10000)
  assert.equal(g.result, 'win', 'server rejected the local finish for seed ' + snakeSeed)
  assert.deepEqual(snakeWire.inbound, [initial, g], 'unexpected per-step snapshots')
  assert.deepEqual(
    snakeWire.outbound.map(([name]) => name),
    ['game:start', 'game:snake'],
  )
  const [, round, log, elapsed] = snakeWire.outbound[1]
  assert.equal(round, initial.id)
  assert.equal(elapsed, sim.time)
  assert.deepEqual(
    log.map(([, ...input]) => input),
    pressed,
    'keyboard/journal mismatch',
  )
  assert.equal(g.count, 10)
  assert.equal(g.earned, 36)
  assert.equal(g.food, -1)
  assert.deepEqual(g.body, sim.state.body)
  const trace = await page.evaluate(() => window.snakeTrace)
  for (const { tick, head } of trace.steps) assert.equal(head, heads[tick], 'snake head at tick ' + tick)
  assert(trace.lastVisible, 'the tenth emote was not highlighted')
  assert(!trace.lastWithPower, 'a bonus was visible at 9/10')
  console.log('Snake network:', heads.length - 1, 'steps, 2 requests, 2 replies,', log.length, 'turns')
}

async function checkSnake(heard) {
  const { decoded, effects } = await page.evaluate(() => ({
    decoded: window.decodedSamples.filter((name) => name.startsWith('snake-')),
    effects: window.snakeEffects,
  }))
  // Some rounds never consume the shield. Verify the whole bank decoded,
  // but only expect playback and animations for real contacts.
  assert.deepEqual(decoded.toSorted(), snakeClips.toSorted())
  const expected = [...snakeContacts.values()].map(({ name }) => 'snake-' + name)
  const actual = heard.filter((c) => c.startsWith('snake-') || c === 'eat' || c === 'bonus')
  const ticks = effects.map((event) => Number(event.tick))
  assert.equal(new Set(ticks).size, ticks.length, 'duplicate snake effect')
  assert.deepEqual(
    ticks,
    ticks.toSorted((a, b) => a - b),
  )
  if (!slow) {
    assert.deepEqual(ticks, [...snakeContacts.keys()])
    assert.deepEqual(actual, expected)
    if (expected.includes('snake-shield') && g.result === 'win') assert(actual.includes('snake-save'))
  } else {
    // Late audio can be dropped, but never replayed or reordered.
    let index = 0
    for (const name of actual) {
      const match = expected.indexOf(name, index)
      assert(match >= 0, 'unexpected snake cue ' + name)
      index = match + 1
    }
    if (g.count > 1) {
      assert(actual.some((cue) => cue === 'snake-eat' || cue === 'snake-gold'))
      assert(
        effects.some((event) => event.travel >= 0.45),
        'no visible swallow on slow device',
      )
    }
  }
  for (const event of effects) {
    const { name, meal, cell } = snakeContacts.get(Number(event.tick))
    if (meal) {
      assert.equal(Number(event.meal), meal)
      assert.equal(event.gold === 'true', name === 'gold')
      if (!slow) assert(event.same, 'missing or wrong swallowed face ' + meal)
      // Crashing on the next step can legitimately truncate the wave.
      if (!slow && (g.result === 'win' || g.tick - event.tick >= 3))
        assert(event.travel >= 0.45, 'incomplete swallow ' + JSON.stringify(event))
    } else {
      assert.equal(event.power, name === 'save' ? 'saved' : name)
      assert.equal(Number(event.cell), cell)
      assert.equal(event.animationName, 'wg-take-' + event.power)
    }
  }
  if (g.result === 'win') {
    assert.equal(Number(effects.at(-1)?.meal), g.count)
    assert.equal(actual.at(-1), expected.at(-1))
    assert(heard.lastIndexOf(actual.at(-1)) < heard.indexOf('win'))
  }
  console.info('Snake contacts', [...new Set(actual)], effects.length, 'effects')
}

async function play(kind) {
  if (kind === 'snow') {
    const { token } = app.store.login().result
    rival = io(host, { transports: ['websocket'], extraHeaders: { Cookie: 'wlgtree=' + token } })
    await once(rival, 'connect')
    rival.emit('game:start', 'snow')
  }
  const before = g
  const loading = performance.now()
  await tap('.wg-choice[data-kind=' + kind + ']')
  await until(() => g !== before, 30000)
  assert.equal(g.kind, kind)
  assert(g.medal)
  await get('.wg-' + kind).waitFor()
  const cueStart = await page.evaluate(() => window.cues.length)
  console.log(kind, 'ready in', Math.round(performance.now() - loading), 'ms')
  const hits = []
  if (kind === 'snake') await get('.wg-snake').evaluate(watchSnake)
  if (kind === 'catch') {
    // A receipt can disappear before a locator polls it. Observe the actual
    // primary sprite, ignoring the echo and the second layer of the box.
    await get('.wg-catch').evaluate((board) => {
      window.pickups = []
      board.addEventListener('animationstart', ({ target, animationName }) => {
        if (!target.matches('.catch-pop > img:first-child')) return
        const popup = target.parentElement
        const field = board.getBoundingClientRect()
        const box = popup.getBoundingClientRect()
        window.pickups.push({
          ...popup.dataset,
          animationName,
          fits: box.width > 0 && box.left >= field.left - 1 && box.right <= field.right + 1,
          moving: target
            .getAnimations()
            .some((a) => a.animationName === animationName && a.effect.getTiming().duration > 40),
        })
      })
    })
  }
  if (kind === 'snow') {
    // Collect actual animation starts on the board, including the final
    // impact before the result replaces it. One layer can have many pieces.
    await get('.wg-snow').evaluate((board) => {
      const seen = new WeakMap()
      window.impacts = []
      board.addEventListener('animationstart', ({ target, animationName }) => {
        const layer = target.closest('.duel-effect')
        if (!layer || !layer.checkVisibility({ visibilityProperty: true })) return
        // A zero-duration animation still emits animationstart. Check the
        // actual moving parts in the built CSS, not just the layer's exit.
        if (
          target === layer ||
          !target
            .getAnimations()
            .some((a) => a.animationName === animationName && a.effect.getTiming().duration > 40)
        )
          return
        const topic = layer.closest('[data-hit=self]')?.dataset.topic
        if (!seen.has(layer)) {
          const hit = { topic, effect: layer.dataset.effect, names: [] }
          seen.set(layer, hit)
          window.impacts.push(hit)
        }
        seen.get(layer).names.push(animationName)
      })
    })
  }
  const realSprites = get('.wg-playfield img')
  if (['lights', 'memory', 'match', 'snake', 'catch'].includes(kind)) {
    await expect
      .poll(() =>
        realSprites.evaluateAll(
          (images) =>
            images.length > 0 &&
            images.every(
              (image) =>
                image.currentSrc.startsWith('blob:') && image.complete && image.naturalWidth > 0,
            ),
        ),
      )
      .toBe(true)
  }
  await page.evaluate(() => {
    let start = 0,
      last = 0,
      frames = []
    window.finishFrames = () => {
      cancelAnimationFrame(id)
      const ordered = frames.toSorted((a, b) => a - b)
      return [
        Math.round((frames.length * 1000) / (last - start)),
        +ordered[Math.floor(ordered.length * 0.95)]?.toFixed(1),
        frames.filter((n) => n > 50).length,
        frames.length,
      ]
    }
    function frame(time) {
      if (last) frames.push(time - last)
      else start = time
      last = time
      id = requestAnimationFrame(frame)
    }
    let id = requestAnimationFrame(frame)
  })
  const seen = []
  const bulbImages = new Map()
  const start = Date.now()
  let took = false
  if (kind === 'snake') await playSnake(g)
  while (!g.result) {
    const packet = g
    if (kind === 'lights') {
      if (!g.blocked) {
        await sleep(140)
        if (!bulbImages.has(g.level)) {
          const bulbs = await get('.wg-lights button img').evaluateAll((nodes) =>
            nodes.map((el) => el.currentSrc),
          )
          assert.equal(bulbs.length, g.lamps.length)
          assert.equal(new Set(bulbs).size, 1)
          assert(bulbs[0].startsWith('blob:'))
          bulbImages.set(g.level, bulbs[0])
        }
        if (g.hint === null && g.taps === 0) await press('n')
        else {
          if (g.hint !== null) {
            await expect(get('.wg-lights [data-hint]')).toBeFocused()
            await press('Enter')
          } else {
            if (g.size === 4 && !took) {
              await take(kind, 240)
              took = true
            }
            await interact(get('.wg-lights button').nth(toggle(g)))
          }
        }
      }
    } else if (kind === 'snow') {
      if (g.target >= 0 && !g.missed) {
        await sleep(150)
        if (!took && g.turn > 1) {
          await take(kind)
          took = true
        }
        await press(String(g.target + 1))
      }
    } else if (kind === 'catch') {
      if (g.rows.length) {
        await interact(get('.catch-lane').nth(g.rows[0].lane))
        if (g.wave === 6) await take('shield', 240)
        if (g.wave === 15) await take(kind, 180)
        if (g.wave === 3 && !g.hits && g.streak === 3 && earned < coinLimit) {
          await expect(get('.catch-extra')).toBeVisible()
          await take('streak', 270)
        }
      }
    } else {
      const index = choose(g, 0, seen)
      if (index === HINT && kind === 'memory') {
        // Wait for the card to be painted. A network trace observes the
        // reply before the browser and React have delivered its UI.
        await get('.memory-note button').waitFor()
        await get('.wg-pad-switch').focus()
        await press('h')
      } else if (index != null) {
        if (kind === 'memory' && g.hint != null) await get('.memory-preview').waitFor()
        await sleep(kind === 'match' ? 300 : 90)
        if (!took && (kind === 'match' ? g.turn >= 2 : g.pairs >= 3)) {
          await take(kind, 130)
          took = true
        }
        await interact(get('.wg-grid button').nth(index))
      }
    }
    await next(packet)
    if (kind === 'snow' && g.mine > packet.mine) hits.push(targetTheme(g.turn))
    if (kind === 'catch' && g.wave > packet.wave && !g.result) hits.push(g.event)
  }
  rival?.disconnect()
  rival = undefined
  const outcome = g
  const frames = await page.evaluate(() => window.finishFrames())
  if (capture && kind === 'snake' && outcome.result === 'win') {
    // Steer without screenshot stalls and capture the face during the
    // last glide, before the result overlay replaces the rink.
    await take('snake-swallow', 300)
  }
  await expect(get('.wg-final')).toHaveAttribute('data-result', g.result)
  const roundCues = () => page.evaluate((from) => window.cues.slice(from), cueStart)
  await expect.poll(roundCues).toContain(g.result === 'win' ? 'win' : 'lose')
  const heard = await roundCues()
  if (kind === 'snake') await checkSnake(heard)
  if (kind === 'catch') {
    const pickups = await page.evaluate(() => window.pickups)
    const rewards = heard.filter((c) => c === 'catch' || c === 'bonus' || c.startsWith('catch-'))
    for (const { present, flavor, animationName, moving, fits } of pickups) {
      const expected = present === emote.name ? 'twitch' : flavors.find((f) => f === present)
      assert.equal(flavor, expected, present)
      assert.equal(animationName, 'catch-' + (expected || 'emote'))
      assert(moving && fits, present + ' missing animation or clipped receipt')
    }
    if (!slow) {
      assert.equal(pickups.length, g.caught)
      const types = flavors.filter((f) => f !== 'twitch' || process.env.TWITCH_EMOTES !== '0')
      assert.deepEqual(new Set(pickups.map((p) => p.flavor).filter(Boolean)), new Set(types))
      // Each successful wave has exactly one reward voice. A themed bonus
      // must replace the ordinary bonus, including GG at the finish line.
      let i = 0
      const expected = []
      for (const event of hits) {
        if (event === 'shield') expected.push('bonus')
        if (event !== 'gift' && event !== 'bonus') continue
        const gift = pickups[i++]
        assert.equal(gift.event, event)
        expected.push(gift.flavor ? 'catch-' + gift.flavor : event === 'gift' ? 'catch' : 'bonus')
      }
      if (['gift', 'bonus'].includes(hits.at(-1))) assert.equal(pickups.at(-1).flavor, 'gg')
      assert.deepEqual(rewards, expected)
    } else {
      // The late-popup guard may legitimately skip a few arrivals.
      assert(!rewards.includes('catch-twitch'))
      assert(rewards.length <= g.caught + hits.filter((event) => event === 'shield').length)
    }
  }
  if (kind === 'snow') {
    const impacts = await page.evaluate(() => window.impacts)
    assert.equal(new Set(hits).size, 4)
    assert.deepEqual(
      impacts.map((hit) => hit.topic),
      hits,
    )
    for (const { topic, effect, names } of impacts) {
      assert.equal(effect, topic)
      const other = new Set(impacts.filter((hit) => hit.topic !== topic).flatMap((hit) => hit.names))
      assert(
        names.some((name) => !other.has(name)),
        topic + ' missing its own animation',
      )
    }
  }
  const required = {
    memory: ['memory-flip', 'memory-pair'],
    catch: ['land', 'catch'],
    snake: ['turn'],
    snow: ['snowball', 'hit'],
    lights: ['lights-on', 'lights-wave', 'lights-finale'],
    match: [matchSamples.slice(0, 3).find((name) => heard.includes(name)) ?? 'match-pop', 'match-fall'],
  }
  for (const name of required[kind]) assert(heard.includes(name), kind + ' missing ' + name)
  await expect(get('.wg-result-buttons button').first()).toBeVisible()
  assert(['win', 'loss', 'timeout', 'crash'].includes(g.result))
  assert.equal(g.badge, g.result === 'win' && (kind !== 'snow' || g.mine >= 8))
  earned += g.coins
  assert(earned <= coinLimit)
  const current = app.store.me(id)
  assert.equal(current.coins, baseline + earned)
  if (g.badge) {
    assert.equal(current.arcade[kind].medal, g.personal.best)
    await expect(get('.wg-best')).toBeVisible()
    if (g.personal.first) {
      const count = Object.values(current.arcade).filter((entry) => entry.medal).length
      assert.equal(g.personal.medals, count)
      const prize = get('.wg-final .wg-prize')
      if (count === 3) await expect(prize).toContainText('Кубок')
      else if (count === 6) await expect(prize).toContainText('Мастер мини-игр')
      else await expect(prize).toHaveCount(0)
    }
  }
  if (g.capped) {
    assert.equal(earned, coinLimit)
    await expect(get('.wg-wallet')).toContainText('0/' + coinLimit)
  }
  console.info(
    kind,
    g.result,
    Math.round((Date.now() - start) / 100) / 10 + 's',
    g.coins,
    'coins',
    g.personal?.value ?? '-',
    'record value',
    g.powers ?? '',
    'avgFPS / p95ms / >50ms / frames',
    frames,
    'capped',
    g.capped,
  )
  if (kind === 'lights' || kind === 'catch') await take('result-' + kind, 450)
  if (kind === 'lights') {
    assert.equal(new Set(bulbImages.values()).size, 3)
    // Returning from standings restores the result, its focus and the exact payment.
    await tap('.wg-final .wg-rank-entry')
    const score = get('.wg-ranks[data-kind="lights"][data-mode="medal"] [data-mine]')
    await score.waitFor({ timeout: slow ? 30000 : 8000 })
    assert.equal(await score.getAttribute('data-place'), '1')
    await press('Escape')
    await expect(get('.wg-final .wg-rank-entry')).toBeFocused()
    assert.equal(app.store.me(id).coins, baseline + earned)
    // Replaying cannot keep a stale board or pay again on cancellation.
    await interact(get('.wg-result-buttons button').first())
    await next(outcome)
    assert.notEqual(g.id, outcome.id)
    assert.equal(g.taps, 0)
    await get('.wg-lights').waitFor()
  }
  await tap('.wg-back-button')
  await get('.wg-lobby').waitFor()
  if (outcome.badge) await expect(get('[data-kind=' + kind + '] .wg-won')).toBeVisible()
  assert.equal(app.store.me(id).coins, baseline + earned)
  await expect
    .poll(() =>
      page.evaluate(() => {
        const menu = new Set([...document.querySelectorAll('[data-menu-art]')].map((img) => img.src))
        // Keep only the exact live CSS backgrounds of the ribbon and six
        // tickets. Round sprites must be released even when art is cached.
        const surfaces = document.querySelectorAll(
          '.modal-games #modalHeading, .modal-games .wg-lobby .wg-choice',
        )
        for (const surface of surfaces) {
          const live = getComputedStyle(surface).backgroundImage.match(/^url\("(blob:[^"]+)"\)(?:,|$)/)
          if (live) menu.add(live[1])
        }
        return [...window.roundURLs].filter((src) => !menu.has(src)).length
      }),
    )
    .toBe(0)
  return outcome
}

async function run() {
  await setup()
  if (snakeOnly) {
    const outcome = await play('snake')
    assert.deepEqual(errors, [])
    assert(outcome.badge, 'the winning snake did not receive its medal')
    return
  }
  const outcomes = []
  for (const kind of ['lights', 'memory', 'catch', 'snow', 'snake', 'match']) {
    const result = await play(kind)
    if (kind !== 'match') assert.equal(result.result, 'win', kind)
    outcomes.push(result)
  }
  // Random refills, an early collision or a slow device may leave a
  // few coins. Finish the wallet with a real repeated win and verify
  // that this doesn't award a duplicate medal.
  while (earned < coinLimit) {
    const replay = await play('lights')
    assert(replay.coins > 0 && !replay.personal.first)
  }
  const count = outcomes.filter((g) => g.badge).length
  await expect(get('.wg-won')).toHaveCount(count)
  await expect(get('.wg-choice [data-allowance="0"]')).toHaveCount(kinds.length)
  await take('medals', 350)
  await tap('.wg-trophies')
  await expect(get('[data-record] td:last-child[data-won]')).toHaveCount(count)
  await expect(get('[data-prize=d9]')).toBeEnabled()
  if (count < kinds.length) await expect(get('[data-prize=t9]')).toBeDisabled()
  if (count === kinds.length) {
    await expect(get('.wg-milestones p')).toContainText('Все медали ваши!')
    await expect(get('[data-prize=t9]')).toBeEnabled()
  }
  if (count === kinds.length - 1) await expect(get('.wg-milestones p')).toContainText('Последняя медаль')
  await take('records', 350)
  await press('Escape')
  await expect(get('.wg-trophies')).toBeFocused()
  const cues = await page.evaluate(() => window.cues.length)
  assert(cues > 0)
  // Verify a complete six-game session before reload can discard URLs for us.
  await press('Escape')
  await expect(get('.modal-games')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.roundURLs.size)).toBe(0)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await openArcade()
  await expect(get('.wg-won')).toHaveCount(count)
  await expect(get('.wg-sound')).toHaveAttribute('aria-pressed', 'true')
  await expect(get('.wg-wallet')).toContainText('0/' + coinLimit)
  await press('m')
  await expect(get('.wg-sound')).toHaveAttribute('aria-pressed', 'false')
  await tap('.wg-trophies')
  const wardrobe = performance.now()
  await tap('[data-prize=d9]')
  await get('[data-style=d9]').waitFor()
  console.log('Dressing room ready in %d ms', Math.round(performance.now() - wardrobe))
  await expect(get('[data-style=d9]')).toHaveAttribute('aria-pressed', 'true')
  await expect(get('[data-style=d9]')).toBeInViewport()
  await expect.poll(() => page.evaluate(() => window.roundURLs.size)).toBe(0)
  await tap('.studio-save')
  await until(() => app.store.me(id).style.badge === 'd9')
  await expect(get('.modal-profile')).toBeVisible()
  if (count === kinds.length) {
    await press('Escape')
    await expect(get('.modal-profile')).toHaveCount(0)
    await openArcade()
    await tap('.wg-trophies')
    await tap('[data-prize=t9]')
    await get('[data-style=t9]').waitFor()
    await expect(get('[data-style=t9]')).toHaveAttribute('aria-pressed', 'true')
    await expect(get('[data-style=t9]')).toBeInViewport()
    await tap('.studio-save')
    await until(() => app.store.me(id).style.title === 't9')
    await expect(get('.modal-profile .look-card')).toContainText('Мастер мини-игр')
    assert.equal(app.store.me(id).style.badge, 'd9')
    console.log('Both arcade rewards equipped on the same profile')
  }
  assert.equal(app.store.me(id).coins, baseline + earned)
  assert.deepEqual(errors, [])
  console.log(
    'Passed:',
    viewport,
    slow ? '6x CPU, 720 kbit/s, +200ms socket RTT' : 'loopback',
    count,
    'medals',
    earned,
    'coins',
    cues,
    'audio cues',
  )
}

try {
  await run()
} finally {
  clearTimeout(timeout)
  rival?.disconnect()
  await browser.close()
  app.server.closeAllConnections()
  await app.close()
}
