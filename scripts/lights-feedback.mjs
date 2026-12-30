// After npm run build. Two real games on random boards, driven exclusively
// with public lamp states and browser controls. The phone adds 200 ms RTT.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { projectLamps } from '../shared/lights.mjs'
import { clips } from '../src/music/fxClips.js'
import { detours, toggle } from './arcade-strategy.mjs'
import { launchGraphics } from './graphics-browser.mjs'

const sounds = ['on', 'off', 'wave', 'finale'].map((name) => {
  const file = readFileSync('dist/sounds/lights-' + name + '.mp3')
  return [name, file.length, file.toString('base64')]
})
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const browser = await launchGraphics({ args: ['--mute-audio'] })

function watch({ id, mobile, sounds, clips }) {
  localStorage.setItem('guide-' + id, '1')
  localStorage.setItem('lang', mobile ? 'ru' : 'en')
  localStorage.setItem('valley-time', mobile ? 'manual:720' : 'manual:0')
  localStorage.setItem('virtualPad', mobile ? 'on' : 'off')
  localStorage.setItem('paradeMode', 'off')
  const trace = (window.trace = { ready: [], audio: [], pulses: [], waves: [], hops: [], rewards: [] })
  // Match bytes before Web Audio detaches them. Fetches, empty buffers
  // and a fallback from the shared winter sprite cannot pass this test.
  const names = new WeakMap()
  const decode = BaseAudioContext.prototype.decodeAudioData
  BaseAudioContext.prototype.decodeAudioData = function (bytes, ...args) {
    const sample = sounds.find(
      ([, size, data]) => bytes.byteLength === size && new Uint8Array(bytes).toBase64() === data,
    )
    const ready = decode.call(this, bytes, ...args)
    if (sample)
      ready.then((buffer) => {
        if (!buffer.getChannelData(0).some((n) => Math.abs(n) > 0.01)) return
        names.set(buffer, sample[0])
        trace.ready.push(sample[0])
      })
    return ready
  }
  const shared = new Map(['win', 'light', 'combo'].map((name) => [clips[name][0], name]))
  const start = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...args) {
    const result = start.apply(this, args)
    const name = names.get(this.buffer) ?? shared.get(args[1])
    if (name && this.context.state === 'running') trace.audio.push(name)
    return result
  }
  document.addEventListener('animationstart', ({ animationName, target }) => {
    const lamp = target.closest('[data-lamp]')
    if (!lamp || !/^lights-(on|off|wave|current)$/.test(animationName)) return
    const index = Number(lamp.dataset.lamp)
    const board = lamp.closest('.wg-lights')
    const name = animationName.slice(7)
    if (name === 'current') {
      // Short hops can finish within one frame. Their computed CSS still
      // tells us when the spark should arrive at the next lamp.
      const style = getComputedStyle(target)
      const ms = (value) => parseFloat(value) * (value.endsWith('ms') ? 1 : 1000)
      trace.hops.push([
        board.dataset.glass,
        index,
        ms(style.animationDelay),
        ms(style.animationDuration),
      ])
      return
    }
    const active = target.getAnimations().find((a) => a.animationName === animationName)
    const timing = active?.effect.getTiming()
    if (!(timing?.duration > 0)) return trace.pulses.push('no motion')
    if (name === 'wave') {
      if (board.querySelector('[aria-pressed="false"]') || trace.audio.includes('win'))
        trace.pulses.push('wave outside clear')
      trace.waves.push([board.dataset.glass, board.dataset.wave, index, timing.delay])
    } else {
      if (board.getAttribute('aria-busy') === 'true') trace.early = true
      trace.pulses.push(name + ':' + index)
    }
  })
}

