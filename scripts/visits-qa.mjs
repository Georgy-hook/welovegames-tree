// One visitor in Chromium and a second player on the real local game socket.
// Run after a build. No accounts, visits or images persist outside this test.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { launchGraphics } from './graphics-browser.mjs'

const game = createGameServer({
  dbPath: ':memory:',
  twitch: () => false,
  extras: [],
  percent: () => 99,
  mutagenRoll: () => 99,
})
const browser = await launchGraphics({ args: ['--mute-audio'] })
let friend
try {
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  const origin = 'http://127.0.0.1:' + game.server.address().port
  const { id, token } = game.store.login().result
  friend = io(origin, {
    extraHeaders: { Cookie: 'wlgtree=' + token },
    transports: ['websocket'],
    reconnection: false,
  })
  await Promise.race([
    once(friend, 'connect'),
    once(friend, 'connect_error').then(([error]) => {
      throw error
    }),
  ])
  async function act(payload) {
    const reply = await friend.timeout(3000).emitWithAck('act', payload)
    expect(reply, payload.type).toMatchObject({ ok: true })
  }
  await act({ type: 'profile', name: 'SnowGuest' })
  const [original, toy, second] = game.store.me(id).items.map((item) => item.id)
  // The very first visit must not mark everything already on the tree as new.
  await act({ type: 'place', id: original, x: 0.5, y: 0.24 })

  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.route('**/*', (r) =>
    new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
  )
  const q = (selector) => page.locator(selector)
  const social = q('.shortcut.social')
  const badge = social.locator('[data-visit-count]')
  const view = q('.view')
  const fir = q('.view .winter-fir')
  const dialog = q('.modal-social .dialog')
  const entry = q('[data-visit="' + id + '"]')
  const back = q('.social > .soc-link')
  const recent = q('.soc-visit-all')
  const replay = q('[data-visit-replay]')
  const pulse = q('.view[data-visit-pulse]')
  const mark = q('.view .growth-mark[data-side]')
  const fresh = q('.view [data-ornament][data-new-ornament]')
  async function fits(locator) {
    await expect(locator).toBeInViewport({ ratio: 0.98 })
    expect(
      await locator.evaluate(
        (el) => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1,
      ),
      locator.toString() + ' clipped at ' + page.viewportSize().width + 'px',
    ).toBe(true)
  }
  async function quiet() {
    await expect(
      q('[data-visit-replay],.view[data-visit-pulse],.view .growth-mark,.view [data-new-ornament]'),
    ).toHaveCount(0)
  }
  async function highlights(from, toy) {
    await expect(pulse).toHaveCount(1)
    const label = ['Показать изменения ещё раз', from && '+10 см', toy && 'Новых игрушек — 1']
    await expect(replay).toHaveAccessibleName(label.filter(Boolean).join(' · '))
    await expect(q('.growth')).toBeInViewport({ ratio: 0.99 })
    await q('.growth-read').tap({ trial: true })
    await fits(replay)
    await replay.tap({ trial: true })
    if (from) {
      await expect(mark).toBeVisible()
      await expect(mark).toHaveAttribute('data-from', String(from))
      await expect(mark).toHaveAttribute('data-to', String(from + 10))
      await expect(mark.locator('b')).toContainText('+10 см')
      await fits(mark.locator('b'))
      const comparison = mark.locator('small:visible')
      if ((await mark.getAttribute('data-compact')) == null) {
        await expect(comparison).toHaveCount(1)
        await expect(comparison).toContainText(String(from))
        await expect(comparison).toContainText(String(from + 10))
        await fits(comparison)
      } else await expect(comparison).toHaveCount(0)
    } else await expect(mark).toHaveCount(0)
    await expect(fresh).toHaveCount(toy ? 1 : 0)
    if (toy) {
      await expect(fresh).toHaveAttribute('data-ornament', toy)
      await expect(fresh).toHaveAccessibleName(/^Новая игрушка · /)
      expect(await fresh.evaluate((el) => getComputedStyle(el, '::before').boxShadow)).not.toBe('none')
    }
  }
  const close = async () => {
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await page.waitForFunction(() => !history.state?.wlgOverlay)
  }
  async function home() {
    await q('.actions .emerald').tap()
    await expect(view).toHaveAttribute('data-view', 'my')
    await expect(page).toHaveURL(origin + '/')
    await expect(fir).toHaveAttribute('data-lights', 'honey')
    await expect(q('[data-lantern][data-lit]')).toHaveCount(0)
    await expect(badge).toHaveCount(0)
    await quiet()
  }
  async function updates(detail) {
    await expect(badge).toHaveAttribute('data-visit-count', '1')
    await expect(badge).toHaveText('1')
    await expect(social).toHaveAccessibleName(/Обновлённых ёлок 1/)
    await social.tap()
    await expect(dialog).toHaveAccessibleName('В гостях')
    await expect(q('.soc-visits [data-visit]')).toHaveCount(1)
    await expect(entry).toHaveAttribute('data-updated', 'true')
    await expect(entry.locator('small')).toHaveText(detail)
    await fits(entry.locator('small'))
    await expect(entry).toHaveAccessibleName('Посмотреть ёлку · SnowGuest · ' + detail)
    await expect(entry).toBeInViewport({ ratio: 0.98 })
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  }

  await page.addInitScript(() => localStorage.setItem('valley-time', 'manual:0'))
  await page.goto(origin)
  await q('[data-duck-skip]').click()
  await social.click()
  await q('.soc-row[data-player="' + id + '"]').click()
  await page.getByRole('button', { name: 'Посмотреть ёлку', exact: true }).click()
  await expect(view).toHaveAttribute('data-view', id)
  await expect(fir).toHaveAttribute('data-lights', 'honey')
  await expect(q('.view [data-ornament="' + original + '"]')).toHaveCount(1)
  const guestLamb = q('.figure-field [data-figure=lamb]')
  await act({ type: 'figurine', id: 'lamb', visible: true })
  await expect(guestLamb).toBeVisible()
  // Live pose updates belong to the host. A visitor can only inspect the model.
  await act({ type: 'figurePose', id: 'lamb', x: 0.73, y: 0.74, angle: 67 })
  const turned = guestLamb.locator('canvas[data-figure-angle="67"]')
  await expect(turned).toBeVisible()
  await guestLamb.press('F2')
  await guestLamb.press('Shift+ArrowLeft')
  await expect(guestLamb.locator('canvas[data-figure-angle="77"]')).toBeVisible()
  expect(game.store.me(id).figurePoses.lamb.angle).toBe(67)
  await act({ type: 'figurePose', id: 'lamb', angle: 87 })
  await expect(guestLamb.locator('canvas[data-figure-angle="87"]')).toBeVisible()
  await act({ type: 'figurePose', id: 'lamb', angle: 67 })
  await expect(turned).toBeVisible()
  await expect(q('.figure-tools')).toHaveCount(0)
  await guestLamb.tap()
  await expect(q('.modal-figurines')).toHaveCount(0)
  await guestLamb.tap()
  const cabinet = q('.modal-figurines')
  await expect(cabinet.locator('canvas[data-figure-ready=true]')).toHaveAttribute(
    'data-figure-id',
    'lamb',
  )
  await cabinet.locator('.figure-stage').press('ArrowLeft')
  await expect(cabinet.locator('canvas')).toHaveAttribute('data-angle', '15')
  await cabinet.locator('.close').tap()
  await expect(turned).toBeVisible()
  expect(game.store.me(id).figurePoses.lamb).toEqual({ x: 0.73, y: 0.74, angle: 67 })
  await act({ type: 'figurePose', id: 'lamb', reset: true })
  await expect(turned).toHaveCount(0)
  await act({ type: 'figurine', id: 'lamb', visible: false })
  await expect(guestLamb).toHaveCount(0)

  // A visitor can take the same colour home. Changing the host's glaze
  // should not change the preview that is already open or the visitor's copy.
  const guestGnome = q('.figure-field [data-figure=gnome]')
  const showGnome = (color) => act({ type: 'figurine', id: 'gnome', color, visible: true })
  await showGnome('pine')
  await expect(guestGnome).toHaveAttribute('data-gnome-color', 'pine')
  await guestGnome.press('Enter')
  const gnomePreview = cabinet.locator('canvas[data-figure-ready=true]')
  await expect(gnomePreview).toHaveAttribute('data-gnome-color', 'pine')
  await showGnome('aqua')
  await expect(guestGnome).toHaveAttribute('data-gnome-color', 'aqua')
  await expect(gnomePreview).toHaveAttribute('data-gnome-color', 'pine')
  await cabinet.locator('.figure-toggle').tap()
  await expect(cabinet.locator('[data-gnome-id=gnome]')).toHaveAttribute('aria-pressed', 'true')
  await cabinet.locator('.close').tap()
  await guestGnome.tap()
  await guestGnome.tap()
  await expect(gnomePreview).toHaveAttribute('data-gnome-color', 'aqua')
  await expect(cabinet.locator('.figure-toggle')).toHaveAttribute('aria-pressed', 'false')
  await cabinet.locator('.figure-toggle').tap()
  await expect(cabinet.locator('[data-gnome-id=gnome2]')).toHaveAttribute('aria-pressed', 'true')
  await cabinet.locator('.close').tap()
  expect(game.store.me(id).gnomeColors).toEqual({ gnome: 'aqua' })
  await act({ type: 'figurine', id: 'gnome', visible: false })
  await expect(guestGnome).toHaveCount(0)
  await quiet()
  await home()
  await expect(guestGnome).toHaveAttribute('data-gnome-color', 'pine')
  await expect(q('.figure-field [data-figure=gnome2]')).toHaveAttribute('data-gnome-color', 'aqua')
  await social.click()
  await expect(entry).toHaveAttribute('data-updated', 'false')
  await recent.press('Enter')
  await expect(back).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(entry).toBeFocused()
  await back.press('Enter')
  await expect(recent).toBeFocused()
  await close()

  // One changed tree, even when growth and the first spark arrive together.
  await act({ type: 'feed' })
  await act({ type: 'kindle', key: 'berry', before: 0 })
  expect(game.store.tree(id).lights).toBe('berry')
  await updates('+10 см · Новые огни')
  await close()
  await expect(badge).toBeVisible()
  await page.setViewportSize({ width: 320, height: 568 })
  await page.reload()
  await updates('+10 см · Новые огни')

  // Leaving the list while the real HTTP tree is in flight must not read it.
  const gate = Promise.withResolvers()
  let responseHeld = false
  await page.route(
    '**/api/tree/' + id,
    async (route) => {
      const response = await route.fetch()
      responseHeld = true
      await gate.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  try {
    await entry.tap()
    await expect.poll(() => responseHeld).toBe(true)
    await expect(entry).toHaveAttribute('aria-busy', 'true')
    await back.tap()
    await expect(recent).toBeVisible()
  } finally {
    gate.resolve()
  }
  await expect(entry).toHaveAttribute('aria-busy', 'false')
  await close()
  await expect(view).toHaveAttribute('data-view', 'my')
  await updates('+10 см · Новые огни')
  await entry.tap()
  await expect(view).toHaveAttribute('data-view', id)
  await expect(fir).toHaveAttribute('data-lights', 'berry')
  await expect(q('[data-lantern=berry][data-lit]')).toBeVisible()
  await expect(q('[data-clearing-open]:enabled')).toHaveCount(0)
  await expect(q('.game.night')).toBeVisible()
  await highlights(110)
  await home()

  // Only an ornament changed. It must arrive via the compact roster packet.
  await act({ type: 'place', id: toy, x: 0.5, y: 0.5 })
  expect(game.store.tree(id).decorRevision).toBe(2)
  await updates('Новый наряд')
  await entry.tap()
  await expect(view).toHaveAttribute('data-view', id)
  await expect(q('.view [data-ornament="' + toy + '"]')).toHaveCount(1)
  await highlights(null, toy)
  // Already seen live updates must not count again after returning home.
  await act({ type: 'feed' })
  await expect(q('.growth')).toHaveAttribute('aria-label', / · 130 см · /)
  await expect(badge).toHaveCount(0)
  await home()

  // Moving the old toy updates the outfit but cannot create a new ornament.
  await act({ type: 'place', id: toy, x: 0.25, y: 0.78 })
  expect(game.store.tree(id).decorRevision).toBe(3)
  await updates('Новый наряд')
  await entry.tap()
  await expect(view).toHaveAttribute('data-view', id)
  await expect(q('.view [data-ornament="' + toy + '"]')).toHaveCount(1)
  await quiet()
  await home()

  // One new ornament and another 10 cm since the last visit. Replaying
  // restores the original reading without marking the older toy as new.
  await q('.identity .square').tap()
  await page.getByRole('button', { name: 'День', exact: true }).tap()
  await q('.modal-menu .close').tap()
  await expect(q('.game.day:not([data-modal])')).toBeVisible()
  await act({ type: 'feed' })
  await act({ type: 'place', id: second, x: 0.72, y: 0.72 })
  await updates('+10 см · Новый наряд')
  await entry.tap()
  await expect(view).toHaveAttribute('data-view', id)
  await expect(q('.view [data-ornament]')).toHaveCount(3)
  await highlights(130, second)
  await expect(pulse).toHaveCount(0, { timeout: 8500 })
  await expect(mark).toHaveCount(0)
  await expect(fresh).toHaveAttribute('data-ornament', second)
  await page.setViewportSize({ width: 568, height: 320 })
  await view.press('=')
  await expect(view).toHaveAttribute('data-detail', 'true')
  await replay.tap()
  await expect(q('.view[data-detail]')).toHaveCount(0)
  await highlights(130, second)
  await q('.actions .azure').tap()
  await expect(q('.modal-social .look-card .look-scene')).toHaveAttribute('src', '/clearing/chalet.webp')
  await expect(pulse).toHaveCount(0)
  await close()
  await highlights(130, second)
  await home()
  await page.setViewportSize({ width: 320, height: 568 })
  await social.tap()
  await expect(entry).toHaveAttribute('data-updated', 'false')
  await entry.tap()
  await expect(view).toHaveAttribute('data-view', id)
  await expect(q('.view [data-ornament]')).toHaveCount(3)
  await quiet()
  await home()

  // The new name is a visible delivery barrier for the preceding changes.
  await act({ type: 'share', id: toy })
  await act({ type: 'kindle', key: 'ice', before: 0 })
  await act({ type: 'profile', name: 'SnowGuestRenamed' })
  expect(game.store.tree(id)).toMatchObject({ decorRevision: 4, lights: 'berry', clearing: [1, 1, 0] })
  await social.tap()
  await expect(entry).toHaveAccessibleName('Посмотреть ёлку · SnowGuestRenamed · 140 см')
  await expect(entry).toHaveAttribute('data-updated', 'false')
  await close()
  await expect(badge).toHaveCount(0)
  await page.reload()
  await social.tap()
  await expect(q('.soc-recent [data-visit]')).toHaveCount(1)
  await expect(entry).toHaveAttribute('data-updated', 'false')
  await expect(badge).toHaveCount(0)
  expect(errors).toEqual([])
  console.log(
    'Visits passed: keyboard, touch, reload, cancellation, growth, berry lights, new ornaments, replay, day/night and live updates',
  )
} finally {
  friend?.disconnect()
  await browser.close()
  await game.close()
}
