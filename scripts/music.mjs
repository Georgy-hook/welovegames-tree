// Run after a Vite build. Use real MP3 decoding and ended events. Only the speakers are muted.
import { once } from 'node:events'
import { chromium, expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { tracks } from '../src/music/tracks.js'

const playlist = new Map(tracks.map((track) => ['/music/' + track.id + '.mp3', track]))
expect(tracks).toHaveLength(10)
expect(playlist.size).toBe(10)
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
  const requests = []
  const delayed = Promise.withResolvers()
  let failure = null
  let broken, previousPath
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname.startsWith('/music/')) {
      requests.push(url.pathname)
      // A decoder may make several Range requests for one source.
      if (failure === 'one' && url.pathname !== previousPath) broken ??= url.pathname
      if (failure === 'slow' || failure === 'all' || url.pathname === broken) {
        if (failure === 'slow') await delayed.promise
        return route.fulfill({ status: 503, body: '' })
      }
    }
    return route.continue()
  })
  await page.addInitScript((phone) => {
    if (phone) localStorage.setItem('lang', 'en')
    window.players = new Set()
    window.ends = 0
    window.attempts = []
    const play = HTMLAudioElement.prototype.play
    HTMLAudioElement.prototype.play = function (...args) {
      if (!players.has(this)) {
        players.add(this)
        this.addEventListener('ended', () => window.ends++, true)
      }
      attempts.push(new URL(this.src).pathname)
      window.track = this
      return play.apply(this, args)
    }
  }, phone)
  const toggle = page.locator('.music-toggle')
  const next = page.locator('.music-next')
  const labels = phone ? ['Play music', 'Pause music'] : ['Включить музыку', 'Выключить музыку']
  const activate = (control = toggle) => (phone ? control.tap() : control.press('Enter'))
  async function button(on) {
    await expect(toggle).toBeInViewport({ ratio: 0.99 })
    await expect(toggle).toBeEnabled()
    await expect(toggle).toHaveAttribute('aria-pressed', String(on))
    await expect(toggle).toHaveAccessibleName(labels[+on])
    if (!on) await expect(next).toBeHidden()
  }
  async function silent() {
    await expect(page.locator('.avatar')).toBeVisible()
    await button(false)
    await expect(toggle).toHaveAttribute('title', labels[0])
    expect(await page.evaluate(() => players.size)).toBe(0)
    expect(requests).toEqual([])
  }
  const time = () => page.evaluate(() => track.currentTime)
  const paused = () => page.waitForFunction(() => [...players].every((audio) => audio.paused))
  async function playing(previous = '', after = 0) {
    await page.waitForFunction(
      ({ previous, after }) =>
        window.track?.currentSrc &&
        new URL(track.currentSrc).pathname !== previous &&
        !track.paused &&
        track.readyState >= 2 &&
        track.currentTime > after + 0.06,
      { previous, after },
    )
    const path = await page.evaluate(() => new URL(track.currentSrc).pathname)
    expect(playlist.has(path), path).toBe(true)
    await button(true)
    await expect(toggle).toHaveAttribute('aria-busy', 'false')
    await expect(next).toBeInViewport({ ratio: 0.99 })
    await expect(next).toBeEnabled()
    await expect(next).toHaveAccessibleName(phone ? 'Next track' : 'Следующий трек')
    const title = playlist.get(path)[phone ? 'en' : 'ru']
    const { bars, beats, bpm } = playlist.get(path)
    const duration = await page.evaluate(() => track.duration)
    expect(Math.abs(duration - (60 * bars * beats) / bpm), path).toBeLessThan(0.1)
    expect(await toggle.getAttribute('title')).toContain(title)
    await expect(toggle).toHaveAccessibleDescription(title)
    await expect(toggle).toContainText(title)
    if (await page.evaluate(() => 'mediaSession' in navigator && 'MediaMetadata' in window)) {
      await expect.poll(() => page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe(title)
    }
    expect(
      await page.evaluate(
        () =>
          !track.loop &&
          !track.muted &&
          track.volume > 0 &&
          [...players].filter((audio) => !audio.paused).length === 1,
      ),
    ).toBe(true)
    return path
  }
  const hide = (hidden) =>
    page.evaluate((hidden) => {
      Object.defineProperties(document, {
        hidden: { configurable: true, value: hidden },
        visibilityState: { configurable: true, value: hidden ? 'hidden' : 'visible' },
      })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)

  await page.goto(origin)
  await silent()
  failure = 'slow'
  if (phone) await toggle.tap()
  else await toggle.click()

  await expect.poll(() => requests.length).toBeGreaterThan(0)
  await button(true)
  await expect(toggle).toHaveAttribute('aria-busy', 'true')
  await activate()
  await button(false)
  await paused()
  failure = null

  delayed.resolve()
  await page.waitForFunction(() => !!track.error)
  await button(false)
  await expect(page.locator('.toast')).toHaveCount(0)

  // A complete outage must stop after one pass, leaving a usable retry button.
  requests.length = 0
  await page.evaluate(() => (attempts.length = 0))
  failure = 'all'
  await activate()
  await expect(page.locator('.toast')).toContainText(phone ? 'Tap again' : 'Нажмите ещё раз')
  await button(false)
  await paused()
  await expect(toggle).toHaveAttribute('title', labels[0])
  expect(new Set(requests)).toEqual(new Set(playlist.keys()))
  expect(await page.evaluate(() => attempts.slice().sort())).toEqual([...playlist.keys()].sort())
  failure = null
  await activate()
  await playing()
  // Start with a fresh queue. A manual retry can resume in the middle of a round.
  requests.length = 0
  await page.reload()
  await silent()
  await activate()
  let current = await playing()
  expect(new Set(requests)).toEqual(new Set([current]))
  if (phone) {
    // At 320 px a long balance shares the top row with the skip control.
    const purse = page.locator('.purse')
    const normal = await purse.locator('.coins').innerText()
    await purse.evaluate((el) => {
      el.dataset.long = 'true'
      el.querySelector('.coins').lastChild.textContent = '99999999'
    })
    await expect(page.locator('.avatar')).toBeInViewport({ ratio: 0.99 })
    await expect(next).toBeInViewport({ ratio: 0.99 })
    await purse.evaluate((el, balance) => {
      delete el.dataset.long
      el.querySelector('.coins').lastChild.textContent = balance
    }, normal)
  }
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
  expect(await playing('', before)).toBe(current)
  expect(await page.evaluate(() => track === original && !window.interrupted)).toBe(true)
  await hide(true)
  await paused()
  const stopped = await time()
  await hide(false)
  expect(await playing('', stopped)).toBe(current)
  if (phone) await page.setViewportSize({ width: 812, height: 375 })
  if (phone) await toggle.tap()
  else await toggle.press('Space')
  await button(false)
  await paused()
  await hide(true)
  await hide(false)
  await button(false)
  await paused()
  expect(await toggle.getAttribute('title')).toContain(playlist.get(current)[phone ? 'en' : 'ru'])
  const resumed = await time()
  await activate()
  expect(await playing('', resumed)).toBe(current)

  // Seek close to the end, preserving the browser's real pause/ended ordering.
  const round = []
  for (let i = 0; i < playlist.size; i++) {
    round.push(current)
    await page.evaluate(() => {
      track.currentTime = track.duration - 0.18
    })
    await page.waitForFunction((n) => ends >= n, i + 1)
    current = await playing(current)
  }
  expect(round.slice().sort()).toEqual([...playlist.keys()].sort())
  expect(await page.evaluate(() => ends)).toBe(playlist.size)
  expect(await page.evaluate(() => track === original && players.size === 1)).toBe(true)
  await activate(next)
  current = await playing(current)
  if (phone) await page.setViewportSize({ width: 320, height: 480 })
  previousPath = current
  failure = 'one'
  await activate(next)
  current = await playing(current)
  expect(broken).toBeTruthy()
  expect(current).not.toBe(broken)
  await expect(page.locator('.toast')).toHaveCount(0)
  failure = null
  broken = undefined
  await page.evaluate(() => track.pause())
  await button(false)
  await activate()
  expect(await playing()).toBe(current)
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')))
  await paused()
  await button(false)
  await activate()
  await playing()
  requests.length = 0
  await page.reload()
  await silent()
  await page.close()
}
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const origin = 'http://127.0.0.1:' + app.server.address().port
  await Promise.all([check(origin, false), check(origin, true)])

  expect(errors).toEqual([])
  console.log(
    'Music passed on desktop and phone: shuffle, real endings, skip, recovery, visibility and reload',
  )
} finally {
  await browser.close()
  await app.close()
}
