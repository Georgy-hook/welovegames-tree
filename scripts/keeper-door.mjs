// node scripts/keeper-door.mjs after building. Exercise the real menu and the same camera as the WebGL valley.
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { createGameServer } from '../server/app.mjs'
import { launchGraphics } from './graphics-browser.mjs'
const errors = []
const browser = await launchGraphics({
  args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const { id, token } = app.store.login().result
  for (const [name, phone, minute, weather] of [
    ['desktop', false, 720, 'clear'],
    ['phone', true, 720, 'blizzard'],
  ]) {
    const viewport = phone ? { width: 390, height: 844 } : { width: 1366, height: 768 }
    const page = await browser.newPage({
      viewport,
      isMobile: phone,
      hasTouch: phone,
      deviceScaleFactor: 1,
      reducedMotion: 'no-preference',
      serviceWorkers: 'block',
    })
    page.setDefaultTimeout(15000)
    page.on('pageerror', (err) => errors.push(name + ' ' + err.message))
    page.on('console', (msg) => {
      if (
        /shader error|invalid_operation|snow contacts use the fallback|webgl: .*error/i.test(msg.text())
      )
        errors.push(msg.text().slice(-600))
    })
    await page.context().addCookies([{ url, name: 'wlgtree', value: token }])
    await page.addInitScript(
      ({ id, minute, weather }) => {
        localStorage.setItem('lang', 'ru')
        localStorage.setItem('guide-' + id, '1')
        localStorage.setItem('motion', 'on')
        localStorage.setItem('paradeMode', 'off')
        localStorage.setItem('valley-time', 'manual:' + minute)
        localStorage.setItem('valley-weather', weather)
      },
      { id, minute, weather },
    )
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
    )
    await page.goto(url)
    await page.locator('.view .winter-fir').waitFor()
    await page
      .locator('canvas.valley[data-ready][data-weather="' + weather + '"][data-minute="' + minute + '"]')
      .waitFor()
    await page.waitForFunction(() => !!document.querySelector('.game')?.valleyVisible)

    await page.evaluate(() => {
      const game = document.querySelector('.game')
      window.events = []
      game.addEventListener('door-light', (e) =>
        window.events.push({ ...e.detail, at: performance.now() }),
      )
    })
    await page.locator('.top .square').click()
    await page.locator('[data-parade]').click()
    await page.locator('button[data-scene=keeper-hello]').click()
    await page.waitForFunction(() => window.events.length > 0)

    const pose = () =>
      page.evaluate(() => {
        const game = document.querySelector('.game')
        const layer = document.querySelector('.parade')
        const field = game.fieldCamera
        const box = layer.querySelector('canvas[data-model="keeper"]').getBoundingClientRect()
        const door = game.valleyDoors.find((d) => d.name === 'Bakery')
        const x = (box.x + box.width * 0.5 - field.x) / field.scale
        const y = (box.y + box.height * 0.926 - field.y) / field.scale
        return {
          x,
          y,
          width: box.width / field.scale,
          door,
          porch: layer.hasAttribute('data-porch'),
          behind:
            Number(getComputedStyle(layer).zIndex) <
            Number(getComputedStyle(game.querySelector('.clearing-art')).zIndex),
        }
      })
    await page.locator('.parade[data-porch] canvas[data-model="keeper"]').waitFor()
    const first = await pose()
    assert.ok(
      Math.abs(first.x - first.door.x) < 3 && Math.abs(first.y - first.door.y) < 6,
      name + ' threshold ' + JSON.stringify(first),
    )
    assert.ok(first.behind && first.porch, name + ' should stay behind the lamps')
    await page.waitForFunction(() => window.events.some((event) => !event.open))
    const next = await pose()
    assert.ok(next.y > first.y && next.width > first.width && next.behind)
    const events = await page.evaluate(() => window.events.map((event) => event.open))
    assert.deepEqual(events, [true, false])
    await page.locator('.parade[data-porch]').waitFor({ state: 'detached' })
    const last = await pose()
    assert.ok(last.y > next.y && last.width > next.width && !last.porch)
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => window.events.at(-1)?.immediate)
    await page.locator('.parade[data-door]').waitFor({ state: 'detached' })
    console.log(name + ' ' + weather + ' OK')
    await page.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await app.close()
}
