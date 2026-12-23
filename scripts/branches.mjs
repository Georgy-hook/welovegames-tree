// Real browser, real socket, throwaway player inventories. No Twitch access.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { treeLimit } from '../shared/ornaments.mjs'
import { growth } from '../src/tree/growth.js'
import { arrange } from '../src/tree/layout.js'

const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const { store } = app
const browser = await launchGraphics()
const errors = []

function hang(player, item) {
  const me = store.me(player)
  const { x, y } = arrange(me.items, me.height, item, growth(me)).suggest()
  store.act(player, { type: 'place', id: item.id, x, y, shape: 'round' })
}

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const author = store.login().result.id
  store.act(author, { type: 'profile', name: 'Лисёнок' })
  store.act(author, { type: 'share', id: store.me(author).items[0].id })
  const copy = store.world().items[0]
  store.act(author, { type: 'profile', name: 'Мандаринка' })
  const limit = treeLimit(store.world().height)
  for (let i = 1; i < limit; i++) {
    const guest = store.login().result.id
    store.act(guest, { type: 'share', id: store.me(guest).items[0].id })
  }

  for (const phone of [true, false]) {
    const { id, token } = store.login().result
    const [first, second, third] = store.me(id).items
    hang(id, first)
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 768 },
      reducedMotion: phone ? 'reduce' : 'no-preference',
      hasTouch: phone,
      isMobile: phone,
    })
    page.setDefaultTimeout(7500)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
    )
    await page.context().addCookies([{ name: 'wlgtree', value: token, url }])
    const find = (selector) => page.locator(selector)
    const use = (locator) => (phone ? locator.tap() : locator.click())
    const card = (item) => find('[data-item="' + item.id + '"]')
    const ball = (item) => find('.view [data-ornament="' + item.id + '"]')
    const shot = async (label) => {
      if (process.env.BRANCH_SHOTS) {
        await page.evaluate(() =>
          Promise.allSettled(
            [...document.images].filter((el) => el.offsetWidth).map((el) => el.decode()),
          ),
        )
        await page.screenshot({
          path: 'work/branches/' + (phone ? 'mobile-' : 'desktop-') + label + '.png',
          animations: 'disabled',
        })
      }
    }
    await page.addInitScript((phone) => {
      localStorage.setItem('lang', phone ? 'ru' : 'en')
      localStorage.setItem('parade', 'off')
    }, phone)
    await page.goto(url)
    await expect(ball(first)).toBeVisible()
    await use(find('.actions .azure'))
    await use(card(second))
    await expect(find('.tree-action[data-full] small')).toContainText('150')
    await use(find('.tree-action button:enabled'))
    const picker = find('.place')
    await expect(picker).toBeFocused()
    const occupied = await ball(first).boundingBox()
    const x = occupied.x + occupied.width / 2
    const y = occupied.y + occupied.height / 2
    if (phone) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
    const hint = find('.branch-hint')
    await expect(hint).toContainText(phone ? 'тесно' : 'crowded')
    const suggestion = find('.preview[data-offered]')
    await expect(suggestion).toBeInViewport({ ratio: 0.98 })
    await expect(find('.hang-yes')).toBeInViewport({ ratio: 0.98 })
    expect(store.tree(id).items).toHaveLength(1)
    await shot('branch')
    const pos = (node) => node.evaluate((el) => [parseFloat(el.style.left), parseFloat(el.style.top)])
    const target = await pos(suggestion)
    if (phone) await use(find('.hang-yes'))
    else await page.keyboard.press('Enter')
    await expect(picker).toHaveCount(0)
    await expect(ball(second)).toBeFocused()
    expect(store.tree(id).items).toHaveLength(2)
    const result = await pos(ball(second))
    expect(Math.hypot(result[0] - target[0], result[1] - target[1])).toBeLessThan(0.5)

    await use(find('.tree-tabs button').last())
    await expect(find('.view button.hanging')).toHaveCount(limit)
    await expect(ball(copy)).toBeVisible()
    await expect(ball(copy)).toHaveAttribute('data-solid')
    const tabStop = find('.view button.hanging[tabindex="0"]')
    await expect(tabStop).toHaveCount(1)
    if (!phone) {
      await ball(copy).press('ArrowRight')
      await expect(ball(store.world().items[1])).toBeFocused()
      await page.keyboard.press('End')
      await expect(ball(store.world().items.at(-1))).toBeFocused()
      await page.keyboard.press('ArrowRight')
      await expect(ball(copy)).toBeFocused()
      await expect(tabStop).toBeFocused()
    }
    await shot('shared')
    if (phone) await ball(copy).tap()
    else await ball(copy).press('Enter')
    await expect(find('.modal-ornament .look-name')).toHaveText('Мандаринка')
    for (const img of await find('.modal-ornament img').all())
      await expect.poll(() => img.evaluate((el) => el.naturalWidth)).toBeGreaterThan(0)
    await shot('author')
    await use(find('.modal-ornament .btn'))
    await expect(find('.view')).toHaveAttribute('data-view', author)
    await expect(find('.growth')).toContainText('Мандаринка')

    // Simulate an update that committed in another tab before the picker
    // heard of it. On refusal, refresh the bag and never show both errors.
    store.reward(id, 32 * limit)
    while (store.tree(id).items.length < limit - 1) {
      const item = store.act(id, { type: 'buy', key: 'toy1' }).result
      hang(id, item)
    }
    await page.goto(url)
    await use(find('.actions .azure'))
    await use(card(third))
    await use(find('.tree-action button:enabled'))
    await expect(picker).toBeFocused()
    hang(id, store.act(id, { type: 'buy', key: 'toy1' }).result)
    await page.keyboard.press('Enter')
    await expect(find('.item-detail .tree-action[data-full]')).toHaveCount(2)
    await expect(hint).toHaveCount(0)
    await expect(find('.item-detail .tree-action').first()).toContainText('12 / 12')
    await expect(find('.item-detail .tree-action').first()).toContainText(phone ? 'Снимите' : 'Remove')
    expect(store.me(id).items.find((i) => i.id === third.id).x).toBeNull()
    await shot('full')
    await page.close()
  }
  expect(errors).toEqual([])
  console.log(
    'Branches passed: crowded hook, confirmation, author visit, last-slot race, RU/EN and touch',
  )
} finally {
  await browser.close()
  await app.close()
}