function changes(before, after) {
  return before.flatMap((lit, i) => (lit === after[i] ? [] : [(lit ? 'off:' : 'on:') + i]))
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
  const press = (key) => page.keyboard.press(key)
  const bulbs = q('.wg-lights > button')
  let g
  function inspect(msg) {
    if (typeof msg === 'string' && msg.startsWith('42["game",')) g = JSON.parse(msg.slice(2))[1]
  }
  if (mobile)
    await page.routeWebSocket('**/socket.io/**', (client) => {
      const server = client.connectToServer()
      client.onMessage((msg) => setTimeout(() => server.send(msg), 100))
      server.onMessage((msg) =>
        setTimeout(() => {
          inspect(msg)
          client.send(msg)
        }, 100),
      )
    })
  else page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => inspect(payload)))
  await page.context().addCookies([{ name: 'wlgtree', value: token, url, httpOnly: true }])
  await page.addInitScript(watch, { id, mobile, sounds, clips })
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  await page.goto(url)
  await use(q('.shortcut.games'))
  if (!mobile) await use(q('.wg-medal'))
  await use(q('.wg-choice[data-kind=lights]'))
  await expect(bulbs).toHaveCount(9)
  await expect
    .poll(() => page.evaluate(() => window.trace.ready.sort()))
    .toEqual(sounds.map(([name]) => name).sort())
  await page.evaluate(() => {
    new MutationObserver((changes) => {
      if (changes.some((change) => change.addedNodes.length))
        window.trace.rewards.push(!!document.querySelector('.wg-final .wg-payout'))
    }).observe(document.querySelector('.game-flights'), { childList: true })
  })

  const poll = (fn) => expect.poll(fn, { timeout: 3500, intervals: [16, 23, 48] })
  const untilTurn = async (turn) => {
    await poll(() => g.turn).toBe(turn)
    if (!g.blocked && !g.result) await expect(q('.wg-lights')).toHaveAttribute('aria-busy', 'false')
  }
  let muted = false,
    still = false
  const audio = [],
    pulses = []
  const expectChange = (before, after) => {
    const changed = changes(before, after)
    if (!still) pulses.push(...changed)
    if (!muted) audio.push(...new Set(changed.map((p) => p.split(':')[0])))
  }
  const checkChanges = async () => {
    // A server packet can arrive just before React commits the board.
    // In particular a restore needs a paint before animationstart fires.
    await poll(() =>
      page.evaluate(() => ({
        audio: window.trace.audio.toSorted(),
        pulses: window.trace.pulses.toSorted(),
      })),
    ).toEqual({ audio: audio.toSorted(), pulses: pulses.toSorted() })
  }

  await bulbs.nth(4).focus()
  await page.keyboard.down('p')
  await press('ArrowRight')
  await expect(q('.lights-forecast[data-count="2"]')).toBeVisible()
  await page.keyboard.up('p')
  await press('n')
  await expect(q('.wg-lights [data-hint]')).toBeFocused()
  assert.equal(g.turn, 1)
  await checkChanges()

  if (mobile) {
    // Two different crosses while the first reply is in flight. A duplicate
    // contact on the first lamp must not toggle it twice. Restore the board.
    const original = g
    const detour = detours(g)
    const a = detour.find((i) => {
      const next = projectLamps(g, [i])
      return next.some((lit, k) => lit && !g.lamps[k]) && next.some((lit, k) => !lit && g.lamps[k])
    })
    const b = detour.find((i) => i !== a)
    const first = projectLamps(g, [a])
    const second = projectLamps(g, [a, b])
    const { x, y, width, height } = await bulbs.nth(a).boundingBox()
    for (let i = 0; i < 2; i++) await page.touchscreen.tap(x + width / 2, y + height / 2)
    expectChange(original.lamps, first)
    // Play the second cross while the server is still acknowledging the
    // first. Allow two attacks of the same kind to be heard separately.
    await page.waitForTimeout(80)
    await use(bulbs.nth(b))
    expectChange(first, second)
    await untilTurn(original.turn + 2)
    assert.deepEqual(g.lamps, second)
    await checkChanges()
    assert(await page.evaluate(() => window.trace.early), 'show taps before the delayed server reply')
    await press('r')
    await untilTurn(original.turn + 3)
    assert.deepEqual(g.lamps, original.lamps)
    expectChange(second, original.lamps)
    await checkChanges()
  }

  for (const [level, glass] of ['amber', 'aqua', 'ruby'].entries()) {
    await expect(q('.wg-lights')).toHaveAttribute('data-glass', glass)
    const size = g.size
    if (mobile && level > 0) {
      still = level === 1
      await page.emulateMedia({ reducedMotion: still ? 'reduce' : 'no-preference' })
      await expect(q('html')).toHaveAttribute('data-motion', still ? 'off' : 'on')
    }
    while (!g.blocked && !g.result) {
      const before = g
      if (mobile && level === 0) {
        muted = !muted
        await press('m')
        await expect(q('.wg-sound')).toHaveAttribute('aria-pressed', String(!muted))
      }
      if (!mobile) await page.waitForTimeout(90)
      if (before.hint != null) await press('Enter')
      else await use(bulbs.nth(toggle(before)))
      await untilTurn(before.turn + 1)
      expectChange(before.lamps, g.lamps)
      if (!g.blocked && !g.result) await checkChanges()
    }
    assert.equal(g.action, 'clear')
    const final = level === 2
    audio.push(final ? 'finale' : 'wave')
    if (final) {
      await expect(q('.wg-final')).toHaveAttribute('data-result', 'win')
      audio.push('win')
    } else await untilTurn(g.turn + 1)
    await checkChanges()
    const trace = await page.evaluate(() => window.trace)
    // RAF may deliver two starts on the same frame. Check real CSS delays,
    // so a simultaneous flash or a row wrap cannot pass as a running wave.
    const wave = trace.waves.filter(([color]) => color === glass).sort((a, b) => a[3] - b[3])
    const hops = trace.hops.filter(([color]) => color === glass).sort((a, b) => a[2] - b[2])
    assert.equal(wave.length, still ? 0 : size * size)
    assert.equal(hops.length, Math.max(0, wave.length - 1))
    for (const [i, [, name, index, delay]] of wave.entries()) {
      const row = Math.floor(i / size)
      assert.equal(name, final ? 'final' : 'clear')
      assert.equal(index, row * size + (row % 2 ? size - 1 - (i % size) : i % size))
      if (i) {
        const [, destination, start, duration] = hops[i - 1]
        assert.equal(destination, index)
        assert(duration > 0)
        assert(Math.abs(start - wave[i - 1][3]) < 0.1)
        assert(Math.abs(start + duration - delay) < 0.1)
      }
    }
  }
  const trace = await page.evaluate(() => window.trace)
  assert.equal(trace.ready.length, sounds.length, 'unmuting and advancing levels reuse decoded sounds')
  assert.deepEqual(
    trace.audio.filter((s) => !['on', 'off'].includes(s)),
    ['wave', 'wave', 'finale', 'win'],
  )
  assert.deepEqual(trace.rewards, [true], 'no reward coins across the running wave')
  assert.deepEqual(errors, [])
  console.log(
    page.viewportSize(),
    audio.length,
    'cues,',
    pulses.length,
    'pulses,',
    trace.waves.length,
    'wave steps',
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
