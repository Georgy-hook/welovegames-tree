// Exercise a real Web Audio decoder on an isolated game, without making noise on the host.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'

const browser = await launchGraphics({
  args: ['--disable-webgl', '--mute-audio', '--autoplay-policy=user-gesture-required'],
})
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const { store } = app
const { id, token } = store.login().result
store.reward(id, 1200)
const errors = []
const { act } = store
let toy
// Select a known ornament in the in-memory fixture for each of the four reveals.
store.act = (player, action, ...args) =>
  act(
    player,
    toy && action.type === 'buy' && action.key === 'box' ? { ...action, key: toy } : action,
    ...args,
  )

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  await page.context().addCookies([{ name: 'wlgtree', value: token, url, httpOnly: true }])
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(7500)
  let downloads = 0,
    serve = (route) => route.continue()
  await page.route('**/*', (route) => {
    const target = new URL(route.request().url())
    if (target.origin !== url) return route.abort()
    if (target.pathname === '/sounds/gifts.mp3') {
      downloads++
      return serve(route)
    }
    return route.continue()
  })
  await page.addInitScript(() => {
    window.voices = []
    const { start, stop } = AudioBufferSourceNode.prototype
    const records = new WeakMap()
    AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
      if (this.buffer.numberOfChannels === 1) return start.apply(this, arguments)
      const samples = this.buffer.getChannelData(0)
      const rate = this.buffer.sampleRate
      let peak = 0
      for (let i = Math.round(offset * rate); i < (offset + duration) * rate; i++)
        peak = Math.max(peak, Math.abs(samples[i]))
      const record = {
        when,
        offset,
        duration,
        peak,
        channels: this.buffer.numberOfChannels,
        state: this.context.state,
      }
      records.set(this, record)
      window.voices.push(record)
      this.addEventListener('ended', () => (record.ended = true))
      return start.apply(this, arguments)
    }
    AudioBufferSourceNode.prototype.stop = function () {
      const record = records.get(this)
      if (record) record.stopped = true
      return stop.apply(this, arguments)
    }
  })
  const find = (s) => page.locator(s)
  const market = find('.market')
  const box = find('[data-buy=box]')
  const parcel = find('.prize-body')
  const sound = find('.gift-sound')
  const skip = find('.prize-skip')
  const voices = () => page.evaluate(() => window.voices)
  function holdDownload() {
    let held
    serve = (route) => {
      held = route
    }
    return async () => {
      await expect.poll(() => Boolean(held)).toBe(true)
      await held.continue()
    }
  }
  const close = async () => {
    await page.keyboard.press('Escape')
    await expect(parcel).toHaveCount(0)
    await page.evaluate(() => (window.voices = []))
  }
  async function buy() {
    await market.tap()
    await box.press('Enter')
    await expect(parcel).toHaveAttribute('data-surprise', 'box')
  }
  async function pair(index) {
    await expect.poll(voices).toHaveLength(2)
    const [landing, reward] = await voices()
    for (const cue of [landing, reward]) {
      expect(cue.channels).toBe(2)
      expect(cue.state).toBe('running')
      expect(cue.peak).toBeGreaterThan(0.1)
      expect(cue.peak).toBeLessThan(0.9)
    }
    expect(landing.offset + landing.duration).toBeCloseTo(1.4)
    expect(reward.when - landing.when + landing.offset).toBeCloseTo(1.11, 2)
    expect(reward.offset).toBe(index * 1.5)
  }

  await page.goto(url)
  await market.tap()
  await expect(sound).toHaveAccessibleName('Звуковые эффекты')
  expect(downloads).toBe(0)
  await sound.tap()
  await page.reload()
  await market.tap()
  await expect(sound).toHaveAttribute('aria-pressed', 'false')
  await box.tap()
  await expect(parcel).toHaveAttribute('data-playing', 'sprite')
  await skip.tap()
  expect(await voices()).toEqual([])
  expect(downloads).toBe(0)
  await sound.tap()
  await close()

  // Closing a gift while the MP3 is still downloading must silence even the future chime.
  const delayed = holdDownload()
  await find('.hourly').tap()
  await expect(parcel).toHaveAttribute('data-surprise', 'gift')
  await expect(skip).toBeVisible()
  await close()
  await delayed()
  await page.waitForLoadState('networkidle')
  expect(await voices()).toEqual([])

  const examples = [
    ['toy1', 'common', 'snow-puff'],
    ['toy5', 'rare', 'ice-chime'],
    ['toy7', 'epic', 'snow-swirl'],
    ['toy8', 'legendary', 'gold-salute'],
  ]
  for (const [index, [key, tier, burst]] of examples.entries()) {
    toy = key
    await buy()
    await expect(parcel).toHaveAttribute('data-rarity', tier)
    await expect(find('.' + burst)).toHaveCount(1)
    await pair(index + 1)
    if (index === 3) {
      await expect(skip).toHaveCount(0)
      await expect.poll(async () => (await voices()).every((v) => v.ended && !v.stopped)).toBe(true)
    } else {
      if (index === 0) await skip.press('Enter')
      if (index === 1) await sound.tap()
      if (index === 2) await find('.modal-prize .close').tap()
      await expect.poll(async () => (await voices()).every((v) => v.ended && v.stopped)).toBe(true)
      if (index === 1) await sound.tap()
      if (index === 2) await expect(parcel).toHaveCount(0)
    }
    await close()
  }
  expect(downloads).toBe(1)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await buy()
  await expect(skip).toHaveCount(0)
  await expect.poll(voices).toHaveLength(1)
  expect((await voices())[0].offset).toBeCloseTo(6, 1)
  await close()

  // Retry a failed decode on a later purchase without blocking the prize or playing stale cues.
  await page.reload()
  serve = (r) => r.fulfill({ contentType: 'audio/mpeg', body: 'invalid' })
  await buy()
  await expect(parcel.locator('h3')).toBeVisible()
  await page.waitForLoadState('networkidle')
  expect(await voices()).toEqual([])
  await close()
  serve = (r) => r.continue()
  await buy()
  await expect.poll(voices).toHaveLength(1)
  expect(downloads).toBe(3)
  await close()

  // Release the file after the first bounce. The lid and the chime still
  // have to land on the original timeline, with no second landing.
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.reload()
  const release = holdDownload()
  await buy()
  await expect(parcel).toHaveAttribute('data-playing', 'sprite')
  await page.waitForTimeout(320)
  await release()
  await pair(4)
  expect((await voices())[0].offset).toBeGreaterThan(0.3)
  await close()
  toy = undefined
  await page.addInitScript(() => {
    window.AudioContext = window.webkitAudioContext = undefined
  })
  await page.reload()
  await buy()
  await skip.tap()
  await expect(parcel.locator('h3')).toBeVisible()
  expect(await voices()).toEqual([])
  expect(downloads).toBe(4)
  expect(errors).toEqual([])
  console.log(
    'Gift audio passed: four tiers, decoded stereo, timing, toggle, skip, close, reduced motion, retry, late download and no audio API',
  )
} finally {
  await browser.close()
  await app.close()
}
