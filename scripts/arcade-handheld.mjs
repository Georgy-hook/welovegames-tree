// Run one real mobile viewport on the same local game server as the bots.
// Only the arcade is throttled. Set up and verify the shared tree first.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { shapes } from '../shared/baubles.mjs'
import { launchGraphics } from './graphics-browser.mjs'

export async function handheld(store, url) {
  const people = Array.from({ length: 150 }, () => store.login().result)
  for (const { id } of people) for (let n = 0; n < 3; n++) store.act(id, { type: 'feed' })
  for (const [i, { id }] of people.entries()) {
    const item = store.act(id, { type: 'buy', key: 'toy' + (1 + (i % 6)) }).result
    store.act(id, { type: 'place', id: item.id, x: 0.5, y: 0.55, shape: shapes[i % shapes.length] })
    store.act(id, { type: 'share', id: item.id })
  }
  const expected = store.world().items.map((i) => [i.id, i.shape])
  assert.equal(expected.length, 150)
  const { id, token } = store.login().result
  const initial = store.me(id).coins
  const browser = await launchGraphics({ args: ['--mute-audio'] })
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: 'ru-RU',
    })
    page.setDefaultTimeout(15000)
    const errors = []
    const find = (selector) => page.locator(selector)
    const tap = (selector) => find(selector).tap()
    page.on('pageerror', (error) => errors.push(error.message))
    await page.context().addCookies([{ url, name: 'wlgtree', value: token }])
    await page.addInitScript((id) => {
      localStorage.setItem('guide-' + id, '1')
      localStorage.setItem('paradeMode', 'off')
      localStorage.setItem('lang', 'ru')
      localStorage.setItem('virtualPad', 'on')
      localStorage.setItem('motion', 'on')
    }, id)
    const cdp = await page.context().newCDPSession(page)
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
    )
    let game, connection
    await page.routeWebSocket('**/socket.io/**', (client) => {
      const server = client.connectToServer()
      connection = server
      client.onMessage((msg) =>
        setTimeout(() => {
          if (connection === server) server.send(msg)
        }, 100),
      )
      server.onMessage((msg) =>
        setTimeout(() => {
          if (connection !== server) return
          if (typeof msg === 'string' && msg.startsWith('42["game",')) game = JSON.parse(msg.slice(2))[1]
          client.send(msg)
        }, 100),
      )
    })
    async function verifyTree() {
      const toys = find('.view[data-view=world] .hanging[data-solid][data-projected]')
      await expect(toys).toHaveCount(expected.length, { timeout: 25000 })
      assert.deepEqual(
        await toys.evaluateAll((nodes) => nodes.map((x) => [x.dataset.ornament, x.dataset.solid])),
        expected,
      )
    }
    await page.goto(url + '/?stream=1', { waitUntil: 'domcontentloaded' })
    await find('.offline').waitFor({ state: 'hidden' })
    await verifyTree()
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 100,
      downloadThroughput: 90000,
      uploadThroughput: 45000,
    })
    const frames = () =>
      page.evaluate(() => {
        let start = 0,
          last = 0,
          frames = [],
          task
        function measure(now) {
          if (last) frames.push(now - last)
          else start = now
          last = now
          task = requestAnimationFrame(measure)
        }
        window.arcadeResults = () => {
          cancelAnimationFrame(task)
          const sorted = frames.toSorted((a, b) => a - b)
          return {
            frames: frames.length,
            avgFps: Math.round((frames.length * 1000) / (last - start)),
            p95Ms: +sorted[Math.floor(sorted.length * 0.95)].toFixed(2),
            p99Ms: +sorted[Math.floor(sorted.length * 0.99)].toFixed(2),
            over50ms: frames.filter((n) => n > 50).length,
          }
        }
        task = requestAnimationFrame(measure)
      })
    async function play() {
      // The public menu time includes input and checking the coin limit.
      // Split out network contention from the first render and server wait.
      await page.evaluate(() => {
        performance.setResourceTimingBufferSize(1500)
        const timing = (window.arcadeTiming = { start: performance.now() })
        document.querySelector('.shortcut.games').addEventListener(
          'pointerdown',
          () => {
            timing.pressed = performance.now()
          },
          { once: true },
        )
        const observer = new MutationObserver(() => {
          if (!timing.lobby && document.querySelector('.wg-lobby')) timing.lobby = performance.now()
          if (document.querySelector('.wg-choice:enabled')) {
            timing.ready = performance.now()
            observer.disconnect()
          }
        })
        observer.observe(document.querySelector('#root'), {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['disabled'],
        })
      })
      const start = performance.now()
      await tap('.shortcut.games')
      await find('.wg-choice:enabled').first().waitFor()
      const menuMs = Math.round(performance.now() - start)
      const menuDetails = await page.evaluate(() => {
        const { start, pressed, lobby, ready } = window.arcadeTiming
        const elapsed = (mark) => (Number.isFinite(mark) ? Math.round(mark - start) : null)
        const all = performance.getEntriesByType('resource')
        return {
          pressedMs: elapsed(pressed),
          lobbyMs: elapsed(lobby),
          readyMs: elapsed(ready),
          assets: all
            .filter((e) => /\/assets\/Games-[\w-]+\.(js|css)$/.test(e.name))
            .map((e) => ({
              file: e.name.split('/').pop(),
              startMs: elapsed(e.startTime),
              sentMs: elapsed(e.requestStart),
              endMs: elapsed(e.responseEnd),
              bytes: e.encodedBodySize,
            })),
          competingBytes: all
            .filter(
              (e) => e.responseEnd > start && e.startTime < ready && !/\/assets\/Games-/.test(e.name),
            )
            .reduce((sum, e) => sum + e.encodedBodySize, 0),
        }
      })
      await tap('.wg-medal')
      const loading = performance.now()
      await tap('.wg-choice[data-kind=catch]')
      await find('.wg-catch').waitFor()
      const fieldMs = Math.round(performance.now() - loading)
      await frames()
      const lanes = find('.catch-lane')
      assert.equal(game.kind, 'catch')
      assert(game.medal)
      const deadline = performance.now() + 55000
      let contacts = 0
      while (!game.result) {
        const current = game
        if (current.rows.length) {
          await lanes.nth(current.rows[0].lane).tap()
          contacts++
        }
        await expect.poll(() => game !== current, { timeout: 6500, intervals: [16, 30, 50] }).toBe(true)
        assert(performance.now() < deadline, 'Gift run stalled')
      }
      const result = await page.evaluate(() => window.arcadeResults())
      await expect(find('.wg-final')).toHaveAttribute('data-result', game.result)
      assert(game.badge, 'Medal run stopped at ' + game.caught + ' gifts')
      assert.equal(store.me(id).coins, initial + game.coins)
      assert.equal(store.me(id).arcade.catch.medal, game.caught)
      await tap('.modal-games .close')
      await find('.modal-games').waitFor({ state: 'hidden' })
      await verifyTree()
      await expect(find('button.purse')).toHaveAttribute(
        'aria-label',
        new RegExp('^Монеты ' + (initial + game.coins) + '\\.'),
      )
      assert.deepEqual(errors, [])
      return {
        viewport: '390x844 @2x',
        cpu: 6,
        kbps: 720,
        socketRttMs: 200,
        menuMs,
        menuDetails,
        fieldMs,
        ...result,
        contacts,
        caught: game.caught,
        coins: game.coins,
        ornamentsVerified: expected.length,
      }
    }
    return {
      play,
      close: () => {
        connection = null
        return browser.close()
      },
    }
  } catch (e) {
    await browser.close()
    throw e
  }
}
