// Run after a production build: node scripts/personalization.mjs
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'

import { fileURLToPath } from 'node:url'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { slots, cosmetics, byId } from '../shared/cosmetics.mjs'
import { NICK_MAX } from '../shared/nickname.mjs'
import { AVATAR_LIMIT, AVATAR_SOURCE_BYTES } from '../shared/avatar.mjs'

const paid = slots.map((slot) => cosmetics.find((item) => item.slot === slot && item.price > 0))
const total = paid.reduce((sum, item) => sum + item.price, 0)
const equipped = Object.fromEntries(paid.map((item) => [item.slot, item.id]))
const defaults = Object.fromEntries(slots.map((slot) => [slot, '']))
const owned = paid.map((item) => item.id).sort()
const title = byId.get(equipped.title)
const ink = byId.get(equipped.ink)

const accountDir = fileURLToPath(new URL('../work/qa-profile/', import.meta.url))
async function visibleArt(locator, src) {
  await expect(locator).toBeVisible()
  await expect(locator).toHaveAttribute('src', src)
  await expect.poll(() => locator.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true)
}
const color = (hex) =>
  'rgb(' +
  hex
    .match(/[a-f0-9]{2}/gi)
    .map((pair) => parseInt(pair, 16))
    .join(', ') +
  ')'
async function dressed(card, lang) {
  await expect(card.locator('.look-title')).toHaveText(title[lang])
  await expect(card.locator('.look-name')).toHaveCSS('color', color(ink.night))
  for (const [slot, selector] of Object.entries({
    portrait: '.look-photo',
    frame: '.look-ring',
    banner: '.look-scene',
    badge: '.look-badge',
  }))
    await visibleArt(card.locator(selector), byId.get(equipped[slot]).image)
}

const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
let browser, url, timer
const issues = []
const close = async (page) => {
  await page.keyboard.press('Escape')
  await expect(page.locator('.shade')).toHaveCount(0)
}

