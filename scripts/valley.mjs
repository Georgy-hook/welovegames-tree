// Run against dist. Only the local wall clock is fixed. WebGL, camera gestures,
// CSS animations and the private server's reward clock all run normally.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import sharp from 'sharp'
import { createGameServer } from '../server/app.mjs'
import { pinchTree } from './camera-gestures.mjs'
import { launchGraphics } from './graphics-browser.mjs'

const sky = '.game > .village > canvas.valley'
const local = 13 * 60 + 42
const weather = (name) => '[data-weather-choice="' + name + '"]'

// Compare the composited 3D layer, even when WebGL has already discarded its
// backbuffer. Exclude moving sprites, falling flakes, HUD and the tree's glow.
async function sample(page) {
  const shot = await page.screenshot({
    style: '.game > :not(.village), .village > :not(canvas.valley) {visibility:hidden!important}',
  })
  return sharp(shot).resize(64, 40, { fit: 'fill' }).removeAlpha().raw().toBuffer()
}
function difference(a, b) {
  return a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length
}

async function drag(page, phone, thumb, track, fraction) {
  const box = await thumb.boundingBox()
  const rail = await track.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const end = rail.x + rail.width * fraction
  if (!phone) {
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(end, y, { steps: 10 })
    await page.mouse.up()
    return
  }
  const input = await page.context().newCDPSession(page)
  try {
    for (let i = 0; i <= 10; i++)
      await input.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [{ id: 1, x: x + ((end - x) * i) / 10, y }],
      })
    await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } finally {
    await input.detach()
  }
}

