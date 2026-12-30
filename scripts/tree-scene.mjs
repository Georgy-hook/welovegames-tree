// Run against a Vite build in ./dist. Browser and server share no production data.
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { once } from 'node:events'
import { createGameServer } from '../server/app.mjs'
import { pinchTree } from './camera-gestures.mjs'
import { probeTree } from './tree-probe.mjs'
import { seatY } from '../src/tree/mounts.js'

const browser = await launchGraphics()
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const { store } = app
const portrait = { width: 390, height: 844 }
const landscape = { width: 844, height: 390 }
const errors = []

try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const page = await browser.newPage({
    viewport: portrait,
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(6000)
  await page.addInitScript(probeTree)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
  )
  const find = (selector) => page.locator(selector)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const press = (key) => page.keyboard.press(key)
  const view = find('.view')
  const plant = find('.plant')
  const toy = find('.view .hanging')
  const branch = find('.place')
  const { id, token } = store.login().result
  store.act(id, { type: 'buy', key: 'food' })
  await page.context().addCookies([{ name: 'wlgtree', value: token, url }])
  const placed = () => store.me(id).items.filter((i) => i.x != null)

  // Measure the rendered ornament even when only part of the tree is on screen.
  async function position() {
    return toy.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const tree = el.closest('.plant').getBoundingClientRect()
      return {
        x: (r.x + r.width / 2 - tree.x) / tree.width,
        y: (r.y + r.height / 2 - tree.y) / tree.height,
      }
    })
  }
  async function expectPoint(point) {
    await expect
      .poll(async () => {
        const { x, y } = await position()
        return Math.hypot(x - point.x, y - point.y)
      })
      .toBeLessThan(0.005)
  }
  async function fullTree(key) {
    await expect(view).toHaveAttribute('data-view', key)
    await expect(view).not.toHaveAttribute('data-detail')
    await expect(view).not.toHaveAttribute('data-page')
    await expect(find('.camera, .tree-pan, .tinsel-quick')).toHaveCount(0)
    await expect(plant).toBeInViewport({ ratio: 0.99 })
  }

  await page.goto(url)
  await fullTree('my')
  const cap = view.locator('.winter-star')
  const presents = view.locator('button[data-present]')
  async function checkSmallGifts() {
    // At this height the gap between box centres is smaller than the
    // extra touch padding. Each visible centre must rock its own parcel.
    const previous = page.viewportSize()
    await page.setViewportSize({ width: 456, height: 320 })
    for (const gift of await presents.all()) {
      await gift.tap()
      await expect(gift).toHaveAttribute('data-rocking', '')
    }
    await expect(view.locator('[data-rocking]')).toHaveCount(0)
    await page.setViewportSize(previous)
  }
  await expect(view.locator('.winter-fir')).toHaveAttribute('data-presents', 'solid')
  await expect(presents).toHaveCount(0)
  await expect(view.locator('.present-shadows,.present-powder')).toHaveCount(0)
  await expect(cap).toHaveAttribute('data-solid', 'gold')
  await expect(cap.locator('.topper-art')).toBeHidden()
  await expect(cap).toHaveAttribute('aria-expanded', 'false')
  await cap.tap()
  await expect(cap).toHaveAttribute('aria-expanded', 'true')
  await press('ArrowRight')
  await expect(cap).toHaveAttribute('data-top', 'ice')
  await expect(cap).toHaveAttribute('data-solid', 'ice')
  await press('Escape')
  await expect(cap).toHaveAttribute('data-top', 'gold')
  await expect(cap).toBeFocused()
  const snow = find('.fir-snow input')
  await find('.growth').tap()
  await expect(find('.fir-goal progress')).toHaveAttribute('max', '40')
  await expect(find('.fir-portrait .winter-star')).toHaveAttribute('data-solid', 'gold')
  await expect(find('.fir-portrait .winter-fir')).toHaveAttribute('data-presents', 'solid')
  await expect(snow).toHaveValue('62')
  for (const height of [150, 220, 440, 880, 1760]) {
    await button('Следующая стадия').tap()
    await expect(find('.fir-stage strong')).toContainText(String(height))
  }
  await expect(button('Следующая стадия')).toBeDisabled()
  await expect(find('.fir-goal progress')).toHaveAttribute('value', '0')
  await button('Вернуться к текущей высоте').tap()
  await expect(find('.fir-stage strong')).toContainText('110')
  expect(store.me(id).height).toBe(110)
  await snow.press('End')
  await expect(snow).toHaveValue('100')
  await snow.press('Home')
  await expect(snow).toHaveValue('0')
  await press('Escape')
  const initial = await plant.boundingBox()
  const horn = find('.gramophone')
  await expect(horn).toBeEnabled()
  const village = find('.game > .village')
  await expect(village).toBeVisible()
  const overview = await village.boundingBox()
  async function checkGround() {
    const tree = await plant.boundingBox()
    const base = await plant.locator('.ground').boundingBox()
    expect(base.y + base.height).toBeCloseTo(tree.y + tree.height, 0)
    expect(base.x + base.width / 2).toBeCloseTo(tree.x + tree.width / 2, 0)
    const scene = await village.boundingBox()
    // Tilting towards the star must not expose the flat colour behind the panorama.
    expect(scene.x).toBeLessThanOrEqual(0.5)
    expect(scene.y).toBeLessThanOrEqual(0.5)
    expect(scene.x + scene.width).toBeGreaterThanOrEqual(portrait.width - 0.5)
    expect(scene.y + scene.height).toBeGreaterThanOrEqual(portrait.height - 0.5)
    // An off-screen horn must not take keyboard focus away from the tree.
    const button = await horn.boundingBox()
    if (button && (button.x + button.width <= 0 || button.y >= portrait.height))
      await expect(horn).toBeDisabled()
    return scene
  }
  await find('.hourly').tap()
  await button('Повесить на ёлку').tap()
  await expect(horn).toBeDisabled()
  await expect(presents).toHaveCount(0)
  await find('.shape-toggle').tap()
  await expect(find('.shape-picker button')).toHaveCount(7)
  await press('Escape')
  await expect(find('.shape-toggle')).toBeFocused()
  await find('.shape-toggle').tap()
  await branch.tap()
  await expect(find('.shape-picker')).toHaveCount(0)
  await expect(branch).toBeFocused()
  expect(placed()).toHaveLength(0)
  await find('.shape-toggle').tap()
  await find('.shape-picker [data-shape=round]').tap()
  await expect(toy).toHaveAttribute('data-solid', 'round')
  const beforePinch = await position()
  await pinchTree(page)
  await expectPoint(beforePinch)
  expect(placed()).toHaveLength(0)
  await expect(branch).toBeFocused()
  await expect.poll(async () => (await plant.boundingBox()).height).toBeGreaterThan(initial.height)
  await press('Home')
  await expect(toy).toBeInViewport({ ratio: 0.99 })
  const top = await position()
  expect(top.y).toBeLessThan(0.3)
  await press('PageDown')
  await expect(toy).toBeInViewport({ ratio: 0.99 })
  expect((await position()).y).toBeGreaterThan(top.y)
  await press('PageUp')
  await expect(find('.winter-star')).toBeInViewport()
  await press('End')
  await press('ArrowLeft')
  await expect(toy).toBeInViewport({ ratio: 0.99 })
  const preview = await position()
  expect(preview.y).toBeGreaterThan(0.7)
  expect(preview.x).toBeLessThan(0.5)
  await press('Enter')
  await expect(branch).toHaveCount(0)
  await expect(toy).toBeFocused()
  await expect(toy).toHaveAttribute('data-shape', 'round')
  await expect(toy).toHaveAttribute('data-solid', 'round')
  await expect(toy.locator('.bauble-glass')).toBeHidden()
  await expect(toy).toHaveAttribute('data-projected')
  await expectPoint(preview)
  await expect
    .poll(() => toy.locator('.bauble-glass').evaluate((img) => img.naturalWidth))
    .toBeGreaterThan(0)
  expect(placed()).toHaveLength(1)
  const [saved] = placed()
  expect(saved).toMatchObject({ shape: 'round', placedHeight: 110 })
  expect(saved.x).toBeCloseTo(preview.x, 2)
  expect(saved.y).toBeCloseTo(preview.y, 2)

  await toy.tap()
  await button('Перевесить').tap()
  await expect(branch).toBeFocused()
  await find('.shape-toggle').tap()
  await expect(find('.shape-picker [data-shape=round]')).toBeFocused()
  await press('ArrowRight')
  await expect(find('.shape-picker [data-shape=drop]')).toBeFocused()
  await press('Enter')
  await expect(branch).toBeFocused()
  await press('Home')
  await press('Escape')
  await expect(branch).toHaveCount(0)
  await expectPoint(preview)
  await expect(toy).toBeFocused()
  await expect(toy).toBeInViewport()
  await expect(toy).toHaveAttribute('data-shape', 'round')
  expect(placed()).toEqual([saved])

  const center = await plant.boundingBox()
  expect(center.width / center.height).toBeCloseTo(0.8, 2)
  const zoomed = await checkGround()
  expect(zoomed.width).toBeGreaterThan(overview.width + 1)
  expect(zoomed.width / overview.width).toBeCloseTo(center.width / initial.width, 2)
  await view.focus()
  await expect(view).toBeFocused()
  await press('ArrowRight')
  await expect.poll(async () => (await plant.boundingBox()).x).toBeLessThan(center.x - 10)
  await expect.poll(async () => (await village.boundingBox()).x).toBeLessThan(zoomed.x - 1)
  await checkGround()
  await press('ArrowLeft')
  await expect.poll(async () => (await plant.boundingBox()).x).toBeCloseTo(center.x, 0)
  // Bare needles pan the close-up. Dragging a personal ornament now
  // moves it instead (covered by fir-interactions.mjs).
  const touch = await page.context().newCDPSession(page)
  const target = await plant.evaluate((root) => {
    const box = root.parentElement.getBoundingClientRect()
    const buttons = Array.from(root.querySelectorAll('button'), (el) => el.getBoundingClientRect())
    for (let dy = 0.65; dy > 0.25; dy -= 0.08)
      for (let dx = 0.35; dx < 0.66; dx += 0.06) {
        const x = box.left + dx * box.width,
          y = box.top + dy * box.height
        if (
          document.elementFromPoint(x, y) === root &&
          !buttons.some((b) => Math.hypot(x - b.x - b.width / 2, y - b.y - b.height / 2) < 30)
        )
          return { x, y }
      }
    throw Error('Cannot reach a bare branch')
  })
  const swipe = (type, dx = 0) =>
    touch.send('Input.dispatchTouchEvent', {
      type,
      touchPoints:
        type === 'touchEnd'
          ? []
          : [
              {
                x: target.x + dx,
                y: target.y,
              },
            ],
    })
  try {
    await swipe('touchStart')
    await swipe('touchMove', 24)
    await swipe('touchMove', 76)
    await swipe('touchEnd')
  } finally {
    await touch.detach()
  }
  await expect.poll(async () => (await plant.boundingBox()).x).toBeGreaterThan(center.x + 10)
  await expect(find('.modal-bag')).toHaveCount(0)
  await expectPoint(preview)

  const beforeDrag = await plant.boundingBox()
  await page.mouse.move(target.x + 76, target.y)
  await page.mouse.down()
  await page.mouse.move(target.x, target.y, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => (await plant.boundingBox()).x).toBeLessThan(beforeDrag.x - 10)
  await expectPoint(preview)
  expect(placed()).toEqual([saved])

  await view.press('PageUp')
  await expect(view).toHaveAttribute('data-page', '1')
  await expect(find('.winter-star')).toBeInViewport()
  await expect.poll(async () => (await village.boundingBox()).y).toBeGreaterThan(zoomed.y + 1)
  await checkGround()
  await press('ArrowDown')
  const intermediate = Number(await view.getAttribute('data-page'))
  expect(intermediate).toBeGreaterThan(0)
  expect(intermediate).toBeLessThan(1)
  await press('PageDown')
  await expect(view).toHaveAttribute('data-page', '0')
  await press('PageUp')
  await expect(view).toHaveAttribute('data-page', '1')
  await press('-')
  await expect.poll(async () => (await plant.boundingBox()).height).toBeLessThan(center.height)
  await expect(view).toHaveAttribute('data-detail')
  await view.press('0')
  await fullTree('my')
  await expect.poll(() => village.boundingBox()).toEqual(overview)
  await expect(horn).toBeEnabled()
  await checkGround()
  await toy.tap()
  await button('Перевесить').tap()
  await page.setViewportSize({ width: 320, height: 990 })
  for (let i = 0; i < 9; i++) await branch.press('+')
  await expect(view).toHaveAttribute('data-detail')
  await expect(branch).toBeFocused()
  // Auto-pan can move the tree underneath a stationary pointer. Releasing
  // must commit the preview, not re-project the screen point after the pan.
  const frame = await view.boundingBox()
  const beforeHover = await plant.boundingBox()
  await page.mouse.move(frame.x + frame.width - 10, frame.y + frame.height * 0.78)
  expect(await plant.boundingBox()).toEqual(beforeHover)
  await page.mouse.down()
  const edge = await position()
  await page.mouse.up()
  await expect(branch).toHaveCount(0)
  await expectPoint(edge)
  await view.press('0')
  await fullTree('my')
  await toy.tap()
  await button('Перевесить').tap()
  await expect(branch).toBeFocused()
  await page.setViewportSize(landscape)
  await expect(toy).toBeInViewport({ ratio: 0.99 })
  const box = await plant.boundingBox()
  await page.touchscreen.tap(box.x + box.width * 0.56, box.y + box.height * 0.53)
  await expect(branch).toHaveCount(0)
  const [moved] = placed()
  expect(moved.id).toBe(saved.id)
  expect(moved.x).toBeCloseTo(0.56, 1)
  expect(moved.y).toBeCloseTo(0.53, 1)
  await expectPoint(moved)
  await page.reload()
  await fullTree('my')
  await expect(toy).toHaveAttribute('data-shape', 'round')
  await expectPoint(moved)
  await toy.tap()
  await button('Копия для общей ёлки').tap()
  await expect.poll(() => store.world().items.length).toBe(1)
  await press('Escape')
  await view.press('+')
  await expect(view).toHaveAttribute('data-detail')
  await button('Общая').tap()
  await fullTree('world')
  await expect(cap.locator('img.topper-art')).toHaveAttribute('src', '/art/top-community.webp')
  await expect(cap).toHaveAttribute('data-top', 'community')
  await expect(cap).toHaveAttribute('data-solid', 'community')
  await expect(toy).toHaveAttribute('data-solid', 'round')
  await expect(view.locator('canvas')).toHaveCount(1)
  await expect(toy).toHaveAttribute('data-shape', 'round')
  await expect(find('button.replace-star')).toHaveCount(0)
  await expect(find('button.hanging')).toHaveCount(1)
  await toy.tap()
  await expect(find('.modal-ornament .look-name')).toContainText(store.me(id).name)
  await press('Escape')
  await expect(toy).toBeFocused()
  await view.press('+')
  await expect(view).toHaveAttribute('data-detail')
  await button('Моя ёлка').tap()
  await fullTree('my')
  await expectPoint(moved)
  await expect(find('.growth')).toContainText('Саженец')
  for (const height of [120, 130, 140, 150]) {
    await find('.actions .emerald').tap()
    await expect(find('.growth')).toContainText(String(height))
  }
  await expect(find('.growth')).toContainText('Молодая')
  await expect(presents).toHaveCount(1)
  // With reduced motion a parcel can still be tapped, including by keyboard.
  await expect(presents.first()).toHaveAccessibleName('Постучать по подарку')
  await expect(presents.first()).toBeVisible()
  await presents.first().focus()
  await expect(presents.first()).toBeFocused()
  await press('Enter')
  await expect(view.locator('[data-rocking]')).toHaveCount(0)
  await toy.evaluate((el) =>
    Promise.allSettled(
      el
        .getAnimations()
        .filter((a) => a instanceof CSSTransition)
        .map((a) => a.finished),
    ),
  )
  const grown = await position()
  await page.reload()
  await expect(find('.growth')).toContainText('150')
  await expectPoint(grown)
  expect(placed()).toEqual([{ ...moved, shared: true }])
  await find('.growth').tap()
  await expect(find('.fir-goal progress')).toHaveAttribute('max', '70')
  await expect(find('.fir-portrait .fir-sample')).toHaveAttribute('data-solid', 'round')
  await expect(snow).toHaveValue('0')
  await press('Escape')

  // An old guest save without shape metadata on a full-grown tree.
  const guest = store.login().result.id
  store.act(guest, { type: 'profile', name: 'Снежинка' })
  store.reward(guest, 5000)
  for (let h = 110; h < 1760; h += 10) {
    store.act(guest, { type: 'buy', key: 'food' })
    store.act(guest, { type: 'feed' })
  }
  store.act(guest, { type: 'place', id: store.me(guest).items[0].id, x: 0.5, y: 0.55 })
  await page.setViewportSize(portrait)
  await page.goto(url + '/?tree=' + guest)
  await fullTree(guest)
  await expect(find('.growth')).toContainText('Снежинка')
  await expect(presents).toHaveCount(5)
  await expect(toy).toBeInViewport()
  await expect(find('button.replace-star')).toHaveCount(0)
  await expect(find('button.hanging')).toHaveCount(1)
  await expect(find('button.hanging')).not.toHaveAttribute('aria-keyshortcuts', /F2/)
  await view.press('+')
  await expect(view).toHaveAttribute('data-detail')
  await page.setViewportSize({ width: 320, height: 480 })
  await view.press('0')
  await fullTree(guest)
  await find('.growth').tap()
  await expect(find('.fir-stats h3')).toHaveText('До небес')
  await expect(find('.fir-goal progress')).toHaveCount(0)
  await expect(snow).toHaveValue('0')
  await find('.fir-snow button').tap()
  await expect(snow).toHaveValue('62')
  await press('Escape')
  await view.press('+')
  await expect(view).toHaveAttribute('data-detail')
  await button('К себе').tap()
  await fullTree('my')
  await expectPoint(grown)
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto(url + '/?stream=1')
  await fullTree('world')
  await button('Моя ёлка').tap()
  await fullTree('my')
  await page.reload()
  await fullTree('my')
  await expectPoint(grown)
  // A real pointer enters the suspended glass. With motion reduction it must stay still.
  const pendant = toy.locator('.bauble')
  const moving = () => pendant.evaluate((el) => el.getAnimations().length)
  await toy.hover()
  expect(await moving()).toBe(0)
  await page.mouse.move(1, 1)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  // Wait for the media query event to reach React before dispatching pointerenter.
  await expect(find('html')).toHaveAttribute('data-motion', 'on')
  // Verify the actual WebGL angles. A tap should move the selected box
  // and its supporting sprays, settle completely and leave rewards alone.
  const beforeGifts = store.me(id).giftAt
  await presents.first().tap()
  await expect(presents.first()).toHaveAttribute('data-rocking', '')
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.firFrames.parcelRoll.some(([l, c, r]) => Math.abs(l) > 0.02 && c === 0 && r === 0),
      ),
    )
    .toBe(true)
  await expect(view.locator('[data-rocking]')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.firFrames.parcelRoll.at(-1))).toEqual([0, 0, 0])
  await checkSmallGifts()
  expect(store.me(id).giftAt).toBe(beforeGifts)
  await cap.click()
  await page.evaluate(() => (window.firFrames.socket.length = 0))
  await press('ArrowRight')
  await expect(cap).toHaveAttribute('data-solid', 'ice')
  await expect.poll(() => page.evaluate(() => window.firFrames.socket.at(-1)?.[1])).toBeCloseTo(seatY, 3)
  expect(
    await page.evaluate(() => Math.max(...window.firFrames.socket.map((p) => p[1]))),
  ).toBeGreaterThan(88)
  await press('Escape')
  await expect(cap).toHaveAttribute('data-solid', 'gold')
  await toy.hover()
  await expect.poll(moving).toBeGreaterThan(0)
  await expect.poll(moving).toBe(0)
  const canvas = find('.view .winter-fir canvas')
  await expect(canvas).toBeVisible()
  await canvas.evaluate((el) => el.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
  await expect(find('.view .winter-trunk')).toBeVisible()
  await expect(view.locator('.still-present img')).toHaveCount(1)
  await presents.first().focus()
  await press('Enter')
  await expect(presents.first()).toHaveAttribute('data-rocking', '')
  await expect(view.locator('[data-rocking]')).toHaveCount(0)
  await checkSmallGifts()
  await expect(toy).not.toHaveAttribute('data-solid')
  await expect(toy.locator('.bauble-glass')).toBeVisible()
  await expect(cap.locator('.topper-art')).toBeVisible()
  await expectPoint(grown)
  await expect(toy).toHaveAttribute('data-shape', 'round')
  expect(errors).toEqual([])
  // Missing optional models must keep both the WebGL pine and the controls.
  // Cache-busted glass also carries a query string. Match the model path, not its revision.
  await page.route(
    (url) => /^\/tree\/[^/]+\.glb$/.test(url.pathname),
    (r) => r.abort(),
  )
  await page.reload()
  await fullTree('my')
  await expect(canvas).toBeVisible()
  await expect(cap.locator('.topper-art')).toBeVisible()
  await expect(view.locator('.winter-fir')).toHaveAttribute('data-presents', 'still')
  await expect
    .poll(() =>
      view
        .locator('.still-present img')
        .evaluateAll((images) => images.filter((img) => img.naturalWidth === 768).length),
    )
    .toBe(1)
  await expect(toy.locator('.bauble-glass')).toBeVisible()
  await cap.click()
  await expect(cap).toHaveAttribute('aria-expanded', 'true')
  await press('Escape')
  await toy.click()
  await expect(button('Перевесить')).toBeVisible()
  expect(errors).toEqual([])
  console.log(
    'Tree scene passed: 3D seating, keyboard, touch, growth, zoom, sharing, guest and fallbacks',
  )
} finally {
  await browser.close()
  await app.close()
}
