// Photograph the real shared tree, its hooks and village from one fixed camera.
// Local, in-memory session. The only external requests are eight channel emotes.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import sharp from 'sharp'
import { createGameServer } from '../server/app.mjs'
import { twitchCatalog } from '../server/twitch.mjs'
import { launchGraphics } from './graphics-browser.mjs'

const toys = [
  1,
  'duck',
  2,
  3,
  'deer',
  1,
  'gift',
  7,
  2,
  'ball',
  6,
  1,
  'cup',
  2,
  5,
  'love',
  1,
  3,
  'cap',
  4,
  2,
  1,
  'donut',
]
const shapes = ['classic', 'round', 'classic', 'round', 'facet', 'drop', 'classic']
const glass = ['round', 'facet', 'round', 'classic']
const extras = (await twitchCatalog({ offline: true })).filter((item) => item.name.startsWith('wlgNy'))
const allowed = new Set()

function decorate(store) {
  const people = Array.from({ length: 55 }, () => store.login().result)
  for (const { id } of people) {
    for (let turn = 0; turn < 3; turn++) store.act(id, { type: 'feed' })
  }
  for (const [i, toy] of toys.entries()) {
    const { id } = people[i]
    let key = 'toy' + toy
    let shape = toy === 1 || toy === 2 ? 'classic' : shapes[i % shapes.length]
    if (typeof toy === 'string') {
      const emote = extras.find((item) => item.name === 'wlgNy' + toy)
      assert(emote, 'Missing channel emote wlgNy' + toy)
      allowed.add(emote.image)
      if (emote.price > 150) store.reward(id, 80)
      key = emote.key
      shape = glass[i % glass.length]
    }
    const item = store.act(id, { type: 'buy', key }).result.id
    store.act(id, { type: 'place', id: item, x: 0.5, y: 0.55, shape })
    // The game selects a free branch. Do not assign coordinates in the picture.
    store.act(id, { type: 'share', id: item })
  }
  assert.equal(allowed.size, 8)
  assert.equal(store.world().height, 1760)
  assert.equal(store.world().items.length, toys.length)
}

const app = createGameServer({ dbPath: ':memory:', extras, twitch: () => false })
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
let browser
try {
  decorate(app.store)
  browser = await launchGraphics({ args: ['--mute-audio'], software: false })
  const url = 'http://127.0.0.1:' + app.server.address().port
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 2,
    locale: 'ru-RU',
    reducedMotion: 'reduce',
  })
  const { id, token } = app.store.login().result
  await page.context().addCookies([{ url, name: 'wlgtree', value: token, httpOnly: true }])
  const loaded = new Set()
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.route('**/*', (route) => {
    const src = route.request().url()
    return new URL(src).origin === url || allowed.has(src) ? route.continue() : route.abort()
  })
  page.on('response', (res) => {
    if (allowed.has(res.url()) && res.ok()) loaded.add(res.url())
  })
  await page.addInitScript((player) => {
    if (window !== window.top) return
    localStorage.setItem('guide-' + player, '1')
    localStorage.setItem('paradeMode', 'off')
    localStorage.setItem('motion', 'off')
    localStorage.setItem('valley-time', 'manual:0')
    localStorage.setItem('snow-cover', '18')
  }, id)
  await page.goto(url + '/?stream=1')
  const view = page.locator('.view[data-view=world]')
  const wait = { timeout: 15000 }
  await expect(view).toBeVisible(wait)
  await page.addStyleTag({
    content: `
    .game > :not(.view,.village) { display:none !important }
    .game > .view[data-view="world"] { inset:2% 0 4% 36% !important; margin:0 !important; mask:none !important }
    .view .plant { transition:none !important }
  `,
  })
  await page.mouse.move(0, 0)
  const visible = await page.evaluate(async () => {
    const village = await window.wlgVillage(false)
    await document.fonts.ready
    return village
  })
  assert(visible, 'The night village did not decode')
  await expect(view.locator('.winter-star')).toHaveAttribute('data-solid', 'community', wait)
  await expect(view.locator('.winter-fir')).toHaveAttribute('data-presents', 'solid', wait)
  await expect(view.locator('.hanging[data-solid][data-projected]')).toHaveCount(toys.length, wait)
  await expect(view.locator('.winter-shoot')).toHaveCount(0, wait)
  await expect
    .poll(() => loaded.size, { ...wait, message: 'Load all eight emotes from the Twitch CDN' })
    .toBe(allowed.size)
  // Let the landing and branch response finish before separating the planes.
  await page.waitForTimeout(2200)
  const hide = await page.addStyleTag({
    content:
      'html,body,#root,.game,.game>.village{background:transparent!important}.valley{visibility:hidden!important}',
  })
  const photo = () => page.screenshot({ scale: 'device', omitBackground: true })
  const fir = await photo()
  await hide.evaluate((style) => (style.textContent = '.view{visibility:hidden!important}'))
  await expect(page.locator('.village > .valley[data-ready]')).toHaveCSS('opacity', '1')
  const village = await photo()
  for (const layer of [fir, village]) {
    const info = await sharp(layer).metadata()
    assert.deepEqual([info.width, info.height], [2400, 1260])
  }
  assert.equal((await sharp(fir).metadata()).hasAlpha, true)
  assert.deepEqual(errors, [])
  console.log('Shared tree at 17.6 m, 23 ornaments, 8 channel emotes, 2400 × 1260')
  if (process.argv.includes('--capture')) {
    await mkdir('work', { recursive: true })
    const dir = await mkdtemp(join('work', 'banner-'))
    await writeFile(join(dir, 'fir.png'), fir)
    await writeFile(join(dir, 'village.png'), village)
    console.log('Scene layers saved in', dir)
  }
} finally {
  await browser?.close()
  await app.close()
}
