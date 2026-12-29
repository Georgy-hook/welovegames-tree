// Real browser/server integration. Force only network failures and delays.
// No game state is injected. Tabs play as the same guest in an isolated store.
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { setTimeout as sleep } from 'node:timers/promises'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { toggle } from './arcade-strategy.mjs'
import { coinLimit } from '../shared/arcade.mjs'

const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const host = 'http://127.0.0.1:' + app.server.address().port
const { id, token } = app.store.login().result
const baseline = app.store.me(id).coins
const browser = await launchGraphics({ args: ['--mute-audio'] })
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
})
await context.addCookies([{ name: 'wlgtree', value: token, url: host, httpOnly: true }])
await context.addInitScript((id) => {
  localStorage.setItem('guide-' + id, '1')
  localStorage.setItem('motion', 'off')
  localStorage.setItem('lang', 'ru')
  localStorage.setItem('virtualPad', 'off')
}, id)
const errors = []
const downloads = new Map()
let boardStyles = 0
const timeout = setTimeout(() => {
  throw Error('Recovery timed out')
}, 85000)
let holdBalance = false,
  releaseBalance,
  secondaryGame,
  holdResult = false,
  releaseResult,
  game,
  close,
  syncs = 0,
  starts = 0
async function tab(primary = false) {
  const page = await context.newPage()
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === host ? route.continue() : route.abort(),
  )
  if (primary) {
    // Network interception disables the browser HTTP cache. The dialog owns
    // a small, strictly local cache for its lifetime, even across disconnects.
    page.on('request', (request) => {
      const file = new URL(request.url()).pathname
      if (
        /^\/(?:art|arcade)\/(?:game\d|arc-lamp|snake-head|fair\/(?:ribbon|ticket-\w+))\.webp$/.test(file)
      )
        downloads.set(file, (downloads.get(file) || 0) + 1)
    })
    await page.route('**/art/game2.webp', (route) => route.abort(), { times: 1 })
    // Vite waits for the stylesheet before importing the JS module. Its
    // rejection must not poison the shared promise across all six boards.
    await page.route('**/assets/Round-*.css', (route) => {
      boardStyles++
      return boardStyles === 1 ? route.abort() : route.continue()
    })
    await page.routeWebSocket('**/socket.io/**', (client) => {
      const server = client.connectToServer()
      close = () => client.close({ code: 1012, reason: 'test reconnect' })
      let balanceId
      client.onMessage((msg) => {
        if (holdBalance && typeof msg === 'string')
          balanceId ??= /^42(\d+)\["game:balance"\]/.exec(msg)?.[1]
        if (typeof msg === 'string' && msg.startsWith('42["game:sync",')) syncs++
        if (typeof msg === 'string' && msg.startsWith('42["game:start",')) starts++
        server.send(msg)
      })
      server.onMessage((msg) => {
        if (balanceId && typeof msg === 'string' && msg.startsWith('43' + balanceId + '[')) {
          balanceId = undefined
          releaseBalance = () => client.send(msg)
          return
        }
        if (typeof msg === 'string' && msg.startsWith('42["game",')) {
          game = JSON.parse(msg.slice(2))[1]
          if (holdResult && game.result) {
            releaseResult = () => client.send(msg)
            return
          }
        }
        client.send(msg)
      })
    })
  } else {
    page.on('websocket', (ws) =>
      ws.on('framereceived', ({ payload }) => {
        if (typeof payload === 'string' && payload.startsWith('42["game",'))
          secondaryGame = JSON.parse(payload.slice(2))[1]
      }),
    )
  }
  await page.goto(host)
  await page.locator('.shortcut.games').tap()
  await page.locator('.wg-choice:enabled').first().waitFor()
  return page
}
async function solve(page, state = () => game, fallback) {
  let checked = 0
  while (!state().result) {
    const snapshot = state()
    if (!snapshot.blocked) {
      const grid = page.locator('.wg-lights')
      await expect(grid).toHaveAttribute('aria-busy', 'false')
      await sleep(115)
      if (fallback && snapshot.level !== checked) {
        const lamps = await grid
          .locator('button img')
          .evaluateAll(
            (icons, src) => icons.filter((icon) => icon.currentSrc === src && icon.naturalWidth).length,
            fallback,
          )
        assert.equal(lamps, snapshot.lamps.length)
        checked = snapshot.level
      }
      await grid.locator('button').nth(toggle(snapshot)).tap()
    }
    await expect.poll(() => state() !== snapshot, { intervals: [16, 35, 60] }).toBe(true)
  }
  assert.equal(state().result, 'win')
}
try {
  const p = await tab(true)
  const get = (sel) => p.locator(sel)
  const tap = (sel) => get(sel).tap()
  const back = async () => {
    await tap('.wg-back-button')
    await get('.wg-lobby').waitFor()
  }
  const covers = get('.wg-poster[data-ready]')
  const ribbon = '/arcade/fair/ribbon.webp'
  const guideRibbon = () =>
    get('.wg-guide-index').evaluate(
      (index) => getComputedStyle(index.closest('.wg-bar'), '::before').backgroundImage,
    )
  await expect(covers).toHaveCount(5)
  await expect(get('#modalHeading')).toHaveCSS('background-image', /blob:/)
  await expect(get('[data-kind=snow] .wg-poster')).toHaveCSS('content', /data:image\/webp/)
  const frames = get('.wg-choice')
  await expect
    .poll(() =>
      frames.evaluateAll(
        (nodes) =>
          nodes.filter((el) => getComputedStyle(el).backgroundImage.startsWith('url("blob:')).length,
      ),
    )
    .toBe(6)
  // Slow connections must see the correct enamel colour immediately.
  const plates = await frames.evaluateAll((nodes) =>
    nodes.map((el) => {
      const css = getComputedStyle(el)
      return [css.getPropertyValue('--ticket'), css.getPropertyValue('--fair-small-ticket')]
    }),
  )
  for (const index of [0, 1]) assert.equal(new Set(plates.map((pair) => pair[index])).size, 6)
  const memoryPlate = plates[0][0].trim()
  await tap('.wg-trophies')
  await expect(get('.wg-records img[data-menu-art*="/game"][data-ready]')).toHaveCount(6)
  await back()
  await expect(covers).toHaveCount(6)

  await expect.poll(() => boardStyles).toBe(1)
  await tap('.wg-help')
  await expect(get('.wg-guide')).toBeVisible()
  await expect
    .poll(() =>
      get('.wg-guide').evaluate((el) => getComputedStyle(el).getPropertyValue('--ticket').trim()),
    )
    .toBe(memoryPlate)
  await expect.poll(guideRibbon).toMatch(/blob:/)
  await back()
  assert.equal(downloads.get(ribbon), 1)

  // Cancel a round while the mandatory background is still arriving.
  const interrupted = Promise.withResolvers()
  await p.route(
    '**/art/arc-valley.webp',
    async (route) => {
      interrupted.resolve()
      await sleep(650)
      await route.abort().catch(() => {})
    },
    { times: 1 },
  )
  await tap('[data-kind=catch]')
  await interrupted.promise
  await expect.poll(() => boardStyles).toBe(2)
  await expect(get('.wg-preparing [role=status]')).toContainText('Таймер ещё не идёт')
  await expect(get('.wg-preparing p')).toContainText('Щит')
  await back()
  assert.equal(starts, 0)
  // A missing lamp must never cost a second of the timer or start a game.
  await p.route('**/art/arc-lamp.webp', (route) => route.abort(), { times: 1 })
  // Losing both optional variants must still leave all three fields playable.
  const failedLamps = new Set()
  await p.route(
    /\/arcade\/party\/(aqua|ruby)\.webp$/,
    (route) => {
      failedLamps.add(route.request().url())
      return route.abort()
    },
    { times: 2 },
  )
  await tap('[data-kind=lights]')
  await get('[data-result=art]').waitFor()
  assert.equal(starts, 0)
  await tap('.wg-result-buttons button')
  await get('.wg-lights').waitFor()
  const first = game.id
  assert.equal(starts, 1)
  await sleep(670)
  await expect(get('.wg-lights')).toBeVisible()

  // Second tab cannot evict this game. Its back button may only close its own request.
  const other = await tab()
  await other.locator('[data-kind=snake]').tap()
  await other.locator('[data-result=busy]').waitFor()
  await other.locator('.wg-back-button').tap()
  await p.bringToFront()
  assert.equal(game.id, first)
  holdResult = true
  const fallback = await get('.wg-lights img').first().getAttribute('src')
  await solve(p, () => game, fallback)
  assert.equal(failedLamps.size, 2)
  assert.equal(game.coins, 30)
  assert.equal(typeof releaseResult, 'function')
  await back()
  holdResult = false
  releaseResult()
  await expect(get('.wg-wallet')).toContainText(coinLimit - 30 + '/' + coinLimit)
  await expect(other.locator('.wg-wallet')).toContainText(coinLimit - 30 + '/' + coinLimit)
  await expect(get('.wg-final')).toHaveCount(0)
  await tap('.wg-trophies')
  await expect(get('[data-record=lights] [data-won]')).toHaveCount(1)
  await back()
  await other.close()

  // Interrupt a live game. Reconnect with the same cookie. There must be no
  // invisible round, no payout, and no extra action until an explicit retry.
  await tap('[data-kind=snake]')
  await get('.wg-snake').waitFor()
  const old = game.id
  const previousStarts = starts
  holdBalance = true
  await close()
  await get('[data-result=offline]').waitFor()
  await expect(get('.wg-result-buttons [role=status]')).toContainText('Сверяем лимит', {
    timeout: 15000,
  })
  await expect(get('.wg-result-buttons button')).toHaveCount(0)
  await expect.poll(() => typeof releaseBalance).toBe('function')
  holdBalance = false
  releaseBalance()
  releaseBalance = null
  await expect(get('.wg-result-buttons button')).toBeEnabled({ timeout: 15000 })
  assert.equal(starts, previousStarts)
  await tap('.wg-result-buttons button')
  await get('.wg-snake').waitFor()
  assert.notEqual(game.id, old)
  assert.equal(starts, previousStarts + 1)
  await back()
  await expect(get('.wg-wallet')).toContainText(coinLimit - 30 + '/' + coinLimit)
  assert.equal(app.store.me(id).coins, baseline + 30)
  await expect(covers).toHaveCount(6)
  for (let i = 1; i <= 6; i++) assert.equal(downloads.get('/art/game' + i + '.webp'), i === 2 ? 2 : 1)
  assert.equal(downloads.get('/art/arc-lamp.webp'), 2)
  assert.equal(downloads.get('/arcade/snake-head.webp'), 1)
  await expect(get('#modalHeading')).toHaveCSS('background-image', /blob:/)
  assert.equal(downloads.get(ribbon), 1)
  assert.equal(downloads.get('/arcade/fair/ticket-memory.webp'), 1)
  assert.equal(downloads.get('/arcade/fair/ticket-catch.webp'), 1)
  // Reopening the dialog must fetch a new set after clearing the previous one.
  await p.keyboard.press('Escape')
  await expect(get('.wg-lobby')).toHaveCount(0)
  // HTTP 200 does not guarantee a decodable image. A truncated ribbon must
  // leave the inline preview intact and be retried within this same dialog.
  await p.route(
    host + ribbon,
    (route) => route.fulfill({ status: 200, contentType: 'image/webp', body: 'RIFF....WEBP' }),
    { times: 1 },
  )
  // Keep the last full-size cover pending while the player selects another
  // game. Its HTTP slot must be free before the board can start.
  const held = Promise.withResolvers()
  await p.route(
    /\/(?:art\/game1|arcade\/fair\/ticket-memory)\.webp$/,
    async (route) => {
      await held.promise
      await route.continue().catch(() => {})
    },
    { times: 2 },
  )
  await p.evaluate(() => {
    const fetchResource = window.fetch
    window.fetch = (url, init) => {
      if (url === '/art/game1.webp' && !window.coverSignal) window.coverSignal = init.signal
      if (url === '/arcade/fair/ticket-memory.webp' && !window.ticketSignal)
        window.ticketSignal = init.signal
      return fetchResource(url, init)
    }
  })
  try {
    await Promise.all([
      p.waitForEvent('requestfinished', (request) => request.url() === host + ribbon),
      tap('.shortcut.games'),
    ])
    await expect(covers).toHaveCount(5)
    assert.equal(downloads.get('/art/game1.webp'), 2)
    assert.equal(await p.evaluate(() => window.coverSignal.aborted), false)
    await expect.poll(() => p.evaluate(() => window.ticketSignal?.aborted)).toBe(false)
    await expect(get('.wg-choice[data-kind=memory]')).toHaveCSS(
      'background-image',
      /^none, url\("data:image\/webp/,
    )
    await expect(get('.wg-choice[data-kind=catch]')).toHaveCSS('background-image', /blob:/)
    await expect(get('#modalHeading')).toHaveCSS('background-image', /^url\("data:image\/webp/)
    assert.equal(downloads.get(ribbon), 2)
    await tap('[data-kind=lights]')
    await get('.wg-lights').waitFor()
    assert.equal(await p.evaluate(() => window.coverSignal.aborted), true)
    assert.equal(await p.evaluate(() => window.ticketSignal.aborted), true)
  } finally {
    held.resolve()
  }
  // Browser Back unwinds a single screen and restores focus. Opening
  // another section must not require reloading any completed downloads.
  await p.goBack({ waitUntil: 'commit' })
  await expect(get('.wg-choice[data-kind=lights]')).toBeFocused()
  await expect(covers).toHaveCount(6)
  assert.equal(downloads.get('/art/game1.webp'), 3)
  assert.equal(downloads.get('/art/game3.webp'), 2)
  await expect(get('.wg-choice[data-kind=memory]')).toHaveCSS('background-image', /blob:/)
  assert.equal(downloads.get('/arcade/fair/ticket-memory.webp'), 3)
  assert.equal(downloads.get('/arcade/fair/ticket-catch.webp'), 2)
  await expect(get('#modalHeading')).toHaveCSS('background-image', /blob:/)
  const restored = await get('#modalHeading').evaluate(async (heading) => {
    const background = getComputedStyle(heading).backgroundImage
    const image = new Image()
    image.src = background.match(/^url\("(blob:[^"]+)"\)$/)[1]
    await image.decode()
    return background
  })
  await tap('.wg-trophies')
  await get('.wg-records').waitFor()
  await p.goBack({ waitUntil: 'commit' })
  await expect(get('.wg-trophies')).toBeFocused()
  await tap('.wg-help')
  await get('.wg-guide').waitFor()
  await expect.poll(guideRibbon).toBe(restored)
  assert.equal(downloads.get(ribbon), 3)
  await tap('.modal-games .close')
  await expect(get('.modal-games')).toHaveCount(0)
  // A stale acknowledgement arrives AFTER the other tab's real payment.
  // Never show the previous balance, even in the guide, while checking.
  const second = await tab()
  await p.bringToFront()
  holdBalance = true
  await tap('.shortcut.games')
  await expect(get('.wg-lobby-footer .wg-network')).toContainText('Сверяем лимит')
  await expect(get('.wg-choice:disabled')).toHaveCount(6)
  await expect(get('.wg-choice [data-allowance]')).toHaveCount(0)
  await tap('.wg-help')
  await expect(get('.wg-guide-go .wg-network')).toContainText('Сверяем лимит')
  await expect(get('.wg-guide-play')).toHaveCount(0)
  await expect(get('.wg-back-button')).toBeFocused()
  await p.keyboard.press('ArrowRight')
  await expect(get('.wg-guide')).toHaveAttribute('data-kind', 'snow')
  await p.keyboard.press('ArrowLeft')
  await expect(get('.wg-guide')).toHaveAttribute('data-kind', 'memory')
  await back()
  await expect(get('.wg-help')).toBeFocused()
  await tap('.wg-help')
  await expect.poll(() => typeof releaseBalance).toBe('function')
  await second.bringToFront()
  await second.locator('[data-kind=lights]').tap()
  await second.locator('.wg-lights').waitFor()
  await solve(second, () => secondaryGame)
  await p.bringToFront()
  await expect(get('.wg-guide-play')).toBeEnabled()
  await back()
  await expect(get('.wg-wallet')).toContainText(coinLimit - 60 + '/' + coinLimit)
  holdBalance = false
  releaseBalance()
  await sleep(220)
  await expect(get('.wg-wallet')).toContainText(coinLimit - 60 + '/' + coinLimit)
  assert.equal(app.store.me(id).coins, baseline + 60)
  await second.close()

  // A connected session can lose just the reply. Keep the dialog usable,
  // offer a retry and discard the old acknowledgement when it eventually arrives.
  await p.keyboard.press('Escape')
  await expect(get('.modal-games')).toHaveCount(0)
  holdBalance = true
  releaseBalance = null
  await tap('.shortcut.games')
  await expect(get('.wg-lobby-footer .wg-network[role=status]')).toBeVisible()
  await expect(get('.wg-lobby-footer button.wg-network')).toBeVisible({ timeout: 12000 })
  assert.equal(typeof releaseBalance, 'function')
  await tap('.wg-lobby-footer .wg-rank-entry')
  await get('.wg-ranks button.wg-network').waitFor()
  holdBalance = false
  await tap('.wg-ranks button.wg-network')
  await get('.wg-rank-play').waitFor()
  releaseBalance()
  await back()
  await expect(get('.wg-choice:enabled')).toHaveCount(6)
  await expect(get('.wg-wallet')).toContainText(coinLimit - 60 + '/' + coinLimit)

  // Swallow only the final game packet. The server already recorded this
  // victory. A single sync must recover it without re-entering settlement.
  await tap('[data-kind=lights]')
  await get('.wg-lights').waitFor()
  holdResult = true
  await solve(p)
  assert.equal(app.store.me(id).coins, baseline + 90)
  const before = starts,
    count = syncs
  holdResult = false
  await get('.wg-final[data-result=win]').waitFor({ timeout: 7500 })
  assert.equal(syncs, count + 1)
  assert.equal(starts, before)
  await back()
  releaseResult()
  await expect(get('.wg-wallet')).toContainText(coinLimit - 90 + '/' + coinLimit)
  assert.equal(app.store.me(id).coins, baseline + 90)
  assert.deepEqual(errors, [])
  console.log(
    'Passed: Back and close, stylesheet and cover retry, corrupted ribbon recovery and reuse, field priority, cache lifetime, cancelled load, offline art, busy tab, late payment, two wallets, lost and delayed acknowledgements, ranking retry, recovered win without double payment, disconnect and replay',
  )
} finally {
  clearTimeout(timeout)
  await browser.close()
  app.server.closeAllConnections()
  await app.close()
}
