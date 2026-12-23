import { once } from 'node:events'
import { readdir, stat } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import sharp from 'sharp'
import { createGameServer } from '../server/app.mjs'

// Decode the complete strip before reading each row. This catches an
// accidental resize, a wrong crop, or a lossy second WebP encode.
for (const file of await readdir('dist/hud/motion')) {
  if (!file.endsWith('.webp')) continue
  const src = 'dist/hud/motion/' + file
  const dst = 'dist/hud/still/' + file
  const decode = (path) => sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const [sheet, pose] = await Promise.all([decode(src), decode(dst)])
  const size = sheet.info.height
  expect([pose.info.width, pose.info.height], file).toEqual([size, size])
  const last = file === 'games.webp' || file === 'gift.webp'
  for (let y = 0; y < size; y++) {
    let start = 4 * (y * sheet.info.width + (last ? size * 4 : 0))
    for (let i = y * size * 4, end = i + size * 4; i < end; i += 4, start += 4) {
      if (!sheet.data[start + 3] && !pose.data[i + 3]) continue
      if (sheet.data.readUInt32LE(start) !== pose.data.readUInt32LE(i))
        throw Error('Changed visible pixel in ' + file + ' on line ' + y)
    }
  }
  expect((await stat(dst)).size, file).toBeLessThan((await stat(src)).size)
}

