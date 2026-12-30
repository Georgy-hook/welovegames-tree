// Run after npm run build. Standalone, disposable game and guest, no Twitch login.
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { twitchCatalog } from '../server/twitch.mjs'
import { defaultLook, finishes, shapes } from '../shared/baubles.mjs'
import { launchGraphics } from './graphics-browser.mjs'

const duck = (await twitchCatalog({ offline: true })).find((entry) => entry.name === 'wlgNyduck')
const game = createGameServer({ dbPath: ':memory:', extras: [duck], twitch: () => false })
const browser = await launchGraphics({ args: ['--mute-audio'] })
const { store } = game
const capture = process.argv.includes('--capture')
const errors = []
const offline = await readFile('public/arcade/present-duck.webp')
const real = process.argv.includes('--live')
  ? Buffer.from(await (await fetch(duck.image)).arrayBuffer())
  : null
game.server.listen(0, '127.0.0.1')
await once(game.server, 'listening')
const url = 'http://127.0.0.1:' + game.server.address().port

async function run(width, height, lang, target) {
  const { id, token } = store.login().result
  store.act(id, { type: 'profile', name: 'Owner' + width })
  store.reward(id, 5000)
  const key = target === 'duck' ? duck.key : 'toy1'
  const owned = () => store.me(id).items
  const toy = owned().find((i) => i.key === key) || store.act(id, { type: 'buy', key }).result
  const item = () => owned().find((i) => i.id === toy.id)
  const original = defaultLook(toy)
  const coins = store.me(id).coins
  const mobile = width < 1000
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    serviceWorkers: 'block',
  })
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (m) => {
    if (/GL_INVALID|WebGL: INVALID|Shader Error/.test(m.text())) errors.push(m.text())
  })
  page.setDefaultTimeout(7500)
  let guest
  const q = (selector) => page.locator(selector)
  const tap = (selector) => (mobile ? q(selector).tap() : q(selector).click())
  const shoot = async (label, selector = '.modal-bag .dialog') => {
    if (!capture) return
    await page.waitForTimeout(300)
    await q(selector).screenshot({ path: 'work/finishes/' + width + '-' + label + '.png' })
  }
  const checkFit = async (selector) => {
    const bad = await q(selector).evaluateAll((buttons) =>
      buttons
        .filter((b) => {
          const rect = b.getBoundingClientRect()
          return (
            rect.left < -1 ||
            rect.top < -1 ||
            rect.right > innerWidth + 1 ||
            rect.bottom > innerHeight + 1 ||
            b.scrollWidth > b.clientWidth + 2
          )
        })
        .map((b) => b.title || b.innerText || b.className),
    )
    expect(bad, width + 'px overflow in ' + selector).toEqual([])
  }
  const bag = '.item-detail'
  const editor = '.ornament-editor'
  const edit = '.shape-hint'
  const orb = '.view [data-ornament="' + toy.id + '"]'
  const preview = '.hanging.preview'
  const finish = (value) => tap('.style-colors [data-finish="' + value + '"]')
  const shape = (value) => tap('.style-forms [data-shape="' + value + '"]')
  const save = async () => {
    await tap('.style-actions button:last-child')
    await expect(q(editor)).toHaveCount(0)
    await expect(q(edit)).toBeFocused()
  }
  const checkLook = async (selector, shape, finish, client = page) => {
    const node = client.locator(selector)
    await expect(node).toHaveAttribute('data-shape', shape)
    await expect(node).toHaveAttribute('data-finish', finish)
    await expect(node).toHaveAttribute('data-solid', shape)
  }
  async function visit() {
    // Independent mobile viewer. Keep the same tab, socket and open 3D card
    // through both edits. A reload or a fresh visit would mask stale states.
    guest = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    })
    const visitor = store.login().result
    await guest.context().addCookies([{ name: 'wlgtree', value: visitor.token, url }])
    await guest.addInitScript((id) => {
      localStorage.setItem('guide-' + id, '1')
      localStorage.setItem('lang', 'ru')
      localStorage.setItem('paradeMode', 'off')
      localStorage.setItem('valley-time', 'manual:0')
    }, visitor.id)
    guest.on('pageerror', (err) => errors.push(err.message))
    await guest.route('**/*', routeAsset)
    await guest.goto(url)
    await guest.locator('.shortcut.social').tap()
    await guest.locator('.soc-row[data-player="' + id + '"]').tap()
    await guest.getByRole('button', { name: 'Посмотреть ёлку', exact: true }).tap()
    await expect(guest.locator('.view')).toHaveAttribute('data-view', id)
    await checkLook(orb, 'drop', 'sapphire', guest)
    await guest.locator(orb).tap()
    await expect(guest.locator('.ornament-story h3')).toContainText('Капля · Сапфир')
    await expect(guest.locator('.ornament-story [data-paint-preview]')).toHaveAttribute(
      'data-render',
      '3d',
    )
    await expect(guest.locator('.shape-hint, .ornament-editor')).toHaveCount(0)
  }
  function routeAsset(route) {
    const resource = new URL(route.request().url())
    if (resource.origin === url) return route.continue()
    if (resource.hostname !== 'static-cdn.jtvnw.net') return route.abort()
    return route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: real || offline,
      contentType: real ? 'image/png' : 'image/webp',
    })
  }
  try {
    await page.context().addCookies([{ name: 'wlgtree', value: token, url }])
    await page.addInitScript(
      ({ id, lang }) => {
        localStorage.setItem('guide-' + id, '1')
        localStorage.setItem('lang', lang)
        localStorage.setItem('valley-time', 'manual:0')
        localStorage.setItem('paradeMode', 'off')
      },
      { id, lang },
    )
    await page.route('**/*', routeAsset)
    await page.goto(url)
    await tap('.shortcut.bag')
    await tap('[data-item="' + toy.id + '"]')
    await expect(q('.paint-room [data-paint-preview]')).toHaveAttribute('data-render', '3d')
    await shoot('inspect')
    await tap(edit)
    await expect(q('.style-forms button')).toHaveCount(shapes.length)
    await expect(q('.style-colors button')).toHaveCount(finishes.length)
    await expect(q('.style-actions button:last-child')).toBeDisabled()
    await tap('.mix-glass')
    await expect(q('.style-actions button:last-child')).toBeEnabled()
    if (mobile) await tap('.style-actions button:first-child')
    else await page.keyboard.press('Escape')
    await expect(q(edit)).toBeFocused()
    expect(defaultLook(item())).toEqual(original)
    await tap(edit)
    await shape('heart')
    await finish('emerald')
    await expect(q('.paint-room .bauble-heart')).toHaveAttribute('data-finish', 'emerald')
    await shoot('edit')
    await checkFit('.ornament-editor button')
    await save()
    expect(item()).toMatchObject({ shape: 'heart', finish: 'emerald', x: null })
    await tap(bag + ' .tree-action:not(:has(.soft)) button')
    await checkLook(preview, 'heart', 'emerald')
    await shoot('tools', '.place-help')
    await checkFit('.place-help > button')
    await tap('.finish-toggle')
    await expect(q('.shape-picker button')).toHaveCount(finishes.length)
    await checkFit('.shape-picker button')
    await shoot('colors', '.place-help')
    await page.keyboard.press('Escape')
    await expect(q('.finish-toggle')).toBeFocused()
    await tap('.finish-toggle')
    await tap('.shape-picker button[data-finish="sapphire"]')
    await checkLook(preview, 'heart', 'sapphire')
    await tap('.shape-toggle')
    await tap('.shape-picker button[data-shape="drop"]')
    await checkLook(preview, 'drop', 'sapphire')
    await tap('.hang-yes')
    await checkLook(orb, 'drop', 'sapphire')
    const { x, y } = item()
    expect(x).not.toBeNull()
    if (!mobile) await visit()
    await tap(orb)
    await tap(edit)
    await finish('ruby')
    await shoot('drop')
    if (guest) await checkLook(orb, 'drop', 'sapphire', guest)
    await save()
    if (guest) {
      await checkLook(orb, 'drop', 'ruby', guest)
      await expect(guest.locator('.ornament-story h3')).toContainText('Капля · Рубин')
      const glass = guest.locator('.ornament-story [data-paint-preview] .bauble')
      await expect(glass).toHaveAttribute('data-finish', 'ruby')
      if (capture) {
        await guest.waitForTimeout(300)
        await guest
          .locator('.modal-ornament .dialog')
          .screenshot({ path: 'work/finishes/guest-ruby.png' })
      }
      await tap(edit)
      await shape('heart')
      await save()
      await checkLook(orb, 'heart', 'ruby', guest)
      await expect(guest.locator('.ornament-story h3')).toContainText('Сердце · Рубин')
      await expect(glass).toHaveClass(/bauble-heart/)
      if (capture) {
        await guest.waitForTimeout(300)
        await guest
          .locator('.modal-ornament .dialog')
          .screenshot({ path: 'work/finishes/guest-heart.png' })
      }
      await guest.locator('.modal-ornament .close').tap()
      await tap(edit)
      await shape('drop')
      await save()
      await checkLook(orb, 'drop', 'ruby', guest)
      await guest.locator('.actions .emerald').tap()
      await guest.locator('.tree-tabs button').nth(1).tap()
      await expect(guest.locator('.view')).toHaveAttribute('data-view', 'world')
    }
    expect(item()).toMatchObject({ shape: 'drop', finish: 'ruby', x, y })
    await tap('.modal-bag .close')
    await checkLook(orb, 'drop', 'ruby')
    await page.reload()
    await checkLook(orb, 'drop', 'ruby')
    await tap(orb)
    await tap(bag + ' .tree-action .soft')
    await expect(q(bag)).toHaveCount(0)
    const copy = store.world().items.find((i) => i.authorId === id)
    expect(copy).toMatchObject({ shape: 'drop', finish: 'ruby' })
    const shared = '.view [data-ornament="' + copy.id + '"]'
    if (guest) await checkLook(shared, 'drop', 'ruby', guest)
    await tap('.modal-bag .close')
    await tap(orb)
    await tap(edit)
    await shape('star')
    await finish('ice')
    await shoot('shared')
    await save()
    await tap('.modal-bag .close')
    await checkLook(orb, 'star', 'ice')
    expect(item()).toMatchObject({ shape: 'star', finish: 'ice', x, y })
    expect(store.me(id).coins).toBe(coins)
    await page.locator('.tree-tabs button').nth(1).click()
    await checkLook(shared, 'drop', 'ruby')
    if (guest) {
      await checkLook(shared, 'drop', 'ruby', guest)
      await guest.locator(shared).tap()
      await expect(guest.locator('.ornament-story h3')).toContainText('Капля · Рубин')
      await guest.locator('.ornament-author .btn').tap()
      await checkLook(orb, 'star', 'ice', guest)
      console.log('Live guest, open card, shared copy and return visit OK')
    }
    console.log(width, height, lang, 'OK')
  } catch (error) {
    if (capture && guest) await guest.screenshot({ path: 'work/finishes/guest-error.png' })
    if (capture) await page.screenshot({ path: 'work/finishes/' + width + '-error.png' })
    throw error
  } finally {
    await guest?.context().close()
    await page.context().close()
  }
}
try {
  await run(1366, 850, 'ru', 'duck')
  await run(390, 844, 'ru', 'snow')
  await run(812, 375, 'ru', 'duck')
  await run(320, 568, 'en', 'snow')
  expect(errors).toEqual([])
} finally {
  await browser.close()
  await game.close()
}
