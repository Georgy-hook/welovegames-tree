// Run against a production build in ./dist, with a private browser profile and an in-memory game.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'

const browser = await launchGraphics()
const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
const issues = []

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
    hasTouch: true,
    reducedMotion: 'no-preference',
  })
  page.on('pageerror', (err) => issues.push(err.message))
  page.setDefaultTimeout(6000)
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))

  // Observe from first paint, before the game mounts. Capture short entrances even
  // on a slow runner, ignoring hover transitions and infinitely looping decorations.
  await page.addInitScript(() => {
    window.entrances = []
    window.unwantedMotion = []
    const seen = new WeakSet()
    function inspect() {
      for (const effect of document.getAnimations()) {
        if (seen.has(effect) || effect.playState !== 'running') continue
        seen.add(effect)
        const target = effect.effect?.target
        if (!target?.closest('main.game')) continue
        const timing = effect.effect.getComputedTiming()
        if (!timing.activeDuration) continue
        if (document.documentElement.dataset.motion === 'off')
          window.unwantedMotion.push(target.className)
        if (effect instanceof CSSTransition || !Number.isFinite(timing.activeDuration)) continue
        if (effect.effect.getKeyframes().length < 2) continue
        const panel = target.closest('.shade')
        if (panel && !target.matches('[role=dialog]')) continue
        const scope = panel ? [...panel.classList].find((name) => name.startsWith('modal-')) : 'home'
        window.entrances.push(scope)
      }
    }
    function frame() {
      inspect()
      requestAnimationFrame(frame)
    }
    document.addEventListener('animationstart', inspect, true)
    requestAnimationFrame(frame)
  })

  const find = (selector) => page.locator(selector)
  const press = (key) => page.keyboard.press(key)
  const html = find('html')
  const menu = find('.top .square')
  const toggle = find('[data-motion-toggle]')
  const dialog = page.getByRole('dialog')
  const entrances = () => page.evaluate(() => window.entrances)
  const frames = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
  async function quiet() {
    await frames()
    await expect(html).toHaveAttribute('data-motion', 'off')
    expect(await page.evaluate(() => window.unwantedMotion)).toEqual([])
    expect(
      await page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => a.playState === 'running' && a.effect.getComputedTiming().activeDuration > 0)
          .map((a) => a.effect.target.className),
      ),
    ).toEqual([])
  }
  async function ready(enabled) {
    await expect(menu).toBeVisible()
    await expect(find('.offline')).toHaveCount(0)
    if (enabled) await expect.poll(entrances).toContain('home')
    else {
      await quiet()
      expect(await entrances()).toEqual([])
    }
  }
  async function close(launcher) {
    await press('Escape')
    await expect(find('.shade')).toHaveCount(0)
    await expect(launcher).toBeFocused()
    await expect(launcher).toHaveAccessibleName(/\S/)
  }
  const screens = [
    ['menu', menu, '[data-motion-toggle]'],
    ['bag', find('.shortcut.bag'), '.product-card'],
    ['shop', find('.market'), '.product'],
    ['profile', find('.avatar'), 'input[autocomplete=nickname]'],
    ['games', find('.shortcut.games'), '.wg-choice'],
  ]
  async function tour(enabled) {
    for (const [kind, launcher, content] of screens) {
      await page.evaluate(() => (window.entrances.length = 0))
      await launcher.press('Enter')
      await expect(dialog).toHaveCount(1)
      await expect(dialog).toHaveAccessibleName(/\S/)
      await expect(
        find('.modal-' + kind)
          .locator(content)
          .first(),
      ).toBeVisible()
      if (enabled) await expect.poll(entrances).toContain('modal-' + kind)
      else await quiet()
      await press('Tab')
      await expect(dialog.locator(':focus')).toHaveCount(1)
      await close(launcher)
    }
  }

  await page.goto(url)
  await ready(true)
  await tour(true)
  // Focus navigation must never move the entire game under its own controls.
  await page.setViewportSize({ width: 844, height: 390 })
  await frames()
  expect(
    await find('main.game').evaluate((game) => {
      game.scrollLeft = 100
      return game.scrollLeft
    }),
  ).toBe(0)
  await page.setViewportSize({ width: 1366, height: 768 })

  // Test actual commits and screen-space transfers, including a growth
  // milestone. Observe mutations so a short flight on a slow runner still counts.
  await page.evaluate(() => {
    window.flights = []
    new MutationObserver((list) => {
      for (const entry of list)
        for (const img of entry.addedNodes) window.flights.push(img.getAttribute('src'))
    }).observe(document.querySelector('.game-flights'), { childList: true })
  })
  await find('.market').click()
  await find('[data-buy=food]').click()
  await expect.poll(() => page.evaluate(() => window.flights)).toContain('/hud/coin.webp')
  await close(find('.market'))
  for (let n = 0; n < 4; n++) {
    await expect(find('.emerald')).toBeEnabled()
    await find('.emerald').press('Enter')
    await expect(find('.growth')).toContainText(String(120 + 10 * n))
  }
  await expect(find('.stage-banner strong')).toHaveText('Молодая')
  await expect.poll(() => page.evaluate(() => window.flights)).toContain('/hud/leaf.webp')
  await expect(find('.game-flights img')).toHaveCount(0)
  await expect(find('.falling-snow img').first()).toBeVisible()
  await find('.hourly').click()
  const parcel = find('.prize-body')
  const skip = parcel.locator('.prize-skip')
  const backToShop = parcel.locator('.prize-actions .textbtn')
  await expect(parcel).toHaveAttribute('data-surprise', 'gift')
  await expect(parcel).toHaveAttribute('data-playing', /model|sprite/)
  await expect(skip).toHaveAccessibleName('Пропустить')
  await expect(parcel.locator('h3')).toBeHidden()
  await expect(parcel.locator('.prize-actions')).toHaveAttribute('inert')
  await expect(skip).toHaveCount(0)
  await expect(parcel.locator('.unwrap')).toHaveCount(0)
  await expect(parcel.locator('h3')).toBeVisible()
  await find('.prize-body .btn').first().click()
  await expect(find('.place')).toBeFocused()
  await press('Escape')
  await expect(find('.preview')).toHaveCount(0)
  await expect(find('.stage-banner')).toHaveCount(0)

  // Skipping changes only the presentation. Keep the same item, and
  // return to the buy button without spending another 60 coins.
  const box = find('[data-buy=box]')
  await find('.market').click()
  await box.press('Enter')
  await expect(parcel).toHaveAttribute('data-surprise', 'box')
  const prize = await parcel.locator('h3').textContent()
  await skip.press('Enter')
  await expect(dialog).toBeFocused()
  await expect(parcel.locator('h3')).toHaveText(prize)
  await expect(parcel.locator('h3')).toBeVisible()
  await backToShop.click()
  await expect(box).toBeFocused()
  await press('Escape')
  await expect(find('.purse')).toHaveText('65')

  // Interrupt entrances before they finish. Escape twice must neither reopen
  // a dismissed panel nor send subsequent keystrokes to detached controls.
  for (const [, launcher] of screens) {
    await launcher.press('Enter')
    await press('Escape')
    await press('Escape')
    await expect(launcher).toBeFocused()
    await expect(find('.shade')).toHaveCount(0)
  }
  await menu.press('Enter')
  await find('.menulist').getByRole('button', { name: 'Профиль', exact: true }).press('Enter')
  await expect(find('.modal-profile')).toBeVisible()
  await expect(dialog).toHaveCount(1)
  await close(menu)

  // A second click during the closing animation must never buy from the fading shop.
  const balance = await find('.purse').innerText()
  await find('.market').click()
  const food = find('.modal-shop [data-buy=food]')
  await food.hover()
  const price = await food.boundingBox()
  await find('.modal-shop .close').click()
  await page.mouse.click(price.x + price.width / 2, price.y + price.height / 2)
  await expect(find('.shade')).toHaveCount(0)
  await expect(find('.purse')).toHaveText(balance)

  // Changing the OS setting should stop current effects without closing the menu.
  await menu.press('Enter')
  await expect(toggle).toHaveAccessibleName(/\S/)
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(toggle).toBeDisabled()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await quiet()
  await page.reload()
  await ready(false)
  await menu.press('Enter')
  await expect(toggle).toBeDisabled()
  await quiet()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(toggle).toBeEnabled()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.press('Space')
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await quiet()
  await page.setViewportSize({ width: 375, height: 667 })
  await page.reload()
  await ready(false)
  await tour(false)
  await find('.market').tap()
  await box.tap()
  await expect(parcel.locator('h3')).toBeVisible()
  await expect(parcel.locator('.prize-stage')).toHaveCount(0)
  await expect(skip).toHaveCount(0)
  await quiet()
  await press('Escape')
  await expect(find('.purse')).toHaveText('5')

  // Reduced motion still permits starting a round and leaving it immediately.
  await find('.shortcut.games').tap()
  await find('.wg-choice').first().tap()
  await expect(find('.wg-memory')).toBeVisible()
  await quiet()
  await press('Escape')
  await expect(find('.wg-lobby')).toBeVisible()
  await expect(find('.wg-choice[data-kind=memory]')).toBeFocused()
  await quiet()
  await press('Escape')
  await expect(find('.shade')).toHaveCount(0)
  await menu.tap()
  await expect(toggle).toBeEnabled()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  // Returning from system reduce must preserve a deliberate in-game opt-out.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(toggle).toBeDisabled()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(toggle).toBeEnabled()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await quiet()
  await toggle.tap()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await ready(true)
  expect(issues).toEqual([])
  console.log(
    'Motion passed: entrances, animated and instant rewards, focus, cancellation, preferences and gameplay',
  )
} finally {
  await browser.close()
  await app.close()
}
