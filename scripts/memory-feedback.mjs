// After npm run build. A perfect run and a last-move miss against the real
// server. Only the test deck is fixed, exactly as in tests/memory.test.mjs.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { mock } from 'node:test'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { clips } from '../src/music/fxClips.js'
import { launchGraphics } from './graphics-browser.mjs'

const voices = ['pair', 'double', 'triple', 'frost']
const sounds = ['flip', 'miss', ...voices].map((name) => {
  const file = readFileSync('dist/sounds/memory-' + name + '.mp3')
  return [name, file.length, file.toString('base64')]
})
const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
const browser = await launchGraphics({ args: ['--mute-audio'] })

function watch({ id, mobile, sounds, clips }) {
  localStorage.setItem('guide-' + id, '1')
  localStorage.setItem('lang', mobile ? 'ru' : 'en')
  localStorage.setItem('valley-time', mobile ? 'manual:720' : 'manual:0')
  localStorage.setItem('virtualPad', mobile ? 'on' : 'off')
  localStorage.setItem('paradeMode', 'off')
  const trace = (window.trace = { ready: [], audio: [], motion: [], rates: [], rewards: [] })
  // Verify actual decoded, non-silent MP3s reaching Web Audio. A prefetch
  // or a generic winter sprite playing instead cannot satisfy this check.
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
  const bank = new Map(['win', 'lose', 'card', 'pair', 'miss'].map((k) => [clips[k][0], 'winter-' + k]))
  const start = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...args) {
    const result = start.apply(this, args)
    const name = buffers.get(this.buffer) ?? bank.get(args[1])
    if (name && this.context.state === 'running') trace.audio.push(name)
    if (name === 'frost') trace.rates.push(this.playbackRate.value)
    return result
  }
  document.addEventListener('animationstart', ({ animationName, target }) => {
    const card = target.closest('.wg-memory > button')
    if (!card || !/^memory-(open|pair|miss)$/.test(animationName)) return
    // Even a zero-duration animation dispatches animationstart. A match
    // needs to move both actual cards, never just update the counter.
    const active = target.getAnimations().find((a) => a.animationName === animationName)
    if (!(active?.effect.getTiming().duration > 0)) return trace.motion.push('no motion')
    const index = [...card.parentElement.children].indexOf(card)
    const tier = animationName === 'memory-pair' ? ':' + card.dataset.tier : ''
    if (tier && card.querySelectorAll('.memory-sparks > i').length !== Number(card.dataset.tier))
      return trace.motion.push('wrong spark count')
    trace.motion.push(animationName.slice(7) + ':' + index + tier)
  })
}

