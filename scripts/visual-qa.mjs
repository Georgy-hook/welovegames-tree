// Run after npm run build. All traffic stays on a temporary local game server.
import { expect, webkit } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { once } from 'node:events'
import { createGameServer } from '../server/app.mjs'

const useWebkit = process.env.BROWSER === 'webkit'
const browser = await (useWebkit ? webkit.launch() : launchGraphics())
const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const origin = 'http://127.0.0.1:' + app.server.address().port
const page = await browser.newPage({ viewport: { width: 320, height: 480 }, reducedMotion: 'reduce' })
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
page.setDefaultTimeout(5000)
await page.route('**/*', (route) =>
  new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
)

const find = (selector) => page.locator(selector)
const button = (name) => page.getByRole('button', { name, exact: true })
const press = (key) => page.keyboard.press(key)
const settled = () =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )

// Hold a single Socket.IO action reply until the next screen is ready. Let all
// live notifications and game packets pass, including the first playable board.
let held
await page.routeWebSocket(/socket\.io/, (client) => {
  const server = client.connectToServer()
  client.onMessage((message) => {
    const packet = /^42(\d+)\["act",(.+)\]$/.exec(message)
    if (packet && JSON.parse(packet[2]).type === held?.type) held.id = packet[1]
    server.send(message)
  })
  server.onMessage((message) => {
    if (held?.id && message.startsWith('43' + held.id + '[')) {
      held.release = () => client.send(message)
    } else client.send(message)
  })
})
async function delayAction(type, action, navigate) {
  held = { type }
  await action()
  await expect.poll(() => !!held.release, { message: 'No acknowledgement for ' + type }).toBe(true)
  await navigate()
  held.release()
  held = null
  await settled()
}

async function checkMenu(width, height) {
  await page.setViewportSize({ width, height })
  const menu = find('.modal-menu [role=dialog]')
  const close = menu.locator('header .close')
  await find('.square').focus()
  await press('Enter')
  await expect(menu).toBeVisible()
  expect(await menu.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  // Measure before Tab or Playwright can scroll the footer into view.
  expect(await menu.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1)
  await expect(menu.getByRole('link', { name: /GitHub/ })).toBeInViewport({ ratio: 0.99 })
  await press('Tab')
  await expect(close).toBeFocused()
  await press('Shift+Tab')
  await expect(menu.locator('button, a[href]').last()).toBeFocused()
  await press('Tab')
  const controls = await menu.locator('button:enabled, a[href]').all()
  for (const control of controls) {
    await expect(control).toBeFocused()
    await expect(control).toHaveAccessibleName(/\S/)
    await settled()
    const hit = await control.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const center = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return r.left >= 0 && r.right <= innerWidth && el.contains(center)
    })
    expect(hit, width + '×' + height + ' blocked focus on ' + (await control.innerText())).toBe(true)
    await press('Tab')
  }
  await expect(close).toBeFocused()
  await press('Escape')
  await expect(find('.square')).toBeFocused()
}