const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const browser = await launchGraphics({ args: ['--disable-webgl', '--mute-audio'] })
const errors = []
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  let missing = false
  async function open(phone = false, still = false, setup) {
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 768 },
      hasTouch: phone,
      isMobile: phone,
      reducedMotion: still ? 'reduce' : 'no-preference',
    })
    page.setDefaultTimeout(6000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (route) => {
      const asset = new URL(route.request().url())
      if (asset.origin !== url) return route.abort()
      if (still && asset.pathname === '/hud/still/shop.webp')
        return route.fulfill({ status: 404, body: '' })
      if (!phone && asset.pathname === '/hud/motion/shop.webp') {
        missing = true
        return route.fulfill({ status: 404, body: '' })
      }
      return route.continue()
    })
    await page.addInitScript(() => localStorage.setItem('paradeMode', 'off'))
    if (setup) await setup(page)
    await page.goto(url, { waitUntil: setup ? 'domcontentloaded' : 'load' })
    await expect(page.locator('.avatar')).toBeVisible()
    await expect(page.locator('.offline')).toHaveCount(0)
    return page
  }
  // Sample the painted cell, including the return stroke. No assumptions
  // about the easing curve, number of refreshes or transition duration.
  async function watch(icon) {
    await icon.evaluate((img) => {
      window.poses = []
      function sample() {
        const x = getComputedStyle(img).objectPosition.split(' ')[0]
        if (x !== poses.at(-1)) poses.push(x)
        window.sampleId = requestAnimationFrame(sample)
      }
      sample()
    })
  }
  async function returned(page) {
    await page.waitForFunction(() => poses.length > 1 && poses.at(-1) === '0%')
    const frames = await page.evaluate(() => {
      cancelAnimationFrame(sampleId)
      return poses
    })
    expect(frames[0]).toBe('0%')
    expect(frames.at(-1)).toBe('0%')
    expect(frames.some((x) => ['25%', '50%', '75%'].includes(x))).toBe(true)
    expect(
      frames.every((x) => ['0%', '25%', '50%', '75%', '100%'].includes(x)),
      frames.join(' '),
    ).toBe(true)
  }
  const page = await open()
  const icon = (name) => page.locator('[data-flip="' + name + '"]:visible').first()
  const button = (name) =>
    page
      .locator('button')
      .filter({ has: icon(name) })
      .first()
  const full = (name) => expect(icon(name)).toHaveCSS('object-position', '100% 50%')
  // Check the browser's actual transition budget, independent of load on
  // the test runner. The continuous motion should outlast the last cell.
  const timings = (name) =>
    icon(name).evaluate((img) => {
      const style = getComputedStyle(img)
      const properties = style.transitionProperty.split(', ')
      const seconds = style.transitionDuration.split(', ').map(parseFloat)
      return ['--icon-frame', 'scale'].map((k) => seconds[properties.indexOf(k)])
    })
  const [pose, settle] = await timings('bag')
  expect(pose / 4).toBeGreaterThanOrEqual(1 / 30)
  expect(pose).toBeLessThanOrEqual(0.15)
  expect(settle).toBeGreaterThan(pose)
  async function hover(name) {
    await button(name).hover()
    await full(name)
    expect(
      await icon(name).evaluate(
        (img) =>
          img.naturalWidth === 5 * img.naturalHeight &&
          img.naturalHeight > 0 &&
          img.clientWidth === img.clientHeight,
      ),
      name,
    ).toBe(true)
  }
  // The actual lid and hat travel between poses. Both layers share one
  // decoded sheet and their movement must leave the click target in place.
  for (const name of ['games', 'gift']) {
    const art = icon(name)
    const part = art.locator('img').last()
    await expect(art.locator('img')).toHaveCount(2)
    await expect(art.locator('img').first()).toHaveCSS('object-position', '100% 50%')
    const origin = await part.evaluate((img) => getComputedStyle(img).translate)
    await expect(button(name)).toHaveCSS('transform', 'none')
    const hit = await button(name).boundingBox()
    await button(name).hover()
    await expect(part).toHaveCSS('translate', '0% 0%')
    expect(await button(name).boundingBox()).toEqual(hit)
    expect(
      await art.evaluate((el) => {
        const [base, lid] = el.querySelectorAll('img')
        return (
          base.currentSrc === lid.currentSrc &&
          base.naturalWidth === base.naturalHeight &&
          base.naturalHeight > 0 &&
          base.clientWidth === base.clientHeight &&
          lid.clientWidth === base.clientWidth &&
          getComputedStyle(lid).transitionProperty.includes('translate')
        )
      }),
    ).toBe(true)
    if (name === 'games') await expect(art).toHaveCSS('rotate', '4deg')
    await page.mouse.move(1, 1)
    await expect(part).toHaveCSS('translate', origin)
  }
  await watch(icon('bag'))
  await button('bag').hover()
  await page.waitForFunction(() => poses.length > 1)
  await page.mouse.move(1, 1)
  await returned(page)
  await expect(icon('bag')).toHaveCSS('rotate', '0deg')
  await hover('food')
  await hover('heart-toy')
  await expect(icon('heart-toy')).toHaveCSS('rotate', '8deg')
  await hover('chat')
  await expect(icon('chat')).toHaveCSS('rotate', '-7deg')
  for (const name of ['radio', 'list']) {
    await page.mouse.move(1, 1)
    expect(await timings(name)).toEqual([0.265, 0.215])
    await hover(name)
    expect(await timings(name)).toEqual([0.325, 0.39])
  }
  async function checkClose(selector) {
    const close = page.locator(selector)
    await close.hover()
    await expect(close.locator('img')).toHaveAttribute('src', '/hud/close.webp')
    await expect(close.locator('img')).not.toHaveAttribute('data-flip')
    await expect(close.locator('img')).toHaveCSS('opacity', '1')
  }
  await button('list').click()
  await checkClose('.music-close')
  await page.locator('.music-close').click()
  const coin = page.locator('.purse .coins img')
  await expect(coin).toHaveAttribute('src', '/hud/coin.webp')
  await coin.evaluate((img) => {
    window.coinAnimations = []
    img.addEventListener('animationstart', (e) => coinAnimations.push(e.animationName))
  })
  for (let i = 1; i <= 2; i++) {
    await page.locator('.purse').hover()
    await page.waitForFunction(
      (n) => coinAnimations.filter((name) => name === 'coin-roll').length === n,
      i,
    )
    await page.mouse.move(1, 1)
    await expect(coin).toHaveCSS('transform', 'none')
  }
  expect(await page.evaluate(() => coinAnimations)).toEqual(['coin-roll', 'coin-roll'])
  await button('games').press('Tab')
  await full('cup')
  await expect(icon('cup')).toHaveCSS('rotate', '4deg')
  await page.keyboard.press('Tab')
  await full('bag')
  await expect(icon('bag')).toHaveCSS('rotate', '4deg')
  await page.keyboard.press('Enter')
  await expect(page.locator('.modal-bag')).toBeVisible()
  await page.keyboard.press('Escape')

  const shop = page.locator('.market')
  await expect.poll(() => missing).toBe(true)
  await expect(shop.locator('img')).not.toHaveAttribute('data-flip')
  await shop.locator('img').evaluate((img) => img.decode())
  await expect(shop).toHaveAccessibleName(/\S/)
  await shop.click()
  await expect(page.locator('.modal-shop')).toBeVisible()
  const price = page.locator('.product .coins img').first()
  await expect(price).toHaveAttribute('src', '/hud/coin.webp')
  await price.hover()
  await expect(page.locator('.product > img[data-flip]').first()).toHaveCSS(
    'object-position',
    '100% 50%',
  )
  await expect(price).not.toHaveAttribute('data-flip')
  await page.keyboard.press('Escape')

  await button('menu').click()
  await checkClose('.modal-menu .close')
  for (const name of ['moon', 'sun', 'book', 'shield']) await hover(name)
  const [menuPose, menuSettle] = await timings('shield')
  expect(menuPose).toBeGreaterThan(pose)
  expect(menuPose).toBeLessThanOrEqual(pose * 1.25)
  expect(menuSettle).toBeGreaterThan(menuPose)
  await expect(icon('shield')).toHaveCSS('translate', '0px -5%')
  const banner = page.locator('.github-banner')
  await expect(banner).toHaveAccessibleName(/GitHub/)
  await expect(banner).toHaveAttribute('target', '_blank')
  const bounds = await banner.boundingBox()
  const mark = () =>
    banner.evaluate((el) => {
      const style = getComputedStyle(el, '::before')
      return [
        style.maskImage,
        style.width,
        style.height,
        style.transform,
        style.translate,
        style.opacity,
      ]
    })
  const restingMark = await mark()
  expect(restingMark[0]).toContain('mark-github-24.svg')
  const flake = banner.locator('.github-flake').first()
  const windows = banner.locator('.github-house')
  await expect(windows).toHaveCount(2)
  await expect(flake).toHaveCSS('animation-name', 'none')
  for (let i = 0; i < 2; i++) {
    await banner.hover()
    // The village fades its window masks independently of the link.
    const opacity = await banner.evaluate((el) =>
      el
        .getAnimations({ subtree: true })
        .filter((a) => !a.effect.target.closest('.github-scene'))
        .flatMap((a) => a.effect.getKeyframes().map((key) => Number(key.opacity ?? 1))),
    )
    expect(opacity.every((value) => value === 1)).toBe(true)
    await expect(flake).toHaveCSS('animation-name', 'github-snowfall')
    await expect(windows.last()).toHaveCSS('opacity', '0')
    expect(await mark()).toEqual(restingMark)
    await expect(banner.locator('svg')).toHaveCSS('opacity', '1')
    expect(await banner.boundingBox()).toEqual(bounds)
    await page.mouse.move(1, 1)
    await expect(flake).toHaveCSS('animation-name', 'none')
    await expect(windows.first()).toHaveCSS('opacity', '1')
  }
  await button('shield').press('Tab')
  await expect(banner).toBeFocused()
  await expect(flake).toHaveCSS('animation-name', 'github-snowfall')
  expect(await mark()).toEqual(restingMark)
  const [returnPose, returnSettle] = await timings('shield')
  expect(returnPose).toBe(menuPose)
  expect(returnSettle).toBeGreaterThan(returnPose)
  expect(returnSettle).toBeLessThan(menuSettle)
  const toggle = page.locator('[data-motion-toggle]')
  async function quiet() {
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'off')
    await banner.hover()
    await expect(flake).toHaveCSS('animation-name', 'none')
    expect(await mark()).toEqual(restingMark)
    await button('book').hover()
    await expect(icon('book')).toHaveCSS('object-position', '0% 50%')
    expect(await icon('book').evaluate((img) => img.getAnimations().length)).toBe(0)
  }
  await toggle.click()
  await quiet()
  await toggle.click()
  await hover('shield')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(toggle).toBeDisabled()
  await quiet()
  await page.close()

  const phone = await open(true)
  // Sample the real CSS transition rather than hoping that every refresh
  // reaches the test runner. A second touch must keep the same transition.
  const bag = phone.locator('.rail img[data-flip="bag"]')
  const tap = await bag.evaluate((img) => {
    const control = img.closest('button')
    const press = () =>
      control.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, pointerType: 'touch' }),
      )
    const strip = () => img.getAnimations().find((a) => a.transitionProperty === '--icon-frame')
    const idle = !strip()
    press()
    const animation = strip()
    animation.pause()
    const duration = animation.effect.getTiming().duration
    const frames = [0, 0.25, 0.5, 0.75, 0.98].map((progress) => {
      animation.currentTime = duration * progress
      if (progress === 0.5) press()
      return getComputedStyle(img).objectPosition.split(' ')[0]
    })
    const repeated = animation === strip()
    animation.finish()
    return { frames, repeated, idle }
  })
  expect(tap).toEqual({ frames: ['0%', '25%', '50%', '75%', '100%'], repeated: true, idle: true })
  await expect(bag).toHaveCSS('object-position', '0% 50%')
  await expect.poll(() => bag.evaluate((img) => img.getAnimations().length)).toBe(0)
  const lid = phone.locator('.hourly.ready .flip-parts img').last()
  await expect(lid).toHaveCSS('animation-name', 'gift-peek')
  await expect(lid).toHaveCSS('animation-duration', '15s')
  // Seek the real tap animation to avoid timing assumptions on slow devices.
  const playerTap = await phone.locator('.music-library').evaluate((el) => {
    for (let i = 0; i < 2; i++) {
      el.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, pointerType: 'touch' }),
      )
    }
    const img = el.querySelector('img')
    const clips = img.getAnimations().filter((a) => a.id === 'player-tap')
    const [clip] = clips
    clip.pause()
    const frames = Array.from({ length: 10 }, (_, i) => {
      clip.currentTime = Math.min(540, 30 + 60 * i)
      return getComputedStyle(img).objectPosition.split(' ')[0]
    })
    clip.finish()
    return { frames, duration: clip.effect.getTiming().duration, count: clips.length }
  })
  expect(playerTap).toEqual({
    count: 1,
    duration: 540,
    frames: ['0%', '25%', '50%', '75%', '100%', '100%', '75%', '50%', '25%', '0%'],
  })
  const forest = phone.locator('.tree-tabs img[data-flip="forest"]')
  await watch(forest)
  await phone.locator('.tree-tabs button').last().tap()
  await expect(phone.locator('.view')).toHaveAttribute('data-view', 'world')
  await returned(phone)
  await expect(forest).toHaveCSS('object-position', '0% 50%')
  await phone.locator('.tree-tabs button').last().tap()
  await phone.waitForFunction(() => document.querySelector('.tree-tabs [data-icon-press]'))
  await phone.emulateMedia({ reducedMotion: 'reduce' })
  await expect(phone.locator('html')).toHaveAttribute('data-motion', 'off')
  await expect(lid).toHaveCSS('animation-name', 'none')
  await expect(forest).toHaveCSS('object-position', '0% 50%')
  await expect(phone.locator('[data-icon-press]')).toHaveCount(0)
  const home = phone.locator('.tree-tabs img[data-flip="my-tree"]')
  await phone.locator('.tree-tabs button').first().tap()
  await expect(phone.locator('.view')).toHaveAttribute('data-view', 'my')
  expect(await home.evaluate((img) => img.getAnimations().length)).toBe(0)
  await expect(home).toHaveCSS('object-position', '0% 50%')
  await phone.close()

  const quietPage = await open(true, true)
  const pack = quietPage.locator('.rail img[data-flip="bag"]')
  await expect(pack).toHaveAttribute('src', '/hud/still/bag.webp')
  await expect(quietPage.locator('.market img[data-flip="shop"]')).toHaveAttribute(
    'src',
    '/hud/motion/shop.webp',
  )
  await quietPage.locator('.market img[data-flip="shop"]').evaluate((img) => img.decode())
  await expect(quietPage.locator('img[src^="/hud/motion/"]')).toHaveCount(1)
  let blocked = 0
  const missingSheet = '**/hud/motion/bag.webp'
  await quietPage.route(missingSheet, (request) => {
    blocked++
    return request.abort('internetdisconnected')
  })
  await quietPage.emulateMedia({ reducedMotion: 'no-preference' })
  await expect.poll(() => blocked).toBe(1)
  await expect(pack).toHaveAttribute('src', '/hud/still/bag.webp')
  await pack.evaluate((img) => img.decode())
  await quietPage.unroute(missingSheet)
  await quietPage.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(pack).toHaveAttribute('src', '/hud/motion/bag.webp')
  await pack.evaluate((img) => img.decode())
  expect(await pack.evaluate((img) => img.naturalWidth / img.naturalHeight)).toBe(5)
  await expect(quietPage.locator('.rail .flip-parts[data-flip="games"] img').first()).toHaveAttribute(
    'src',
    '/hud/still/games.webp',
  )
  await quietPage.emulateMedia({ reducedMotion: 'reduce' })
  await expect(quietPage.locator('html')).toHaveAttribute('data-motion', 'off')
  await expect(pack).toHaveAttribute('src', '/hud/motion/bag.webp')
  await expect(pack).toHaveCSS('object-position', '0% 50%')
  await quietPage.close()

  // Hold all icon files back, including the two-layer gift. A cold phone
  // can already be connected and ready to play before their first byte.
  let release
  const held = new Promise((resolve) => (release = resolve))
  let outage = true
  const slow = await open(true, false, async (p) => {
    await p.setViewportSize({ width: 320, height: 480 })
    await p.route('**/hud/**', async (route) => {
      const path = new URL(route.request().url()).pathname
      if (/^\/hud\/(motion\/|still\/|close\.webp)/.test(path)) await held
      if (outage && path.endsWith('/chat.webp')) return route.abort('internetdisconnected')
      return route.fallback()
    })
  })
  const controls = [
    '.square',
    '.music-toggle',
    '.music-library',
    '.avatar',
    '.market',
    '.chat-button',
    '.shortcut.games',
    '.shortcut.social',
    '.shortcut.bag',
    '.hourly',
    '.actions .emerald',
    '.actions .azure',
  ]
  try {
    await expect(slow.locator('.hourly .flip-parts img').last()).toHaveCSS('animation-name', 'none')
    for (const selector of controls) {
      const button = slow.locator(selector)
      const hint = button.locator('.icon-hint')
      await expect(hint).toBeVisible()
      await expect(hint).toHaveAttribute('aria-hidden', 'true')
      await expect(button).toHaveAccessibleName(/\S/)
    }
    await slow.locator('.square').tap()
    await expect(slow.locator('.modal-menu .close .icon-hint')).toBeVisible()
    await expect(slow.locator('.menu-preferences .switch .icon-hint:visible')).toHaveCount(2)
  } finally {
    release()
  }
  await expect(slow.locator('.modal-menu .close-icon')).toBeVisible()
  await slow.locator('.modal-menu .close').tap()
  const chat = slow.locator('.chat-button')
  await slow.waitForFunction(() => {
    const img = document.querySelector('.chat-button img[src="/hud/chat.webp"]')
    return img?.complete && !img.naturalWidth
  })
  await expect(chat.locator('.icon-hint')).toBeVisible()
  outage = false
  await slow.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(chat.locator('img[data-flip="chat"]')).toBeVisible()
  await expect(slow.locator('.icon-hint:visible')).toHaveCount(0)
  // A non-square cover box crops the first and last cells horizontally.
  for (const [width, height] of [
    [320, 480],
    [568, 320],
    [620, 455],
    [621, 455],
    [390, 844],
  ]) {
    await slow.setViewportSize({ width, height })
    const sizes = await slow
      .locator('.actions img[data-flip]')
      .evaluateAll((icons) =>
        icons.map((img) => img.clientWidth > 0 && img.clientHeight === img.clientWidth),
      )
    expect(sizes, width + '×' + height).toEqual([true, true])
  }
  await slow.close()
  expect(errors).toEqual([])
  console.log(
    'Icon motion passed: player, menu, close, GitHub, layers, coin, reversal, keyboard, fallback, settings and touch',
  )
} finally {
  await browser.close()
  await app.close()
}