async function register(mobile) {
  const name = mobile ? 'Polar Finch' : 'Зимняя Лиса'
  const lang = mobile ? 'en' : 'ru'
  const context = await browser.newContext({
    locale: lang,
    hasTouch: mobile,
    isMobile: mobile,
    viewport: mobile ? { width: 320, height: 480 } : { width: 1366, height: 768 },
  })
  const page = await context.newPage()
  page.setDefaultTimeout(5800)
  page.on('pageerror', (e) => issues.push(e.message))
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
  )
  await page.addInitScript((lang) => {
    localStorage.setItem('lang', lang)
    localStorage.setItem('valley-time', lang === 'en' ? 'manual:720' : 'manual:0')
  }, lang)
  const { me } = await (await page.request.post(url + '/api/session')).json()
  const balance = total - Number(mobile)
  assert(balance >= me.coins, 'Test outfit must cost more than the starting balance')
  if (balance > me.coins) app.store.reward(me.id, balance - me.coins)

  const read = () => app.store.me(me.id)
  const get = (selector) => page.locator(selector)
  const hit = (locator) => (mobile ? locator.tap() : locator.click())
  const click = (selector) => hit(get(selector))
  const studio = get('.modal-studio')
  await page.goto(url)
  await get('.avatar').waitFor()
  await get('.offline').waitFor({ state: 'hidden' })
  await click('.avatar')
  const nickname = get('.modal-profile input[autocomplete=nickname]')
  const stats = get('.profile-tallies')
  const help = stats.locator('.profile-help-toggle')
  const tip = stats.getByRole('tooltip')
  await expect(stats).toContainText(mobile ? 'Shared tree help' : 'Помощь общей ёлке')
  await expect(tip).toBeHidden()
  await expect(get('.modal-profile .dialog')).toHaveCSS('transform', 'none')
  if (mobile) await help.tap()
  else await help.hover()
  await expect(tip).toBeVisible()
  await expect(help).toHaveAttribute('aria-expanded', 'true')
  await expect(tip).toBeInViewport({ ratio: 0.98 })
  await page.keyboard.press('Escape')
  await expect(tip).toBeHidden()
  await expect(get('.modal-profile')).toBeVisible()
  await help.focus()
  await page.keyboard.press('Enter')
  await expect(tip).toBeVisible()
  await nickname.focus()
  await expect(tip).toBeHidden()
  await nickname.fill(name)
  const limits = get('.modal-profile .photo-limits')
  const size = mobile ? '4 MB' : '4 МБ'
  await expect(limits).toContainText(size)
  await expect(limits).toContainText(mobile ? '16 MP' : '16 Мп')
  await expect(limits).toContainText(mobile ? '5 of 5' : '5 из 5')
  assert(await limits.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await get('.modal-profile input[type=file]').setInputFiles({
    name: 'large.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.alloc(AVATAR_SOURCE_BYTES + 1),
  })
  await expect(get('.toast')).toContainText(size)
  await expect(get('.account-tools button').last()).toBeFocused()
  await expect(nickname).toHaveValue(name)
  assert.equal(read().avatarResets, undefined)
  // Use only bundled artwork. Exercise a real upload, crop and cancellation.
  await get('.modal-profile input[type=file]').setInputFiles('dist/art/toy1.webp')
  await get('button.photo-crop-frame').waitFor()
  await hit(
    get('.photo-crop').getByRole('button', { name: mobile ? 'Zoom in' : 'Увеличить', exact: true }),
  )
  await expect(get('.photo-crop-range input')).toHaveValue('125')
  if (mobile) {
    await hit(page.getByRole('button', { name: 'Cancel', exact: true }))
    await expect(get('.clear-photo')).toHaveCount(0)
  } else {
    await get('button.photo-crop-frame').press('ArrowRight')
    await hit(page.getByRole('button', { name: 'Применить', exact: true }))
    await expect(get('.look-card .look-photo')).toHaveAttribute('src', /^data:image/)
  }
  await expect(nickname).toHaveValue(name)
  await hit(
    page.getByRole('button', { name: mobile ? 'Play with this name' : 'Войти по нику', exact: true }),
  )
  await expect(get('[data-duck-tip=feed]')).toBeVisible()
  await close(page)
  assert.equal(read().name, name)
  async function enter(source) {
    await click(source)
    await click('.open-studio')
    await expect(studio.locator('.look-card')).toBeVisible()
    await expect(studio.locator('.studio-balance')).toContainText(String(read().coins))
  }
  async function choose(style) {
    for (const [slot, id] of Object.entries(style)) {
      const tab = studio.locator('[data-slot="' + slot + '"]')
      const option = studio.locator('[data-style="' + (id || 'default') + '"]')
      await expect(tab).toHaveAccessibleName(/.+/)
      await hit(tab)
      await expect(option).toHaveAccessibleName(/.+/)
      await hit(option)
      await expect(tab).toHaveAttribute('aria-pressed', 'true')
      await expect(option).toHaveAttribute('aria-pressed', 'true')
      await expect(studio.locator('[data-style][aria-pressed=true]')).toHaveCount(1)
      if (mobile) {
        const dialog = studio.locator('.dialog')
        assert(
          (await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)) <= 2,
          slot + ' overflows',
        )
      }
    }
  }
  async function saveFree(style) {
    await choose(style)
    await click('.studio-save')
    await expect(get('.studio-confirm')).toHaveCount(0)
    await expect(get('.modal-profile')).toBeVisible()
    assert.deepEqual(read().style, style)
  }
  return { page, get, name, click, studio, enter, choose, saveFree, read, id: me.id }
}

