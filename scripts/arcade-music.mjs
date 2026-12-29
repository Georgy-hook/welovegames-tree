// Run against a fresh build. The tree player's requests are redirected to
// a local arcade recording before reaching the server. No library MP3s play.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { arcadeTracks } from '../src/music/arcadeMusic.js'
import { launchGraphics } from './graphics-browser.mjs'
import { toggle } from './arcade-strategy.mjs'

assert.ok(arcadeTracks.length, 'At least one released arcade track is needed')
const path = (kind) => '/music/arcade/' + kind + '.mp3'
const primary = arcadeTracks.includes('lights') ? 'lights' : arcadeTracks[0]
const fixture = path(arcadeTracks.find((kind) => kind !== primary) ?? primary)
const browser = await launchGraphics({ args: ['--mute-audio'] })
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const held = Promise.withResolvers()
const downloads = []
const errors = []
let game, mode
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const host = 'http://127.0.0.1:' + app.server.address().port
  const { id, token } = app.store.login().result
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.context().addCookies([{ name: 'wlgtree', value: token, url: host, httpOnly: true }])
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== host) return route.abort()
    if (!url.pathname.endsWith('.mp3') || url.pathname === '/sounds/winter.mp3') return route.continue()
    if (/^\/music\/[^/]+\.mp3$/.test(url.pathname)) return route.continue({ url: host + fixture })
    if (!arcadeTracks.some((kind) => path(kind) === url.pathname)) {
      errors.push('Unexpected audio ' + url.pathname)
      return route.abort()
    }
    downloads.push(url.pathname)
    if (mode === 'fail') return route.fulfill({ status: 503, body: '' })
    if (mode === 'slow') await held.promise
    return route.continue()
  })
  page.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string' && payload.startsWith('42["game",'))
        game = JSON.parse(payload.slice(2))[1]
    }),
  )
  await page.addInitScript((id) => {
    localStorage.setItem('guide-' + id, '1')
    localStorage.setItem('motion', 'off')
    localStorage.setItem('paradeMode', 'off')
    localStorage.setItem('lang', 'ru')
    localStorage.setItem('giftSound', 'off')
    localStorage.setItem('arcade-sounds', 'on')
    localStorage.setItem('arcadeLevel', '37')
    window.players = []
    window.overlap = false
    const play = HTMLAudioElement.prototype.play
    HTMLAudioElement.prototype.play = function (...args) {
      if (!players.includes(this)) players.push(this)
      if (players.some((p) => p !== this && !p.paused)) window.overlap = true
      return play.apply(this, args)
    }
  }, id)
  const get = (s) => page.locator(s)
  const tap = (s) => get(s).tap()
  const music = get('.wg-music')
  const open = async () => {
    await tap('.shortcut.games')
    await get('.wg-choice:enabled').first().waitFor()
    await expect(music).toHaveAccessibleName('Музыка мини-игр')
  }
  async function enter(kind) {
    game = null
    await tap('.wg-choice[data-kind=' + kind + ']')
    await expect.poll(() => game?.kind).toBe(kind)
    assert.ok(!game.result, 'Game failed to start: ' + game.result)
  }
  async function playing(kind) {
    if (kind) await expect(music).toHaveAttribute('data-state', 'playing')
    await page.waitForFunction(
      (src) => {
        const active = players.filter((p) => !p.paused)
        if (active.length !== 1) return false
        const p = active[0]
        if (p.readyState < 2 || p.currentTime < 0.04) return false
        return src ? p.loop && new URL(p.src).pathname === src : p === players[0] && !p.loop
      },
      kind ? path(kind) : null,
    )
  }
  const time = () => page.evaluate(() => players.find((p) => !p.paused)?.currentTime)
  const count = () => page.evaluate(() => players.length)
  const silent = () => page.evaluate(() => players.every((p) => p.paused))
  const back = async () => {
    await tap('.wg-back-button')
    await get('.wg-lobby').waitFor()
  }
  const close = async () => {
    await tap('.modal-games .close')
    await expect(get('.modal-games')).toHaveCount(0)
  }
  // Frozen pages cannot be inspected while suspended. Use the same
  // deterministic visibility events as scripts/music.mjs to check both clocks.
  const hide = (hidden) =>
    page.evaluate((hidden) => {
      Object.defineProperties(document, {
        hidden: { configurable: true, value: hidden },
        visibilityState: { configurable: true, value: hidden ? 'hidden' : 'visible' },
      })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)

  await page.goto(host)
  await open()
  await expect(music).toHaveAttribute('data-state', 'off')
  await enter(primary)
  if (primary === 'lights') {
    await expect(music).toHaveAttribute('aria-keyshortcuts', 'Shift+N')
    await page.keyboard.press('n')
    await expect(get('.wg-lights [data-hint]')).toBeFocused()
    await expect(music).toHaveAttribute('data-state', 'off')
  }
  await back()
  await expect(music).toHaveAttribute('aria-keyshortcuts', 'N')
  assert.equal(await count(), 0)
  assert.deepEqual(downloads, [])
  await close()
  await tap('.music-toggle')
  await playing()
  await open()
  await page.keyboard.press('n')
  await expect(music).toHaveAttribute('data-state', 'ready')
  await expect(get('.wg-sound')).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('m')
  await expect(get('.wg-sound')).toHaveAttribute('aria-pressed', 'true')
  assert.equal(await page.evaluate(() => localStorage.getItem('giftSound')), 'on')
  await page.keyboard.press('m')
  await expect(get('.wg-sound')).toHaveAttribute('aria-pressed', 'false')
  assert.equal(await page.evaluate(() => localStorage.getItem('giftSound')), 'on')
  assert.equal(await page.evaluate(() => localStorage.getItem('arcade-sounds')), 'off')
  assert.equal(await page.evaluate(() => localStorage.getItem('arcadeLevel')), '37')
  await expect(music).toHaveAttribute('aria-pressed', 'true')
  assert.deepEqual(downloads, [])
  await playing()

  // Force a real transfer stall. The board and server continue independently.
  mode = 'slow'
  await enter(primary)
  await expect(music).toHaveAttribute('data-state', 'loading')
  await expect.poll(() => downloads[0]).toBe(path(primary))
  const stopped = await page.evaluate(() => players[0].currentTime)
  assert.ok(stopped > 0)
  if (primary === 'lights') {
    await get('.wg-lights button').nth(toggle(game)).tap()
    await expect.poll(() => game.turn).toBe(1)
  }
  await expect(music).toHaveAttribute('data-state', 'loading')
  mode = null
  held.resolve()
  await playing(primary)
  assert.ok(Math.abs((await page.evaluate(() => players[0].currentTime)) - stopped) < 0.05)
  await hide(true)
  assert.ok(await silent())
  await expect(music).toHaveAttribute('data-state', 'paused')
  await hide(false)
  await playing(primary)
  const before = await count()
  if (primary === 'lights') {
    while (!game.result) {
      const frame = game
      if (!frame.blocked) {
        await expect(get('.wg-lights')).toHaveAttribute('aria-busy', 'false')
        await sleep(110)
        await get('.wg-lights button').nth(toggle(frame)).tap()
      }
      await expect.poll(() => game !== frame, { intervals: [20, 50, 100] }).toBe(true)
    }
    await expect(get('.wg-final')).toHaveAttribute('data-result', 'win')
    const at = await time()
    await get('.wg-result-buttons button').first().tap()
    await get('.wg-lights').waitFor()
    await playing(primary)
    assert.equal(await count(), before)
    assert.ok((await time()) >= at)
  }
  const marker = await time()
  await back()
  await playing()
  assert.ok((await time()) >= stopped - 0.05)
  await enter(primary)
  await playing(primary)
  assert.ok((await time()) >= marker - 0.1)
  if (primary === 'lights') {
    const turn = game.turn
    await page.keyboard.press('Shift+n')
    await expect(music).toHaveAttribute('data-state', 'off')
    assert.equal(game.turn, turn, 'Music shortcut must not spend a hint')
  } else await tap('.wg-music')
  await playing()
  await expect(music).toHaveAttribute('data-state', 'off')
  mode = 'fail'
  await tap('.wg-music')
  await expect(music).toHaveAttribute('data-state', 'error')
  await playing()
  mode = null
  await tap('.wg-music')
  await playing(primary)
  await close()
  await playing()
  await tap('.music-toggle')
  await expect.poll(silent).toBe(true)
  await open()
  await expect(music).toHaveAttribute('data-state', 'ready')
  await expect(get('.wg-sound')).toHaveAttribute('aria-pressed', 'false')
  for (const kind of arcadeTracks) {
    await enter(kind)
    await playing(kind)
    await back()
    assert.ok(await silent())
  }
  await close()
  assert.deepEqual(new Set(downloads), new Set(arcadeTracks.map(path)))
  assert.equal(await page.evaluate(() => window.overlap), false)
  assert.ok(await page.evaluate(() => players.slice(1).every((p) => !p.hasAttribute('src'))))
  assert.deepEqual(errors, [])
  console.log('Arcade music passed for ' + arcadeTracks.join(', '))
} finally {
  held.resolve()
  await browser.close()
  app.server.closeAllConnections()
  await app.close()
}
