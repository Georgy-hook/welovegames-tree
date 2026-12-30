// After npm run build. Two real rounds with fixed draws on an in-memory server.
// The phone loses a reply and changes its selection before a late confirmation.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { clips } from '../src/music/fxClips.js'
import { launchGraphics } from './graphics-browser.mjs'

const voices = ['pop', 'burst', 'shower']
const sounds = [...voices, 'fall', 'miss'].map((name) => {
  const file = readFileSync('dist/sounds/match-' + name + '.mp3')
  return [name, file.length, file.toString('base64')]
})
let draw
const app = createGameServer({
  dbPath: ':memory:',
  extras: [],
  twitch: () => false,
  arcadeRandom: (limit) => draw(limit),
})
const browser = await launchGraphics({ args: ['--mute-audio'] })

function watch({ id, mobile, sounds, clips }) {
  localStorage.setItem('guide-' + id, '1')
  localStorage.setItem('lang', mobile ? 'ru' : 'en')
  localStorage.setItem('valley-time', mobile ? 'manual:720' : 'manual:0')
  localStorage.setItem('virtualPad', mobile ? 'on' : 'off')
  localStorage.setItem('paradeMode', 'off')
  const trace = (window.trace = { ready: [], audio: [], flights: [], drops: [], points: [], landed: [] })
  // Identify the exact, non-silent MP3 at decode time, then observe actual
  // playback. Also count any accidental doubling with the shared bank.
  const buffers = new WeakMap()
  const decode = BaseAudioContext.prototype.decodeAudioData
  BaseAudioContext.prototype.decodeAudioData = function (bytes, ...args) {
    const sample = sounds.find(
      ([, size, data]) => bytes.byteLength === size && new Uint8Array(bytes).toBase64() === data,
    )
    const ready = decode.call(this, bytes, ...args)
    if (sample)
      ready.then((buffer) => {
        if (!buffer.getChannelData(0).some((n) => Math.abs(n) > 0.01)) return
        buffers.set(buffer, sample[0])
        trace.ready.push(sample[0])
      })
    return ready
  }
  const bank = new Map(
    ['win', 'lose', 'pop', 'combo', 'miss', 'land'].map((k) => [clips[k][0], 'winter-' + k]),
  )
  const start = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...args) {
    const result = start.apply(this, args)
    const name = buffers.get(this.buffer) ?? bank.get(args[1])
    if (name && this.context.state === 'running') trace.audio.push(name)
    return result
  }
  document.addEventListener('animationend', ({ animationName, target }) => {
    if (animationName === 'match-fly' && target.closest('[data-cleared]'))
      trace.landed.push(Number(target.dataset.from))
  })
  document.addEventListener('animationstart', ({ animationName, target }) => {
    if (animationName === 'match-points') {
      const tile = target.closest('button')
      trace.points.push([[...tile.parentElement.children].indexOf(tile), target.textContent])
    }
    if (target.matches('.wg-match .match-drop') && /^wg-drop(-odd)?$/.test(animationName)) {
      const tile = target.closest('button')
      trace.drops.push([...tile.parentElement.children].indexOf(tile))
    }
    if (animationName !== 'match-fly') return
    const board = target.closest('.wg-match')
    const img = target.matches('img') ? target : target.querySelector('img')
    const effect = target.getAnimations().find((a) => a.animationName === animationName)?.effect
    if (
      !target.matches('.match-fly[data-from]') ||
      !(effect?.getTiming().duration > 40) ||
      new Set(
        effect
          .getKeyframes()
          .map((k) => k.translate || k.transform)
          .filter(Boolean),
      ).size < 2 ||
      !img?.naturalWidth ||
      !img.offsetWidth ||
      getComputedStyle(img).pointerEvents !== 'none'
    )
      return trace.flights.push('invisible, static or intercepting taps')
    trace.flights.push([board?.dataset.burst, target.dataset.from, img.currentSrc].join(':'))
  })
}

