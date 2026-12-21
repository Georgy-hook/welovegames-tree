// Run after a Vite build. Keep the real browser decoder and clock, silencing only speaker output.
import { once } from 'node:events'
import { chromium, expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'

const browser = await chromium.launch({
  headless: true,
  args: ['--mute-audio', '--enable-unsafe-swiftshader'],
})
const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
const errors = []

async function check(origin, phone) {
  const page = await browser.newPage({
    viewport: phone ? { width: 320, height: 480 } : { width: 1366, height: 768 },
    isMobile: phone,
    hasTouch: phone,
    reducedMotion: 'reduce',
  })
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(7500)
  let requests = 0
  const delayed = Promise.withResolvers()
  let fail = true
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/music/first-snow.mp3') {
      requests++
      if (fail) return delayed.promise.then(() => route.fulfill({ status: 503, body: '' }))
    }
    return route.continue()
  })
  await page.addInitScript((phone) => {
    if (phone) localStorage.setItem('lang', 'en')
    // Audio created with new Audio() may never enter the document.
    window.tracks = new Set()
    window.failures = 0
    const play = HTMLAudioElement.prototype.play
    HTMLAudioElement.prototype.play = function (...args) {
      if (!tracks.has(this)) {
        tracks.add(this)
        this.addEventListener('error', () => window.failures++)
      }
      window.track = this
      return play.apply(this, args)
    }
  }, phone)
  const toggle = page.locator('.music-toggle')
  const labels = phone ? ['Play music', 'Pause music'] : ['Включить музыку', 'Выключить музыку']
  async function button(on) {
    await expect(toggle).toBeInViewport({ ratio: 0.99 })
    await expect(toggle).toBeEnabled()
    await expect(toggle).toHaveAttribute('aria-pressed', String(on))
    await expect(toggle).toHaveAccessibleName(labels[+on])
    await expect(toggle).toHaveAttribute('title', labels[+on])
  }
  async function silent() {
    await expect(page.locator('.avatar')).toBeVisible()
    await button(false)
    expect(await page.evaluate(() => tracks.size)).toBe(0)
    expect(requests).toBe(0)
  }
  const time = () => page.evaluate(() => track.currentTime)
  async function playing(after = 0) {
    await button(true)
    await expect(toggle).toHaveAttribute('aria-busy', 'false')
    await expect.poll(time).toBeGreaterThan(after + 0.15)
    expect(
      await page.evaluate(
        () =>
          track.loop &&
          !track.muted &&
          track.volume > 0 &&
          !track.paused &&
          [...tracks].filter((audio) => !audio.paused).length === 1,
      ),
    ).toBe(true)
  }
  const paused = () =>
    expect.poll(() => page.evaluate(() => [...tracks].every((audio) => audio.paused))).toBe(true)
  const activate = () => (phone ? toggle.tap() : toggle.press('Enter'))
  await page.goto(origin)
  await silent()
  // Simulate a slow 503. On desktop cancel while loading, on phone let the attempt fail.
  if (phone) await toggle.tap()
  else await toggle.click()
  await expect.poll(() => requests).toBeGreaterThan(0)
  await button(true)
  await expect(toggle).toHaveAttribute('aria-busy', 'true')
  if (!phone) {
    await toggle.click()
    await button(false)
    await paused()
  }
  delayed.resolve()
  fail = false
  await expect.poll(() => page.evaluate(() => window.failures)).toBeGreaterThan(0)
  await button(false)
  if (phone) await expect(page.locator('.toast')).toContainText('Tap again')
  else await expect(page.locator('.toast')).toHaveCount(0)
  const attempts = requests
  await activate()
  await expect.poll(() => requests).toBeGreaterThan(attempts)
  await playing()
  const before = await time()
  await page.evaluate(() => {
    window.original = track
    window.interrupted = false
    for (const event of ['pause', 'seeking', 'loadstart']) {
      track.addEventListener(event, () => (window.interrupted = true), { once: true })
    }
  })
  const shared = page.locator('.tree-tabs button').last()
  if (phone) await shared.tap()
  else await shared.click()
  await expect(page.locator('.view')).toHaveAttribute('data-view', 'world')
  await playing(before)
  expect(await page.evaluate(() => track === original && !window.interrupted)).toBe(true)

  // Headless tabs stay foregrounded. Change visibility without replacing media playback.
  const hide = (hidden) =>
    page.evaluate((hidden) => {
      Object.defineProperties(document, {
        hidden: { configurable: true, value: hidden },
        visibilityState: { configurable: true, value: hidden ? 'hidden' : 'visible' },
      })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  await hide(true)
  await paused()
  const stopped = await time()
  await hide(false)
  await playing(stopped)
  if (phone) await page.setViewportSize({ width: 812, height: 375 })
  await button(true)
  if (phone) await toggle.tap()
  else await toggle.press('Space')
  await button(false)
  await paused()
  await hide(true)
  await hide(false)
  await button(false)
  await paused()
  await activate()
  await playing(await time())
  // Check a real end-to-start transition, including on mobile autoplay policies.
  await page.evaluate(() => {
    track.currentTime = track.duration - 0.45
  })
  await expect.poll(time).toBeLessThan(3)
  await playing()
  await page.evaluate(() => track.pause())
  await button(false)
  await activate()
  await playing()
  requests = 0
  await page.reload()
  await silent()
  await page.close()
}
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const origin = 'http://127.0.0.1:' + app.server.address().port
  await check(origin, false)
  await check(origin, true)
  expect(errors).toEqual([])
  console.log(
    'Music passed on desktop and phone: opt-in, playback, tree switch, visibility, retry and reload',
  )
} finally {
  await browser.close()
  await app.close()
}