async function play(url, mobile) {
  const { id, token } = app.store.login().result
  const page = await browser.newPage({
    viewport: mobile ? { width: 360, height: 640 } : { width: 1366, height: 768 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'no-preference',
  })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const q = (s) => page.locator(s)
  const use = (el) => (mobile ? el.tap() : el.click())
  const press = (key) => page.keyboard.press(key)
  const card = (i) => q('.wg-memory > button').nth(i)
  await page.context().addCookies([{ name: 'wlgtree', value: token, url, httpOnly: true }])
  await page.addInitScript(watch, { id, mobile, sounds, clips })
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  await page.goto(url)
  await use(q('.shortcut.games'))
  await use(q('.wg-medal'))
  // Keep the 16-card Fisher–Yates shuffle in place. All other random
  // selections (including the player's tree and session) are untouched.
  let bound = 16
  const randomInt = crypto.randomInt
  const deal = mock.method(crypto, 'randomInt', (...args) =>
    args.length === 1 && args[0] === bound ? --bound : randomInt(...args),
  )
  try {
    await use(q('.wg-choice[data-kind=memory]'))
    await expect(q('.wg-memory > .wg-back')).toHaveCount(16)
    assert.equal(bound, 1)
  } finally {
    deal.mock.restore()
  }
  await expect
    .poll(() => page.evaluate(() => window.trace.ready.sort()))
    .toEqual(sounds.map(([name]) => name).sort())

  // Lobby actions can also use the winter deck. Only moves after dealing count.
  await page.evaluate(() => {
    window.trace.audio.length = 0
    new MutationObserver((changes) => {
      if (changes.some((change) => change.addedNodes.length))
        window.trace.rewards.push(!!document.querySelector('.wg-final .wg-payout'))
    }).observe(document.querySelector('.game-flights'), { childList: true })
  })
  const audio = [],
    motion = []
  let first = 0,
    streak = 0
  // Only cards 0…7 and their partners at +8 match. A hint flips its
  // preview once, confirming that already visible card must not flip it again.
  for (let turn = 1; turn <= (mobile ? 15 : 8); turn++) {
    const miss = mobile && (turn === 3 || turn >= 6)
    const other = first + (miss ? 1 : 8)
    const quiet = mobile && turn === 5
    const still = mobile && turn >= 7 && turn < 15
    if (mobile && (turn === 5 || turn === 6)) {
      await press('m')
      await expect(q('.wg-sound')).toHaveAttribute('aria-pressed', String(!quiet))
    }
    if (mobile && (turn === 7 || turn === 15)) {
      await page.emulateMedia({ reducedMotion: still ? 'reduce' : 'no-preference' })
      await expect(q('html')).toHaveAttribute('data-motion', still ? 'off' : 'on')
    }
    await use(card(first))
    await expect(card(first)).toHaveClass(/wg-face/)
    if (turn === 1) await press('Enter') // repeat on the same exposed card
    if (turn === 3) {
      await press('h')
      await expect(card(first + 8)).toHaveClass(/memory-preview/)
      await expect(card(first + 8)).toBeFocused()
    }
    if (turn === 3 && !miss) await press('Enter')
    else await use(card(other))
    streak = miss ? 0 : streak + 1
    const tier = Math.min(4, streak)
    const flips = [first, ...(turn === 3 && miss ? [first + 8] : []), other]
    if (!quiet) audio.push(...flips.map(() => 'flip'), miss ? 'miss' : voices[tier - 1])
    if (!still) {
      for (const i of flips) motion.push('open:' + i)
      for (const i of [first, other]) motion.push(miss ? 'miss:' + i : 'pair:' + i + ':' + tier)
    }
    await expect(q('.memory-stats [data-streak] b')).toHaveText((streak > 1 ? '×' : '') + streak)
    if (miss) {
      await expect(card(other)).toHaveClass(/wg-face/)
      if (turn < 15) await expect(card(first)).toHaveClass(/wg-back/)
    } else {
      await expect(card(other)).toHaveClass(/wg-paired/)
      first++
    }
    if (!still && !miss)
      await page.waitForFunction((n) => window.trace.motion.length >= n, motion.length, {
        timeout: 1500,
      })
  }
  await expect(q('.wg-final')).toHaveAttribute('data-result', mobile ? 'loss' : 'win')
  audio.push(mobile ? 'winter-lose' : 'winter-win')
  await expect.poll(() => page.evaluate(() => window.trace.audio)).toEqual(audio)
  const trace = await page.evaluate(() => window.trace)
  assert.deepEqual(trace.motion.sort(), motion.sort())
  assert.deepEqual(trace.rewards, [true], 'coins fly only after the last turn')
  if (!mobile) {
    assert.equal(trace.rates.length, 5)
    assert(
      trace.rates.every((r, i) => !i || r > trace.rates[i - 1]),
      'frost should keep rising',
    )
    assert(app.store.me(id).arcade.memory.medal > 0)
  }
  assert.deepEqual(errors, [])
  console.log(
    page.viewportSize(),
    trace.audio.length,
    'cues,',
    trace.motion.length,
    'card motions',
    trace.rates,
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
