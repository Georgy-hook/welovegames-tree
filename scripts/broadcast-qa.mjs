// Load the real OBS page over HTTP, then reopen its exported file offline.
// Clipboard and downloads stay in this isolated browser.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, rmdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'

const game = createGameServer({ dbPath: ':memory:', twitch: () => false })
game.server.listen(0, '127.0.0.1')
await once(game.server, 'listening')
const host = 'http://127.0.0.1:' + game.server.address().port
const source = host + '/broadcast.html'
const errors = []
const requests = []
let folder, browser
async function open(url, width, height, denyClipboard = false) {
  const page = await browser.newPage({
    viewport: { width, height },
    hasTouch: true,
    isMobile: width < 800,
    reducedMotion: 'no-preference',
    acceptDownloads: true,
  })
  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('websocket', () => errors.push('The overlay must not join the multiplayer room'))
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.protocol === 'file:') return route.continue()
    if (url.origin === host && url.pathname === '/broadcast.html') return route.continue()
    requests.push(url.pathname)
    return route.abort()
  })
  await page.addInitScript((deny) => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async writeText(text) {
          if (deny) throw new DOMException('Denied', 'NotAllowedError')
          window.copiedURL = text
        },
      },
    })
  }, denyClipboard)
  await page.goto(url)
  await page.locator('main button.ready').waitFor()
  await expect(page.locator('main img')).toHaveCount(16)
  await page.locator('main img').evaluateAll((nodes) => Promise.all(nodes.map((el) => el.decode())))
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  return page
}

try {
  await mkdir('work', { recursive: true })
  folder = await mkdtemp(join('work', 'broadcast-'))
  browser = await launchGraphics()
  for (const [width, height, lang] of [
    [1440, 900, 'en'],
    [320, 480, 'ru'],
    [667, 375, 'en'],
    [280, 410, 'en'],
  ]) {
    const manual = width < 500
    const page = await open(source + '?lang=' + lang + '&preview=1#layers', width, height, manual)
    const get = (selector) => page.locator(selector)
    await expect(get('html')).toHaveAttribute('lang', lang)
    await expect(get('aside')).toBeVisible()
    await expect(get('#bank input:checked')).toHaveCount(16)
    await expect(get('h1')).toHaveText(lang === 'en' ? 'Layers' : 'Слои')
    await get('[data-preset=tree]').click()
    await expect(get('main img:visible')).toHaveCount(1)
    await get('#bank input[value="15"]').check()
    await get('#mode').selectOption('ambient')
    await get('#copy').click()
    await expect(get('#status')).not.toBeEmpty()
    const link = manual
      ? await get('#address').inputValue()
      : await page.evaluate(() => window.copiedURL)
    assert.equal(link, source + '?lang=' + lang + '#v1-8004-ambient')
    if (manual) {
      await expect(get('#address')).toBeFocused()
      assert.equal(
        await get('#address').evaluate((el) => el.selectionEnd - el.selectionStart),
        link.length,
      )
    }
    assert(await get('aside').evaluate((panel) => panel.scrollWidth <= panel.clientWidth + 1))
    if (width === 1440) {
      const live = await open(link, 1920, 1080)
      await expect(live.locator('aside')).toBeHidden()
      await expect(live.locator('main img:visible')).toHaveCount(2)
      await expect(live.locator('.mark')).toBeVisible()
      await expect(live.locator('main button')).toHaveClass(/ambient/)
      const size = await live.locator('main').boundingBox()
      assert.equal(size.width, 1920)
      assert.equal(size.height, 1080)
      await live.close()
      const save = page.waitForEvent('download')
      await get('#save').click()
      const file = await save
      const path = join(folder, 'obs.html')
      await file.saveAs(path)
      // The settings pane must not serialize a duplicate set of thumbnails.
      assert((await stat(path)).size < (await stat('dist/broadcast.html')).size + 5120)
      const local = await open(pathToFileURL(path).href, 1920, 1080)
      await expect(local.locator('aside')).toBeHidden()
      await expect(local.locator('main img:visible')).toHaveCount(2)
      await expect(local.locator('html')).toHaveAttribute('lang', 'en')
      await local.keyboard.press('l')
      await expect(local.locator('#bank input:checked')).toHaveCount(2)
      await expect(local.locator('#mode')).toHaveValue('ambient')
      await expect(local.locator('#share')).toBeHidden()
      await local.close()
    }
    await get('[data-preset=all]').click()
    await expect(get('#address')).toBeHidden()
    await expect(get('#status')).toBeEmpty()
    await get('#mode').selectOption('still')
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0)
    await get('#close').click()
    await expect(page).toHaveURL(source + '?lang=' + lang + '#v1-ffff-still')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.reload()
    await get('main button.ready').waitFor()
    await expect(get('aside')).toBeHidden()
    await expect(get('main img:visible')).toHaveCount(16)
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0)
    await page.keyboard.press('r')
    await expect(get('main button')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Space')
    await expect(get('main button')).toHaveAttribute('aria-pressed', 'false')
    await page.close()
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [])
  console.log(
    'Verified 16-layer banner, editor, RU/EN, reduced motion, link, manual copy and offline OBS export',
  )
} finally {
  await browser?.close()
  await game.close()
  if (folder) {
    await rm(join(folder, 'obs.html'), { force: true })
    await rmdir(folder)
  }
}
