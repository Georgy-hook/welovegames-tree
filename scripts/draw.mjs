// Two views of one in-memory player. Both go through the real Socket.IO action path.
import { once } from 'node:events'
import { chromium, expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { DRAW, HOURLY_COINS } from '../shared/draw.mjs'

const browser = await chromium.launch({ args: ['--disable-webgl', '--mute-audio'] })
const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
const errors = []
const { id, token } = app.store.login().result
const player = () => app.store.me(id)
const before = player()
const requests = []
const { act } = app.store
app.store.act = (id, action, ...args) => {
  requests.push(action.type)
  return act(id, action, ...args)
}

app.server.listen(0, '127.0.0.1')
await once(app.server, 'listening')
const url = 'http://127.0.0.1:' + app.server.address().port

async function tab(mobile) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 320, height: 480 } : { width: 1366, height: 768 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: mobile ? 'reduce' : 'no-preference',
  })
  page.setDefaultTimeout(7500)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.context().addCookies([{ name: 'wlgtree', value: token, url, httpOnly: true }])
  if (mobile)
    await page.addInitScript(() => {
      localStorage.setItem('lang', 'en')
      localStorage.setItem('theme', 'day')
    })
  await page.goto(url)
  return page
}

async function open(page) {
  await expect(page.locator('.avatar')).toBeVisible()
  await expect(page.locator('.offline')).toHaveCount(0)
  const market = page.locator('.market')
  if (page.viewportSize().width < 700) await market.tap()
  else await market.press('Enter')
  const shop = page.locator('.modal-shop .dialog')
  await expect(shop).toBeVisible()
  return {
    shop,
    claim: shop.locator('[data-hourly-coins]'),
    draw: shop.locator('[data-open-draw]'),
    ticket: shop.locator('[data-draw-ticket]'),
    back: shop.locator('[data-draw-back]'),
    result: shop.locator('[data-draw-result]'),
  }
}

async function countdown(button) {
  await expect(button).toBeDisabled()
  await expect(button).toContainText(/(?:59|60):[0-5]\d/)
}
async function fits(shop) {
  await expect.poll(() => shop.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
}

try {
  const [desktop, phone] = await Promise.all([tab(false), tab(true)])
  const [a, b] = await Promise.all([open(desktop), open(phone)])
  await expect(a.claim).toHaveAccessibleName(/50 монет/)
  await expect(b.claim).toHaveAccessibleName(/50 coins/)
  await expect(b.claim).toBeInViewport({ ratio: 0.95 })
  await expect(b.draw).toBeInViewport({ ratio: 0.95 })
  await fits(b.shop)

  await a.claim.dblclick()
  await countdown(a.claim)
  await countdown(b.claim)
  const claimed = player()
  expect(claimed.coins).toBe(before.coins + HOURLY_COINS)
  expect(claimed.lotteryAt).toBe(before.lotteryAt)
  expect(requests).toEqual(['hourlyCoins'])
  await expect(phone.locator('.purse .coins')).toHaveText(String(claimed.coins))

  await a.draw.press('Space')
  await b.draw.tap()
  await expect(a.shop).toContainText('Шанс выиграть ' + (100 - DRAW.miss.chance) + '%')
  await expect(b.shop).toContainText('Chance to win ' + (100 - DRAW.miss.chance) + '%')
  await expect(a.ticket).toBeEnabled()
  await expect(b.ticket).toBeEnabled()
  await fits(b.shop)
  await phone.setViewportSize({ width: 568, height: 320 })
  await b.ticket.tap()
  await expect(a.result).toBeVisible()
  const after = player()
  const { kind, coins, item } = after.lastDraw
  expect(Object.keys(DRAW)).toContain(kind)
  expect(coins).toBe(item ? 0 : DRAW[kind].coins)
  expect(after.coins).toBe(claimed.coins + coins)
  expect(after.coinsAt).toBe(claimed.coinsAt)
  expect(after.giftAt).toBe(before.giftAt)
  expect(after.items.length).toBe(before.items.length + Number(kind === 'gift'))
  if (kind === 'gift') expect(after.items.at(-1)).toMatchObject(item)
  for (const view of [a, b]) {
    await expect(view.result).toHaveAttribute('data-kind', kind)
    if (coins) await expect(view.result).toContainText('+' + coins)
    await countdown(view.ticket)
  }
  // The ticket can require scrolling on short screens. A visible result below
  // the sticky shop header still needs to be readable without scrolling back.
  await expect(b.result).toBeInViewport({ ratio: 0.6 })
  await expect
    .poll(() =>
      b.result.locator('h3').evaluate((text) => {
        const { x, y, width, height } = text.getBoundingClientRect()
        return text.contains(document.elementFromPoint(x + width / 2, y + height / 2))
      }),
    )
    .toBe(true)
  await b.back.tap()
  await countdown(b.claim)
  await phone.setViewportSize({ width: 320, height: 480 })
  await phone.reload()
  const replay = await open(phone)
  await countdown(replay.claim)
  await replay.draw.tap()
  await expect(replay.result).toHaveAttribute('data-kind', kind)
  await countdown(replay.ticket)
  await fits(replay.shop)
  await replay.back.tap()
  await countdown(replay.claim)
  await desktop.keyboard.press('Escape')
  await expect(a.draw).toBeFocused()
  await desktop.keyboard.press('Escape')
  await expect(desktop.locator('.market')).toBeFocused()
  expect(requests).toEqual(['hourlyCoins', 'lottery'])
  expect(player().lastDraw).toEqual(after.lastDraw)
  expect(errors).toEqual([])
  console.log('Shop rewards passed: two views, double click, keyboard, touch, reload and rotation')
} finally {
  await browser.close()
  await app.close()
}
