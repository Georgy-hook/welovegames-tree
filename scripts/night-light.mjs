// Run after npm run build. A fresh in-memory guest for each viewport.
// The only images sampled are thin strips of the rendered snow inside the browser.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import sharp from 'sharp'
import { createGameServer } from '../server/app.mjs'
import { pinchTree } from './camera-gestures.mjs'
import { launchGraphics } from './graphics-browser.mjs'

function guest(store) {
  const { id, token } = store.login().result
  const act = (type, key, before) => store.act(id, { type, key, before })
  store.reward(id, 5000)
  for (let i = 0; i < 34; i++) {
    if (i >= 3) act('buy', 'food')
    act('feed')
  }
  act('hourly')
  act('kindle', 'ice', 0)
  act('kindle', 'ice', 1)
  act('lights', 'honey')
  act('buyTopper', 'ice')
  act('equipTopper', 'gold')
  store.act(id, { type: 'figurine', id: 'lamb', visible: true })
  return { id, token }
}

// The reflected light and the source have different brightness ranges.
// Compare the phase of each pair on the same document timeline.
function inspect() {
  const channels = new Map()
  const areas = new Set()
  for (const pulse of document.getAnimations()) {
    if (!pulse.id.startsWith('night-light-')) continue
    const node = pulse.effect.target
    const channel = Number(pulse.id.slice(-1))
    const { progress, duration } = pulse.effect.getComputedTiming()
    const first = channels.get(channel)
    const [min, max] = pulse.effect.getKeyframes()
    if (!(Number(max.opacity) > Number(min.opacity))) throw Error('Static light on ' + node.className)
    if (
      pulse.playState !== 'running' ||
      progress == null ||
      (first && (Math.abs(first.progress - progress) > 0.001 || first.duration !== duration))
    )
      throw Error('Lighting phase mismatch on ' + node.className)
    channels.set(channel, { duration, progress })
    if (node.matches('.lamp-lens, .lamp-spill')) {
      if (!node.closest('[data-lit]')) throw Error('Unlit lamp is glowing')
      areas.add(node.className)
    }
    if (node.closest('.fir-pool')) areas.add('snow' + channel)
    if (node.matches('.winter-bulb')) areas.add('bulb' + channel)
    if (node.matches('.star-spill')) areas.add('star')
    if (node.closest('.figure-lustre')) areas.add('figure')
    if (node.closest('.present-glint')) areas.add('parcel')
  }
  return [...areas].sort()
}

