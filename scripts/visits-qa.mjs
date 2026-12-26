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
    await expect(entry).toHaveAccessibleName('Посмотреть ёлку · SnowGuest · ' + detail)
    await expect(entry).toBeInViewport({ ratio: 0.98 })
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  }

  await page.goto(origin)
  await q('[data-duck-skip]').click()
  await social.click()
  await q('.soc-row[data-player="' + id + '"]').click()
  await page.getByRole('button', { name: 'Посмотреть ёлку', exact: true }).click()
  await expect(view).toHaveAttribute('data-view', id)
  await expect(fir).toHaveAttribute('data-lights', 'honey')
  await home()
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
  await home()

  // Only an ornament changed. It must arrive via the compact roster packet.
  const toy = game.store.me(id).items[0].id
  await act({ type: 'place', id: toy, x: 0.5, y: 0.5 })
  expect(game.store.tree(id).decorRevision).toBe(1)
  await updates('Новый наряд')
  await entry.tap()
  await expect(view).toHaveAttribute('data-view', id)
  await expect(q('.view [data-ornament="' + toy + '"]')).toHaveCount(1)
  // Already seen live updates must not count again after returning home.
  await act({ type: 'feed' })
  await expect(q('.growth')).toHaveAttribute('aria-label', / · 130 см · /)
  await expect(badge).toHaveCount(0)
  await home()

  // The new name is a visible delivery barrier for the preceding changes.
  await act({ type: 'share', id: toy })
  await act({ type: 'kindle', key: 'ice', before: 0 })
  await act({ type: 'profile', name: 'SnowGuestRenamed' })
  expect(game.store.tree(id)).toMatchObject({ decorRevision: 1, lights: 'berry', clearing: [1, 1, 0] })
  await social.tap()
  await expect(entry).toHaveAccessibleName('Посмотреть ёлку · SnowGuestRenamed · 130 см')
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
    'Visits passed: keyboard, touch, reload, cancellation, growth, berry lights, decor and live updates',
  )
} finally {
  friend?.disconnect()
  await browser.close()
  await game.close()
}
