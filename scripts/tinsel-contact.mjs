// Exercise both contacts on one reproducible tree. Serve the static Twitch print locally.
import crypto from 'node:crypto'
import { mock } from 'node:test'
import { syncBuiltinESMExports } from 'node:module'
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'
import { strandAnchors } from '../src/tree/tinselPath.js'
import { launchGraphics } from './graphics-browser.mjs'

const browser = await launchGraphics({ args: ['--mute-audio'] })
const image = 'https://static-cdn.jtvnw.net/emoticons/v2/123/static/dark/3.0'
const emote = { key: 'twitch_123', name: 'wlgSmile', image, price: 32, rarity: 'common' }
const app = createGameServer({
  dbPath: ':memory:',
  extras: [emote],
  twitch: () => false,
  percent: () => 99,
})
const { store } = app
// Choose the first species and crown and seed 1 for both input methods.
// Limit this override to the synchronous creation of one local player.
function fixture() {
  const pick = mock.method(crypto, 'randomInt', (min, max) => (max == null ? 0 : min))
  syncBuiltinESMExports()
  try {
    return store.login().result
  } finally {
    pick.mock.restore()
    syncBuiltinESMExports()
  }
}
const { id, token } = fixture()
const owner = () => store.me(id)
const act = (action) => store.act(id, action)
const pattern = { turns: 2, phase: 0, sag: 30, pins: [{ slot: 36, x: 50, y: 39 }] }

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  store.reward(id, 5000)
  for (let h = owner().height; h < 440; h += 10) {
    act({ type: 'buy', key: 'food' })
    act({ type: 'feed' })
  }
  act({ type: 'tinsel', ...pattern })
  const toy = owner().items.find((item) => item.key === emote.key)
  for (const mobile of [false, true]) {
    act({ type: 'place', id: toy.id, x: 0.5, y: 0.53, shape: 'round' })
    const before = owner()
    const item = () => owner().items.find((i) => i.id === toy.id)
    const layout = arrange(before.items, before.height, item(), growth(before, { lights: false }))

    const errors = []
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1152, height: 720 },
      hasTouch: mobile,
      isMobile: mobile,
      reducedMotion: mobile ? 'reduce' : 'no-preference',
    })
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(7500)
    await page.context().addCookies([{ name: 'wlgtree', value: token, url, httpOnly: true }])
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
    )
    await page.route(image, (r) =>
      r.fulfill({ path: 'dist/art/face.webp', headers: { 'Access-Control-Allow-Origin': '*' } }),
    )
    await page.addInitScript(() => {
      localStorage.setItem('giftSound', 'off')
      localStorage.setItem('paradeMode', 'off')
    })
    await page.goto(url)
    const plant = page.locator('.view .plant')
    const canvas = plant.locator('.winter-fir canvas')
    const ball = plant.locator('button.hanging[data-ornament="' + toy.id + '"]')
    const rest = async () => {
      await expect(plant).not.toHaveAttribute('data-holding')
      await expect(ball).toHaveAttribute('data-solid', 'round')
      await expect(ball).toHaveAttribute('data-projected')
      await expect(ball.locator('.bauble-face')).toHaveAttribute('src', image)
      await expect(canvas).toHaveAttribute('data-tinsel-fitted', String(before.height))
      await expect(canvas).not.toHaveAttribute('data-tinsel-physics')
      return canvas.evaluate((el) => el.tinselPath)
    }
    const baseline = await rest()
    const box = await plant.boundingBox()
    const rect = await ball.boundingBox()
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    const touch = mobile && (await page.context().newCDPSession(page))
    const send = (type, ...touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints })
    const down = async (x, y) => {
      if (touch) await send('touchStart', { x, y, id: 1 })
      else {
        await page.mouse.move(x, y)
        await page.mouse.down()
      }
      await expect(plant).toHaveAttribute('data-holding', '')
    }
    const move = (x, y) =>
      touch ? send('touchMove', { x, y, id: 1 }) : page.mouse.move(x, y, { steps: 10 })
    const up = () => (touch ? send('touchEnd') : page.mouse.up())

    // Capture on the plant before crossing the button so hover cannot fake a swing.
    const lower = strandAnchors(baseline, pattern.pins).filter((p) => p.y > 60 && !p.pinned)
    const grip = lower.sort((a, b) => Math.abs(a.x - 50) - Math.abs(b.x - 50))[0]
    await down(box.x + (box.width * grip.x) / 100, box.y + (box.height * grip.y) / 100)

    const swings = () => plant.evaluate((el) => el.swings)
    const ripple = () => canvas.evaluate((el) => el.ripple)
    await plant.evaluate((root) => {
      root.swings = []
      root.addEventListener('fir-swing', (event) => root.swings.push(event.detail.id))
      const el = root.querySelector('.winter-fir canvas')
      el.ripple = false
      new MutationObserver(() => (el.ripple = true)).observe(el, {
        attributeFilter: ['data-tinsel-physics'],
      })
    })
    await move(x, y)
    const gripY = () => canvas.evaluate((el, i) => el.tinselPath[i].y, grip.slot)
    await expect.poll(gripY).toBeCloseTo((1 - (y - box.y) / box.height) * 100, 0)
    if (!mobile)
      await expect.poll(swings, { message: 'Strand strikes the hanging glass' }).toContain(toy.id)
    // Release beyond the field. The spring must return to the same saved loop.
    await move(x, box.y - 28)
    await up()
    await expect.poll(gripY).toBeCloseTo(baseline[grip.slot].y, 1)
    const released = await rest()
    expect(released).toHaveLength(baseline.length)
    for (const [i, p] of released.entries()) {
      const q = baseline[i]
      expect(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)).toBeLessThan(0.1)
    }
    expect(owner().items).toEqual(before.items)

    // Seek a legal seat directly over a free sample on this seed's lower loop.
    const target = baseline
      .flatMap((p, slot) => {
        if (!p.front || p.y > 39 || Math.abs(p.x) > 12) return []
        const hook = layout.nearest({ x: 0.5 + p.x / 80, y: 1 - p.y / 100 })
        return [{ slot, hook, gap: Math.hypot((hook.x - 0.5) * 80 - p.x, (1 - hook.y) * 100 - p.y) }]
      })
      .filter((t) => t.gap < 2)
      .sort((a, b) => baseline[b.slot].z - baseline[a.slot].z)[0]
    expect(target, 'No available hook over the front loop').toBeDefined()
    const { hook, slot } = target
    if (!mobile) await canvas.evaluate((el) => (el.ripple = false))
    await down(x, y)
    await move(x + (hook.x - layout.start.x) * box.width, y + (hook.y - layout.start.y) * box.height)
    await expect(plant.locator('.hanging.preview[data-offered]')).toBeVisible()
    expect(owner().items).toEqual(before.items)
    if (!mobile) await expect.poll(ripple).toBe(true)
    await expect
      .poll(() => canvas.evaluate((el, i) => el.tinselPath[i].z, slot), {
        message: 'Glass presses the strand back before drop',
      })
      .toBeLessThan(baseline[slot].z - 0.1)
    await up()
    await expect.poll(() => Math.hypot(item().x - hook.x, item().y - hook.y)).toBeLessThan(0.02)
    const settled = await rest()
    expect(settled[slot].z, 'Resting loop stays recessed under the glass').toBeLessThan(
      baseline[slot].z - 0.1,
    )
    await expect(page.locator('.preview.hanging,.tinsel-editor,.modal-bag,.modal-ornament')).toHaveCount(
      0,
    )
    expect(owner().tinsel).toEqual(pattern)
    expect(item().shape).toBe('round')
    expect(errors).toEqual([])
    if (mobile) {
      expect(await swings()).toEqual([])
      expect(await ripple()).toBe(false)
    }
    // Check the production CSS after bundling. Both the blurred light and
    // its hit target must share the projected centre, also on touch.
    await page.locator('.growth').click()
    await page.locator('.modal-tree .tinsel-open').click()
    await plant.locator('.tinsel-anchor').first().press('Enter')
    await expect(plant.locator('.tinsel-hook').first()).toBeVisible()
    const marks = await plant.evaluate((root) => {
      const area = root.getBoundingClientRect()
      return Array.from(root.querySelectorAll('.tinsel-anchor,.tinsel-hook'), (el) => {
        const r = el.getBoundingClientRect()
        const x = area.x + (parseFloat(el.style.left) * area.width) / 100
        const y = area.y + (parseFloat(el.style.top) * area.height) / 100
        return {
          offset: Math.hypot(r.x + r.width / 2 - x, r.y + r.height / 2 - y),
          text: el.textContent.trim(),
          label: el.getAttribute('aria-label'),
          blur: getComputedStyle(el, '::before').filter,
        }
      })
    })
    expect(marks.length).toBeGreaterThan(1)
    for (const mark of marks) {
      expect(mark.offset).toBeLessThan(1)
      expect(mark.text).toBe('')
      expect(mark.label).toBeTruthy()
      expect(mark.blur).toContain('blur(')
    }
    await page.locator('.tinsel-cancel').click()
    await expect(plant.locator('.tinsel-anchor,.tinsel-hook')).toHaveCount(0)
    expect(owner().tinsel).toEqual(pattern)
    expect(errors).toEqual([])
    await page.close()
  }
  console.log('Tinsel and emote contact, release and rehang passed with mouse and reduced-motion touch')
} finally {
  await browser.close()
  await app.close()
}