async function exercise(page, url, account, touch) {
  const q = (s) => page.locator(s)
  const press = (control) => (touch ? control.tap() : control.click())
  const pool = q('.village .fir-pool')
  const fir = q('.view .winter-fir')
  const star = q('.view .winter-star')
  const view = q('.view')
  await page.context().addCookies([{ name: 'wlgtree', value: account.token, url }])
  await page.addInitScript((id) => {
    localStorage.setItem('lang', 'ru')
    localStorage.setItem('guide-' + id, '1')
    localStorage.setItem('valley-time', 'manual:0')
    localStorage.setItem('paradeMode', 'off')
  }, account.id)
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  // Count actual submissions on the personal tree (local WebGL on both
  // viewports). Watching the compositor alone would miss a busy render loop.
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    const draw = gl.drawElementsInstanced
    window.needleDraws = 0
    gl.drawElementsInstanced = function (...args) {
      if (this.canvas.closest?.('.view .winter-fir') && args[1] && args[4]) window.needleDraws++
      return draw.apply(this, args)
    }
  })
  await page.goto(url)

  // Keep the entire scene still for the colour comparison. Sample below
  // the trunk, outside the WebGL crop and above the growth label.
  async function snow(top, palette) {
    await expect(star).toHaveAttribute('data-solid', top)
    await expect(fir).toHaveAttribute('data-lights', palette)
    await expect(pool).toHaveAttribute('data-top', top)
    await expect(pool).toHaveAttribute('data-palette', palette)
    await expect(pool).toHaveCSS('pointer-events', 'none')
    const box = await q('.plant').boundingBox()
    const clip = {
      x: Math.round(box.x + box.width * 0.3),
      y: Math.ceil(box.y + box.height) + 2,
      width: Math.floor(box.width * 0.4),
      height: 8,
    }
    const {
      channels: [r, , b],
    } = await sharp(await page.screenshot({ clip })).stats()
    return b.mean - r.mean
  }
  await expect(fir).toHaveAttribute('data-presents', 'solid')
  await expect(q('.fir-shadow')).toHaveAttribute('data-owner', 'my')
  await expect(q('.village .clearing-reflections [data-lit]')).toHaveCount(1)
  const light = () =>
    q('.game').evaluate((el) => {
      const { treeLeft: x, treeTop: y, treeWidth: w } = el.fieldCamera
      const lamp = el.nightLight?.(x + w * 0.27, y + w * 1.21, w * 0.11, 0)
      return lamp && lamp.b - lamp.r
    })
  const gold = await snow('gold', 'honey')
  const warm = await light()
  await press(star)
  await press(q('[data-topper-step=next]'))
  await press(q('[data-topper-action=equip]'))
  await expect(q('#topper-picker')).toHaveCount(0)
  const ice = await snow('ice', 'honey')
  await press(q('[data-clearing-open]'))
  await press(q('[data-lantern-choice=ice]'))
  await press(q('[data-lantern-try]'))
  await press(q('[data-light-apply=ice]'))
  await expect(fir).toHaveAttribute('data-lights', 'ice')
  await press(q('.modal-tree .close'))
  const blue = await snow('ice', 'ice')
  const cool = await light()
  console.log(touch ? 'Phone' : 'Desktop', { gold, ice, blue, warm, cool })
  expect(cool, 'moving actors should catch the current light').toBeGreaterThan(warm)
  expect(ice, 'ice star should cool the snow').toBeGreaterThan(gold + 0.2)
  expect(blue, 'ice garland should cool the snow').toBeGreaterThan(ice + 0.2)

  const moving = ['bulb0', 'bulb1', 'figure', 'parcel', 'snow0', 'snow1', 'snow2', 'star']
  const phases = (expected) => expect.poll(() => page.evaluate(inspect)).toEqual(expected)
  const home = [...moving, 'lamp-lens', 'lamp-spill'].sort()
  await phases([])
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await phases(home)
  // Let the last topper insertion and async assets settle. Check that the
  // meter has seen real draws before requiring a quiet interval.
  const draws = () => page.evaluate(() => window.needleDraws)
  expect(await draws()).toBeGreaterThan(0)
  await expect
    .poll(
      async () => {
        const start = await draws()
        await page.waitForTimeout(1400)
        return (await draws()) - start
      },
      { timeout: 8500, message: 'Bulbs should pulse without redrawing the idle canopy' },
    )
    .toBe(0)
  await phases(home)
  const start = await pool.boundingBox()
  if (touch) await pinchTree(page)
  else await view.press('+')
  await expect(view).toHaveAttribute('data-detail')
  await expect(view).not.toHaveAttribute('data-camera')
  const { x, y, scale } = await q('.game').evaluate((el) => el.fieldCamera)
  const zoom = await pool.boundingBox()
  expect(scale).toBeGreaterThan(1.05)
  for (const key of ['x', 'y', 'width', 'height']) {
    const expected = start[key] * scale + (key === 'x' ? x : key === 'y' ? y : 0)
    expect(Math.abs(zoom[key] - expected), 'light slipped on ' + key).toBeLessThan(1)
  }
  await phases(home)
  await view.press('0')
  await press(q('.tree-tabs button').last())
  await expect(pool).toHaveAttribute('data-top', 'community')
  await expect(pool).toHaveAttribute('data-palette', 'honey')
  await phases(moving)
  await press(q('.tree-tabs button').first())
  await expect(pool).toHaveAttribute('data-top', 'ice')
  await expect(pool).toHaveAttribute('data-palette', 'ice')
  await phases(home)
  await press(q('.shortcut.games'))
  await expect(q('.modal-games')).toBeVisible()
  expect(
    await page.evaluate(() =>
      document.getAnimations().some((a) => a.id.startsWith('night-light-') && a.playState === 'running'),
    ),
  ).toBe(false)
  await page.keyboard.press('Escape')
  await expect(q('.modal-games')).toHaveCount(0)
  await phases(home)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await phases([])
  await press(q('.identity .square'))
  await press(page.getByRole('button', { name: 'День', exact: true }))
  await press(q('.modal-menu .close'))
  await expect(q('.game.day')).toBeVisible()
  await expect(pool).toHaveCount(0)
  expect(await light()).toBeUndefined()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(q('html')).toHaveAttribute('data-motion', 'on')
  await phases([])
}

const browser = await launchGraphics({
  args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
const app = createGameServer({
  dbPath: ':memory:',
  extras: [],
  twitch: () => false,
  percent: () => 99,
  mutagenRoll: () => 99,
})
const errors = []
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  for (const touch of [false, true]) {
    const page = await browser.newPage({
      viewport: touch ? { width: 390, height: 844 } : { width: 1366, height: 768 },
      hasTouch: touch,
      isMobile: touch,
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    })
    page.setDefaultTimeout(7500)
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('console', (msg) => {
      if (/WebGL: INVALID|Shader Error/.test(msg.text())) errors.push(msg.text())
    })
    await exercise(page, url, guest(app.store), touch)
    await page.close()
  }
  expect(errors).toEqual([])
} finally {
  await browser.close()
  await app.close()
}