try {
  const { id } = app.store.login().result
  app.store.act(id, { type: 'profile', name: 'Метель' })
  await page.goto(origin)
  await expect(find('.avatar')).toBeVisible()
  await expect(find('.offline')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  await expect(find('.chat-button')).toHaveAccessibleName(/Чат \d+/)
  await expect(find('.hourly')).toHaveAccessibleName(/Забрать/)
  await checkMenu(320, 568)
  await checkMenu(320, 480)
  await find('.square').click()
  await button('День').click()
  await button('English').click()
  await expect(find('html')).toHaveAttribute('lang', 'en')
  await expect(button('Day')).toHaveAttribute('aria-pressed', 'true')
  const pad = button('On-screen controls')
  if (!useWebkit) {
    await page.emulateMedia({ forcedColors: 'active' })
    await expect(button('Day')).toHaveCSS('outline-style', 'solid')
    const visibleThumb = await pad
      .locator('i')
      .evaluate(
        (el) => getComputedStyle(el, '::after').backgroundColor !== getComputedStyle(el).backgroundColor,
      )
    expect(visibleThumb).toBe(true)
    await page.emulateMedia({ forcedColors: 'none' })
  }
  const wasEnabled = await pad.getAttribute('aria-pressed')
  await pad.focus()
  await press('Space')
  await expect(pad).toHaveAttribute('aria-pressed', String(wasEnabled !== 'true'))
  await press('Escape')
  await checkMenu(568, 320)
  await checkMenu(1366, 768)

  // A modal remains modal even if a responsive breakpoint mounts new controls.
  await find('.chat-button').click()
  await expect(find('.chat-dock')).toBeVisible()
  await expect(find('.chat-dock .close img')).toHaveAttribute('src', '/hud/close.webp')
  await find('.market').click()
  await page.setViewportSize({ width: 375, height: 667 })
  await expect(find('.chat-button')).toHaveJSProperty('inert', true)
  await expect(find('.modal-shop')).toBeVisible()
  await find('.shelves button').nth(1).click()
  const card = find('.product-card[data-buy]').first()
  await expect(card).toBeVisible()
  const parts = await card.locator('b, .rarity, .coins').allInnerTexts()
  await expect(card).toHaveAccessibleName('Buy ' + parts.join(' '))
  await press('Escape')
  await expect(find('.chat-button')).toHaveJSProperty('inert', false)
  await find('.square').focus()
  await press('Enter')
  await button('Русский').click()
  await button('Ночь').click()
  await button('Правила и приватность').click()
  await press('Shift+Tab')
  await expect(find('.modal-about a[href]').last()).toBeFocused()
  await press('Tab')
  await expect(find('.modal-about .close')).toBeFocused()
  await press('Escape')
  await expect(find('.square')).toBeFocused()

  await find('.avatar').click()
  await find('.account-form .field').fill('Лис')
  await delayAction(
    'profile',
    () => button('Войти по нику').click(),
    async () => {
      await press('Escape')
      await expect(find('.account-form')).toHaveAttribute('aria-busy', 'true')
    },
  )
  await expect(find('[data-duck-tip=feed]')).toBeVisible()
  await press('Escape')
  await expect(find('.avatar')).toHaveAccessibleName('Профиль')
  await delayAction(
    'hourly',
    () => find('.hourly').click(),
    async () => {
      await find('.shortcut.games').click()
      await find('[data-kind=memory]').click()
      await expect(find('.wg-memory')).toBeVisible()
    },
  )
  await expect(find('.toast')).toContainText('рюкзак')
  await expect(find('.wg-memory')).toBeVisible()
  await press('Escape')
  await expect(find('.wg-lobby')).toBeVisible()
  await press('Escape')
  await find('.market').click()
  const balance = await find('.purse').innerText()
  await delayAction(
    'buy',
    () => find('[data-buy=box]').click(),
    async () => {
      await press('Escape')
      await find('.square').click()
    },
  )
  await expect(find('.purse')).not.toHaveText(balance)
  await expect(find('.modal-menu')).toBeVisible()
  await press('Escape')

  const visit = '**/api/tree/' + id
  const pause = Promise.withResolvers()
  await page.route(
    visit,
    async (route) => {
      const response = await route.fetch()
      await pause.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  const openNeighbor = async () => {
    await find('.shortcut.social').click()
    await find('.soc-row').filter({ hasText: 'Метель' }).click()
    await button('Посмотреть ёлку').click()
  }
  const visiting = page.waitForRequest(visit)
  await openNeighbor()
  const request = await visiting
  await press('Escape')
  await find('.market').click()
  pause.resolve()
  await request.response()
  await settled()
  await expect(find('.modal-shop')).toBeVisible()
  await expect(find('.growth')).not.toContainText('Метель')
  await press('Escape')
  await openNeighbor()
  await expect(find('.growth')).toContainText('Метель')
  expect(errors).toEqual([])
  console.log('Menu, focus, responsive buttons and delayed profile, gift, shop and tree replies passed')
} finally {
  await browser.close()
  await app.close()
}
