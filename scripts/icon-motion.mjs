import { once } from 'node:events'
import { chromium, expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'

const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const browser = await chromium.launch({ args: ['--disable-webgl', '--mute-audio'] })
const errors = []
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  let missing = false
  async function open(phone = false) {
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 768 },
      hasTouch: phone,
      isMobile: phone,
      reducedMotion: 'no-preference',
    })
    page.setDefaultTimeout(6000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (route) => {
      const asset = new URL(route.request().url())
      if (asset.origin !== url) return route.abort()
      if (!phone && asset.pathname === '/hud/motion/shop.webp') {
        missing = true
        return route.fulfill({ status: 404, body: '' })
      }
      return route.continue()
    })
    await page.addInitScript(() => localStorage.setItem('paradeMode', 'off'))
    await page.goto(url)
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
  const [pose, settle] = await icon('bag').evaluate((img) => {
    const style = getComputedStyle(img)
    const properties = style.transitionProperty.split(', ')
    const seconds = style.transitionDuration.split(', ').map(parseFloat)
    return ['--icon-frame', 'rotate'].map((k) => seconds[properties.indexOf(k)])
  })
  expect(pose).toBeGreaterThan(0)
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
  for (const name of ['food', 'heart-toy', 'chat', 'list']) await hover(name)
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
  for (const name of ['moon', 'sun', 'book', 'shield']) await hover(name)
  const toggle = page.locator('[data-motion-toggle]')
  async function quiet() {
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'off')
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
  await expect(forest).toHaveCSS('object-position', '0% 50%')
  await expect(phone.locator('[data-icon-press]')).toHaveCount(0)
  const home = phone.locator('.tree-tabs img[data-flip="my-tree"]')
  await phone.locator('.tree-tabs button').first().tap()
  await expect(phone.locator('.view')).toHaveAttribute('data-view', 'my')
  expect(await home.evaluate((img) => img.getAnimations().length)).toBe(0)
  await expect(home).toHaveCSS('object-position', '0% 50%')
  expect(errors).toEqual([])
  console.log(
    'Icon motion passed: timing, layers, coin, reversal, keyboard, fallback, settings and touch',
  )
} finally {
  await browser.close()
  await app.close()
}