async function exercise(page, url, account, phone) {
  const q = (s) => page.locator(s)
  const press = async (control) => (phone ? control.tap() : control.click())
  const canvas = q(sky)
  const control = q('.time-dial [role=slider]')
  const thumb = q('.time-dial .time-thumb')
  const track = q('.time-rail')
  const flakes = q('.falling-snow img')
  const auto = q('[data-local-time]')
  const frame = async (minute, preset) => {
    await expect(canvas).toHaveAttribute('data-ready', { timeout: 16000 })
    await expect(canvas).toHaveAttribute('data-minute', String(minute))
    await expect(canvas).toHaveAttribute('data-weather', preset)
    await expect(q('.game')).toHaveClass(minute >= 420 && minute < 1020 ? /\bday\b/ : /\bnight\b/)
    await expect(canvas).toBeVisible()
  }
  const open = async () => {
    if (phone && !(await control.isVisible())) await press(q('.time-open'))
    await expect(control).toBeVisible()
    await expect(control).toHaveAccessibleName(phone ? /time/i : /время/i)
  }
  const choose = async (option) => {
    await open()
    await press(thumb)
    await expect(auto).toBeVisible()
    await expect(q('[data-weather-choice]')).toHaveCount(4)
    await expect(q('[data-weather-choice][aria-pressed=true]')).toHaveCount(1)
    await press(option === 'auto' ? auto : q(weather(option)))
    await expect(auto).toBeHidden()
  }
  await page.context().addCookies([{ url, name: 'wlgtree', value: account.token }])
  await page.clock.setFixedTime(new Date('2026-12-24T10:42:00Z'))
  await page.addInitScript(
    ({ id, lang }) => {
      localStorage.setItem('guide-' + id, '1')
      localStorage.setItem('lang', lang)
      localStorage.setItem('paradeMode', 'off')
    },
    { id: account.id, lang: phone ? 'en' : 'ru' },
  )
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  await page.goto(url)
  await frame(local, 'snow')
  const foreground = async () => {
    await page.waitForFunction(() => !!document.querySelector('.game').valleyVisible)
    const result = await page.evaluate(() => {
      const game = document.querySelector('.game')
      let hidden = 0,
        center = 0
      for (let x = 0; x < 160; x++)
        for (let y = 0; y < 100; y++) {
          if (game.valleyVisible((x + 0.5) / 160, (y + 0.5) / 100)) continue
          hidden++
          if ((x > 52 && x < 108) || y < 50) center++
        }
      return { hidden, center }
    })
    expect(result.center).toBe(0)
    expect(result.hidden).toBeGreaterThan(0)
    expect(result.hidden).toBeLessThan(1600)
  }
  await foreground()
  await expect(flakes.first()).toBeVisible()
  const snowCount = await flakes.count()
  const noon = await sample(page)
  await open()
  await drag(page, phone, thumb, track, 0.12)
  await expect(q('.game.night')).toBeVisible()
  await expect(q('.time-dial')).not.toHaveAttribute('data-auto')
  await expect(q('.date b')).toHaveText('13:42')
  const minute = Number(await control.getAttribute('aria-valuenow'))
  expect(minute).toBeGreaterThan(0)
  expect(minute).toBeLessThan(360)
  await frame(minute, 'snow')
  await expect(auto).toBeHidden()
  await expect(q('.view')).not.toHaveAttribute('data-detail')
  expect(Math.abs(minute - 0.12 * 1439), 'Thumb did not finish under the pointer').toBeLessThan(20)
  const night = await sample(page)
  expect(difference(noon, night), 'Light did not change in the valley').toBeGreaterThan(10)
  await choose('blizzard')
  await frame(minute, 'blizzard')
  await expect.poll(() => flakes.count()).toBeGreaterThan(snowCount)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await frame(minute, 'blizzard')
  await expect(q('.time-dial')).not.toHaveAttribute('data-auto')
  await expect.poll(() => flakes.count()).toBeGreaterThan(snowCount)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(flakes).toHaveCount(0)
  await frame(minute, 'blizzard')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect.poll(() => flakes.count()).toBeGreaterThan(snowCount)
  await choose('clear')
  await frame(minute, 'clear')
  await expect(flakes).toHaveCount(0)
  const clear = await sample(page)
  await choose('fog')
  await frame(minute, 'fog')
  await expect(flakes).toHaveCount(0)
  const fog = await sample(page)
  expect(difference(clear, fog), 'Fog did not change the landscape').toBeGreaterThan(2)
  await choose('auto')
  await frame(local, 'fog')
  await expect(q('.time-dial')).toHaveAttribute('data-auto')
  await choose('snow')
  await frame(local, 'snow')
  if (!phone) {
    await control.press('Home')
    await frame(0, 'snow')
    await control.press('ArrowRight')
    await frame(15, 'snow')
    await control.press('Enter')
    await expect(auto).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(auto).toBeHidden()
    await choose('auto')
    await frame(local, 'snow')
  }

  // WebGL can be lost when another tab takes the GPU.
  // Change the weather while the fallback is showing. Restore the *latest* state.
  await canvas.evaluate((el) => {
    const loss = el.getContext('webgl2').getExtension('WEBGL_lose_context')
    if (!loss) throw Error('Cannot simulate context loss')
    window.resumeValley = () => loss.restoreContext()
    loss.loseContext()
  })
  await expect(canvas).not.toHaveAttribute('data-ready')
  await choose('clear')
  await expect(flakes).toHaveCount(0)
  await page.evaluate(() => window.resumeValley())
  await frame(local, 'clear')
  await foreground()
  const restored = await sample(page)
  expect(difference(restored, clear), 'Stale night sky after recovery').toBeGreaterThan(10)

  const start = await canvas.boundingBox()
  const view = q('.view')
  if (phone) await pinchTree(page)
  else await view.press('+')
  await expect(view).toHaveAttribute('data-detail')
  await expect(view).not.toHaveAttribute('data-camera')
  const { x, y, scale } = await q('.game').evaluate((el) => el.fieldCamera)
  expect(scale).toBeGreaterThan(1.05)
  const zoom = await canvas.boundingBox()
  for (const key of ['x', 'y', 'width', 'height']) {
    const expected = start[key] * scale + (key === 'x' ? x : key === 'y' ? y : 0)
    expect(Math.abs(zoom[key] - expected), 'Valley slipped on ' + key).toBeLessThan(1)
  }

  const count = async () => Number(await canvas.getAttribute('data-frame'))
  expect(await count()).toBeGreaterThan(0)
  await expect
    .poll(
      async () => {
        const initial = await count()
        await page.waitForTimeout(800)
        return (await count()) - initial
      },
      { timeout: 6000, message: 'Idle valley is still rendering' },
    )
    .toBe(0)
  // Restore manual time and weather even when the owner returns from a
  // different orientation. The real clock is still fixed at 13:42.
  await view.press('0')
  await expect(view).not.toHaveAttribute('data-detail')
  await open()
  await control.press('End')
  await frame(1439, 'clear')
  await choose('fog')
  await page.reload()
  await frame(1439, 'fog')
  await expect(q('.time-dial')).not.toHaveAttribute('data-auto')
  if (phone) {
    for (const [width, height] of [
      [844, 390],
      [320, 568],
    ]) {
      const old = await q('.game').evaluate((el) => el.style.getPropertyValue('--valley-cutout'))
      await page.setViewportSize({ width, height })
      await page.waitForFunction((old) => {
        const url = document.querySelector('.game').style.getPropertyValue('--valley-cutout')
        return !!url && url !== old
      }, old)
      await open()
      await press(thumb)
      for (const button of await q('.time-skies button').all()) {
        await expect(button).toBeInViewport({ ratio: 0.99 })
        expect(
          await button.evaluate((el) => {
            const r = el.getBoundingClientRect()
            return el.contains(document.elementFromPoint(r.x + r.width * 0.5, r.y + r.height * 0.5))
          }),
        ).toBe(true)
      }
      await press(q(weather('clear')))
      await frame(1439, 'clear')
    }
  }
  await choose('auto')
  await frame(local, phone ? 'clear' : 'fog')
  console.log(phone ? 'Phone EN' : 'Desktop RU', {
    minute,
    dayNight: difference(noon, night),
    fog: difference(clear, fog),
    scale,
  })
}

const browser = await launchGraphics({
  args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const errors = []
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  for (const phone of [false, true]) {
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 768 },
      hasTouch: phone,
      isMobile: phone,
      serviceWorkers: 'block',
      timezoneId: 'Europe/Moscow',
      reducedMotion: 'no-preference',
    })
    page.setDefaultTimeout(9000)
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('console', (msg) => {
      if (/WebGL: INVALID|Shader Error/.test(msg.text())) errors.push(msg.text())
    })
    await exercise(page, url, app.store.login().result, phone)
    await page.close()
  }
  expect(errors).toEqual([])
} finally {
  await browser.close()
  await app.close()
}