// Only this in-memory server receives the fixed tile draws. Scoring,
// legal groups, refills and settlement still run through the live game.
function deal(mobile) {
  const rows = ['111112', '000000', '222222', '222333', '111100', '111111']
  const tiles = [...rows.join('')].map(Number)
  const refill = mobile ? [1, 2, 3] : [2]
  let next = 0
  return (limit) => {
    if (limit !== 4) return 0
    return tiles.shift() ?? refill[next++ % refill.length]
  }
}

async function play(url, mobile) {
  const { id, token } = app.store.login().result
  const page = await browser.newPage({
    viewport: mobile ? { width: 360, height: 640 } : { width: 1366, height: 768 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'no-preference',
  })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const q = (s) => page.locator(s)
  const use = (el) => (mobile ? el.tap() : el.click())
  const board = q('.wg-match')
  const cells = q('.wg-match > button')
  const poll = (fn) => expect.poll(fn, { timeout: 6000, intervals: [20, 40, 80] })
  const sent = []
  let g, release
  let lost = false,
    syncs = 0
  await page.routeWebSocket('**/socket.io/**', (client) => {
    const server = client.connectToServer()
    client.onMessage((msg) => {
      if (typeof msg === 'string') {
        if (msg.startsWith('42["game:move",')) sent.push(JSON.parse(msg.slice(2)).slice(2))
        if (msg.startsWith('42["game:sync",')) syncs++
      }
      server.send(msg)
    })
    server.onMessage((msg) => {
      if (typeof msg === 'string' && msg.startsWith('42["game",')) {
        const packet = JSON.parse(msg.slice(2))[1]
        if (mobile && packet.turn === 1 && !release) {
          release = () => {
            g = packet
            client.send(msg)
          }
          return
        }
        if (mobile && packet.turn === 4 && !lost) {
          lost = true
          return
        }
        g = packet
      }
      client.send(msg)
    })
  })
  await page.context().addCookies([{ name: 'wlgtree', value: token, url, httpOnly: true }])
  await page.addInitScript(watch, { id, mobile, sounds, clips })
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  await page.goto(url)
  await use(q('.shortcut.games'))
  draw = deal(mobile)
  await use(q('.wg-choice[data-kind=match]'))
  await expect(cells).toHaveCount(36)
  await poll(() => page.evaluate(() => window.trace.ready.toSorted())).toEqual(
    sounds.map(([name]) => name).sort(),
  )
  const audio = [],
    flights = [],
    drops = [],
    points = [],
    moves = []
  const check = () =>
    poll(() =>
      page.evaluate(() => ({
        audio: window.trace.audio,
        flights: window.trace.flights.toSorted(),
        points: window.trace.points,
        drops: window.trace.drops.toSorted(),
      })),
    ).toEqual({ audio, flights: flights.toSorted(), drops: drops.toSorted(), points })
  const sizes = mobile ? [3, 3, 3, 3, 10, 3, 3, 3, 3, 6, 3, 3] : [5, 6, 9, 3, 10, 28]
  const group = (size) => g.choices.find((cells) => cells.length === size)
  const first = cells.nth(group(sizes[0])[0])
  if (mobile) {
    const cdp = await page.context().newCDPSession(page)
    const { x, y, width, height } = await first.boundingBox()
    const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
    await touch('touchStart', [{ x: x + width / 2, y: y + height / 2 }])
    await expect(q('.match-group')).toHaveCount(sizes[0])
    await touch('touchCancel', [])
    await expect(q('.match-group')).toHaveCount(0)
    await cdp.detach()
    await page.evaluate(() => {
      for (const hidden of [true, false]) {
        Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
      }
      delete document.hidden
    })
  } else {
    await first.hover()
    await expect(q('.match-group')).toHaveCount(sizes[0])
  }
  await check()
  // An isolated tile is aria-disabled but still gives feedback on contact.
  const miss = cells.nth(5)
  await expect(miss).toHaveAttribute('aria-disabled', 'true')
  const { x, y, width, height } = await miss.boundingBox()
  if (mobile) await page.touchscreen.tap(x + width / 2, y + height / 2)
  else await page.mouse.click(x + width / 2, y + height / 2)
  await expect(miss).toHaveClass(/match-miss/)
  audio.push('miss')
  await check()
  assert.deepEqual(sent, [])

  for (const [turn, size] of sizes.entries()) {
    const last = turn === sizes.length - 1
    const quiet = mobile && turn === 2
    const still = mobile && turn >= 5 && turn < 8
    const recovered = mobile && turn === 3
    if (mobile && (turn === 2 || turn === 3)) {
      await page.keyboard.press('m')
      await expect(q('.wg-sound')).toHaveAttribute('aria-pressed', String(!quiet))
    }
    if (mobile && (turn === 5 || turn === 8)) {
      await page.emulateMedia({ reducedMotion: still ? 'reduce' : 'no-preference' })
      await expect(q('html')).toHaveAttribute('data-motion', still ? 'off' : 'on')
    }
    const selected = group(size)
    assert(selected, 'missing group of ' + size + ' on turn ' + turn)
    // Two consecutive groups may have the same head. Aim at a different
    // member so the second move isn't an accidental same-cell double tap.
    const cell = selected.find((i) => i !== moves.at(-1)?.[0])
    const tile = cells.nth(cell)
    const face = await tile.locator('span:not(.match-launch) > img').evaluate((el) => el.currentSrc)
    assert(face.startsWith('blob:'))
    const tier = size < 6 ? 1 : size < 10 ? 2 : 3
    moves.push([cell, turn])
    if (!mobile && turn === 1) {
      await tile.focus()
      await page.keyboard.press('Enter')
    } else await use(tile)
    if (mobile && turn === 0) {
      // Suppress a duplicate tap. After the input guard expires, try a
      // different group on the same board. Only the first move was accepted.
      await expect(board).toHaveAttribute('aria-busy', 'true')
      await use(tile)
      await poll(() => board.getAttribute('aria-busy')).toBe('false')
      const other = group(10)[0]
      await use(cells.nth(other))
      moves.push([other, turn])
      await poll(() => sent.length).toBe(2)
      await check()
      release()
    }
    await poll(() => g.turn).toBe(turn + 1)
    assert.deepEqual(sent, moves)
    assert.equal(g.gain / g.multiplier, size)
    if (!recovered) {
      if (!quiet) {
        audio.push(voices[tier - 1])
        if (!last) audio.push('fall')
      }
      if (!still) {
        points.push([cell, '+' + g.gain])
        for (const i of selected) flights.push([tier, i, face].join(':'))
        if (!last)
          g.fall.forEach((distance, i) => {
            if (distance || g.reset) drops.push(i)
          })
      }
    }
    if (last) {
      await expect(q('.wg-final')).toHaveAttribute('data-result', mobile ? 'loss' : 'win')
      assert.deepEqual(
        await page.evaluate(() => window.trace.landed.toSorted()),
        selected.toSorted(),
        'results interrupted the last flight',
      )
      audio.push(mobile ? 'winter-lose' : 'winter-win')
    } else {
      await expect(q('.match-progress b')).toHaveText(g.score + '/' + g.goal)
      await expect(board).toHaveAttribute('aria-busy', 'false')
    }
    await check()
  }
  assert.equal(syncs, mobile ? 1 : 0)
  assert.equal(await page.evaluate(() => window.trace.ready.length), sounds.length)
  assert.deepEqual(errors, [])
  console.log(
    page.viewportSize(),
    g.result,
    sizes.length,
    'groups,',
    flights.length,
    'flights,',
    audio.length,
    'cues',
  )
  await page.close()
}

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  await play(url, false)
  await play(url, true)
} finally {
  await browser.close()
  await app.close()
}