async function lastPhotoSlot() {
  const page = await browser.newPage({
    locale: 'ru',
    hasTouch: true,
    isMobile: true,
    viewport: { width: 320, height: 480 },
  })
  page.on('pageerror', (e) => issues.push(e.message))
  page.setDefaultTimeout(5800)
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
  )
  await page.addInitScript(() => localStorage.setItem('lang', 'ru'))
  const { me } = await (await page.request.post(url + '/api/session')).json()
  const read = () => app.store.me(me.id)
  for (const name of ['moon', 'book', 'coin', 'menu']) {
    const webp = await readFile('dist/hud/' + name + '.webp')
    app.store.act(me.id, { type: 'profile', avatar: 'upload' }, webp)
  }
  await page.goto(url)
  const get = (s) => page.locator(s)
  const tap = (s) => get(s).tap()
  const hint = get('.photo-limits')
  const upload = page.getByRole('button', { name: 'Загрузить фото', exact: true })
  await get('.offline').waitFor({ state: 'hidden' })
  await tap('.avatar')
  await expect(hint).toContainText('1 из 5')
  assert(await hint.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await get('.account-tools input[type=file]').setInputFiles('dist/art/toy2.webp')
  await page.getByRole('button', { name: 'Применить', exact: true }).tap()
  await expect(hint).toContainText('1 из 5')
  await page.getByRole('button', { name: 'Сохранить фото', exact: true }).tap()
  await expect(get('.modal-profile')).toHaveCount(0)
  assert.equal(read().avatarResets.length, AVATAR_LIMIT)
  await tap('.avatar')
  const checkLimit = async () => {
    await expect(upload).toBeDisabled()
    await expect(get('input[type=file]')).toBeDisabled()
    await expect(hint).toContainText(/Следующая загрузка.*\d\d:\d\d/)
    assert(
      await hint.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          el.closest('.dialog').scrollWidth <= el.closest('.dialog').clientWidth,
      ),
    )
  }
  await checkLimit()
  await tap('.open-studio')
  await expect(get('.studio-upload')).toBeVisible()
  await checkLimit()
  // The disabled upload must not block selecting a built-in portrait.
  const free = cosmetics.find((item) => item.slot === 'portrait' && !item.price)
  await tap('[data-style="' + free.id + '"]')
  await tap('.studio-save')
  await expect(get('.modal-profile')).toBeVisible()
  assert.equal(read().style.portrait, free.id)
  assert.equal(read().avatarResets.length, AVATAR_LIMIT)
  await checkLimit()
  await tap('.clear-photo')
  await page.getByRole('button', { name: 'Сохранить фото', exact: true }).tap()
  await expect(get('.modal-profile')).toHaveCount(0)
  assert.equal(read().avatar, '')
  assert.equal(read().avatarResets.length, AVATAR_LIMIT)
  await tap('.avatar')
  await checkLimit()
  // Resume a sleeping tab after every deadline without reloading the profile.
  await page.clock.setFixedTime(new Date(Math.max(...read().avatarResets) + 60000))
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await expect(upload).toBeEnabled()
  await expect(hint).toContainText('5 из 5')
  await page.context().close()
}

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  url = 'http://127.0.0.1:' + app.server.address().port
  browser = await launchGraphics()
  timer = setTimeout(() => browser.close(), 90000)
  const [a, b] = await Promise.all([register(false), register(true)])
  assert.notEqual(a.id, b.id)
  const original = a.read()
  const other = b.read()
  assert.equal(original.avatarResets.length, 1)
  assert.equal(other.avatarResets, undefined)
  assert.match(original.avatar, /^\/api\/avatar\//)
  assert.equal(other.avatar, '')
  const photo = url + original.avatar
  const fixture = await (await a.page.request.get(photo)).body()
  assert(fixture.length > 0)
  const publicTree = async () => (await b.page.request.get(url + '/api/tree/' + a.id)).json()
  const profile = b.get('.modal-social .look-card')
  const checkPublic = async (style) => {
    const tree = await publicTree()
    assert.deepEqual(tree.style, style)
    for (const key of ['coins', 'unlocked']) assert(!(key in tree), 'Private field exposed: ' + key)
    assert.equal(tree.avatar, style.portrait ? '' : original.avatar)
    const result = await b.page.request.get(photo)
    assert.equal(result.status(), style.portrait ? 404 : 200)
    if (!style.portrait) assert.deepEqual(await result.body(), fixture)
    assert.equal((await a.page.request.get(photo)).status(), 200)
  }
  await checkPublic(defaults)

  // Keep the other player's profile open through purchase, removal and re-equipping.
  await b.click('.shortcut.social')
  await b.get('.soc-row').filter({ hasText: a.name }).tap()
  await expect(profile).toContainText(a.name)
  await a.enter('.avatar')
  await a.choose(equipped)
  await dressed(a.studio.locator('.look-card'), 'ru')
  await expect(a.get('.studio-save')).toContainText(String(total))
  await a.get('.studio-save').dblclick()
  await expect(a.get('.studio-confirm')).toBeEnabled()
  assert.deepEqual(a.read(), original)
  await checkPublic(defaults)
  await expect(profile).not.toContainText(title.en)
  await visibleArt(profile.locator('.look-photo'), original.avatar)

  await expect(a.get('.studio-review li')).toHaveCount(paid.length)
  for (const item of paid) await expect(a.get('.studio-review')).toContainText(item.ru)
  await expect(a.get('.review-balance')).toContainText('0')
  await a.page.keyboard.press('Escape')
  await expect(a.get('.studio-confirm')).toHaveCount(0)
  await expect(a.get('.studio-save')).toBeFocused()
  await dressed(a.studio.locator('.look-card'), 'ru')
  assert.deepEqual(a.read(), original)
  await a.click('.studio-save')
  await a.click('.studio-confirm')
  await expect(a.get('.modal-profile')).toBeVisible()
  function assertOwned(style) {
    const current = a.read()
    assert.equal(current.coins, 0)
    assert.deepEqual([...current.unlocked].sort(), owned)
    assert.deepEqual(current.style, style)
    assert.equal(current.avatar, original.avatar)
    assert.equal(current.name, a.name)
    assert.deepEqual(current.items, original.items)
  }
  assertOwned(equipped)
  await checkPublic(equipped)
  await expect(profile).toContainText(title.en)
  await dressed(profile, 'en')
  await a.page.reload()
  await a.get('.avatar').waitFor()
  await a.get('.offline').waitFor({ state: 'hidden' })
  await a.click('.avatar')
  await dressed(a.get('.modal-profile .look-card'), 'ru')
  await close(a.page)

  // No coins remain. Owned items must still be removable and usable from the shop.
  await a.enter('.market')
  await a.saveFree(defaults)
  assertOwned(defaults)
  await checkPublic(defaults)
  await expect(profile).not.toContainText(title.en)
  await visibleArt(profile.locator('.look-photo'), original.avatar)
  await close(a.page)
  await a.enter('.avatar')
  await a.saveFree(equipped)
  assertOwned(equipped)
  await checkPublic(equipped)
  await expect(profile).toContainText(title.en)
  await close(a.page)
  await close(b.page)

  await b.click('.chat-button')
  await a.click('.chat-button')
  const text = 'Зима пришла'
  await a.get('.chat-form input').fill(text)
  await a.get('.chat-form input').press('Enter')
  const nick = b.get('.chat-msg').filter({ hasText: text }).locator('.look-name')
  await expect(nick).toContainText(a.name)
  await expect(nick).toHaveCSS('color', color(ink.day))
  await visibleArt(nick.locator('.look-badge'), byId.get(equipped.badge).image)
  await close(b.page)

  // One coin short. A phone rotation must keep the selection without charging anything.
  await b.enter('.market')
  await b.get('[data-slot=portrait]').press('ArrowDown')
  await expect(b.get('[data-slot=badge]')).toBeFocused()
  await b.get('[data-slot=badge]').press('ArrowUp')
  await expect(b.get('[data-slot=portrait]')).toBeFocused()
  await b.page.getByRole('button', { name: 'Shuffle', exact: true }).tap()
  await expect(b.get('.studio-footer')).toContainText('No charge')
  await b.page.getByRole('button', { name: 'Reset', exact: true }).tap()
  await expect(b.get('.studio-save')).toBeDisabled()
  // Review on a narrow phone, back out without buying, then add the remaining items.
  await b.choose({ portrait: equipped.portrait })
  await b.click('.studio-save')
  await expect(b.get('.studio-confirm')).toBeInViewport({ ratio: 0.98 })
  await b.click('.studio-cancel')
  await expect(b.get('.studio-save')).toBeFocused()
  await b.click('.studio-save')
  await b.click('.modal-studio header .close')
  await expect(b.get('.studio-save')).toBeFocused()
  await expect(b.get('.studio-save')).toBeEnabled()
  assert.deepEqual(b.read(), other)
  await b.choose(equipped)
  await expect(b.get('.studio-earn')).toContainText(/Short by\s*1\b/)
  await expect(b.get('.studio-save')).toBeDisabled()
  await expect(b.get('.studio-earn')).toBeInViewport({ ratio: 0.98 })
  await b.page.setViewportSize({ width: 568, height: 320 })
  await expect(b.studio.locator('.look-card')).toContainText(title.en)
  await expect(b.get('.studio-save')).toBeDisabled()
  await expect(b.get('.studio-earn')).toBeInViewport({ ratio: 0.98 })
  await expect(b.get('.studio-save')).toBeInViewport({ ratio: 0.98 })
  await expect(b.get('.studio-back')).toBeInViewport({ ratio: 0.98 })
  await expect(b.get('.studio-balance')).toBeInViewport({ ratio: 0.98 })
  await b.click('[data-slot="title"]')
  await expect(b.get('[data-style="' + equipped.title + '"]')).toHaveAttribute('aria-pressed', 'true')
  await b.click('.studio-earn')
  await expect(b.get('.wg-choice')).toHaveCount(6)
  await b.page.setViewportSize({ width: 320, height: 480 })
  await b.page.keyboard.press('Escape')
  await dressed(b.studio.locator('.look-card'), 'en')
  await expect(b.get('.studio-save')).toBeDisabled()
  assert.deepEqual(b.read(), other)
  await b.page.keyboard.press('Escape')
  await expect(b.get('.modal-shop')).toBeVisible()
  await close(b.page)

  // Free options must not be added to the purchased collection.
  const free = cosmetics.find((item) => item.slot === 'portrait' && !item.price)
  await b.enter('.avatar')
  await b.saveFree({ ...defaults, portrait: free.id })
  assert.equal(b.read().coins, total - 1)
  assert.deepEqual(b.read().unlocked, [])
  assertOwned(equipped)
  // Two real connections for the same account. Untouched fields should track the newer tab,
  // and a partial purchase elsewhere invalidates the first tab's pending review.
  const second = await b.page.context().newPage()
  second.setDefaultTimeout(5800)
  second.on('pageerror', (e) => issues.push(e.message))
  await second.goto(url)
  await second.locator('.avatar').click()
  const nameInput = '.modal-profile input[autocomplete=nickname]'
  const longName = '🌲'.repeat(NICK_MAX - 1) + 'W'
  await second.locator(nameInput).fill(longName + 'X')
  await expect(second.locator(nameInput)).toHaveValue(longName)
  await second.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(b.get(nameInput)).toHaveValue(longName)
  await b.get(nameInput).fill('Local draft')
  await b.click('.open-studio')
  await expect(b.get('.studio-preview .look-name')).toContainText('Local draft')
  // Malformed input and both ways to cancel must preserve edits and restore keyboard focus.
  const upload = b.get('.studio-upload input[type=file]')
  await upload.setInputFiles({
    name: 'broken.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not a photo'),
  })
  await expect(b.get('.toast')).toContainText('PNG')
  await expect(b.get('.studio-upload button').first()).toBeFocused()
  for (const action of ['header', 'keyboard']) {
    await upload.setInputFiles('dist/art/toy2.webp')
    await expect(b.get('button.photo-crop-frame')).toBeFocused()
    if (action === 'header') await b.click('.modal-studio header .close')
    else await b.page.keyboard.press('Escape')
    await expect(b.get('.studio-upload button').first()).toBeFocused()
    await expect(b.get('.studio-preview .look-name')).toContainText('Local draft')
  }
  await b.choose({ frame: equipped.frame, banner: equipped.banner })
  await b.click('.studio-save')
  await expect(b.get('.studio-review li')).toHaveCount(2)
  await second.locator('.avatar').click()
  await second.locator('.open-studio').click()
  await second.locator('[data-slot=frame]').click()
  await second.locator('[data-style="' + equipped.frame + '"]').click()
  await second.locator('.studio-save').click()
  await second.locator('.studio-confirm').click()
  await expect(second.locator('.modal-profile')).toBeVisible()
  await expect(b.get('.studio-confirm')).toHaveCount(0)
  await expect(b.get('.studio-save')).toContainText(String(byId.get(equipped.banner).price))
  await b.click('.studio-back')
  await expect(b.get(nameInput)).toHaveValue('Local draft')
  assert.equal(b.read().name, longName)
  await second.close()

  // Erasing a hidden photo must not remove or charge for the equipped portrait.
  await a.click('.avatar')
  await a.click('.open-studio')
  await a.click('.studio-upload button:last-of-type')
  await dressed(a.studio.locator('.look-card'), 'ru')
  await a.click('.studio-back')
  await a.click('.clear-photo')
  await dressed(a.get('.modal-profile .look-card'), 'ru')
  await a.get('.account-form > .btn').click()
  await expect(a.get('.modal-profile')).toHaveCount(0)
  assert.equal(a.read().avatar, '')
  assert.deepEqual(a.read().style, equipped)
  assert.equal((await a.page.request.get(photo)).status(), 404)
  await lastPhotoSlot()
  assert.deepEqual(issues, [])
  console.log(
    'Personalization passed: RU/EN, six slots, ' +
      total +
      ' coins, live profile, chat, photo privacy and quota, mobile, free changes and concurrent edits',
  )
} catch (error) {
  console.error(issues)
  await Promise.allSettled(
    browser
      ?.contexts()
      .flatMap((c) => c.pages())
      .map((p, i) => p.screenshot({ path: accountDir + 'failure-' + i + '.png', timeout: 3000 })) ?? [],
  )
  throw error
} finally {
  clearTimeout(timer)
  await browser?.close()
  await app.close()
}
