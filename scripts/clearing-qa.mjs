// Run against dist with a fresh guest for each viewport. No real accounts,
// external requests or screenshots. The optional --en uses the English UI.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { clearingStatus } from '../shared/clearing.mjs'
import { createGameServer } from '../server/app.mjs'
import { launchGraphics } from './graphics-browser.mjs'

const game = createGameServer({
  dbPath: ':memory:',
  extras: [],
  twitch: () => false,
  percent: () => 99,
  mutagenRoll: () => 99,
})
const faults = []
const lang = process.argv.includes('--en') ? 'en' : 'ru'

async function exercise(browser, url, width, height) {
  const mobile = width < 700
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: mobile,
    isMobile: mobile,
    reducedMotion: mobile ? 'reduce' : 'no-preference',
  })
  const page = await context.newPage()
  const q = (selector) => page.locator(selector)
  const press = (selector) => (mobile ? q(selector).tap() : q(selector).click())
  const panel = q('.modal-lantern .dialog')
  const fir = q('.view[data-view=my] .winter-fir')
  const ice = '[data-lantern-choice=ice]'
  const compare = '[data-light-compare]'
  const preview = async (key) => {
    await expect(
      q('.fir-portrait[data-lights=' + key + '] .winter-fir[data-lights=' + key + ']'),
    ).toBeVisible()
    await expect(q('[data-light-option=' + key + ']')).toHaveAttribute('aria-pressed', 'true')
  }
  async function shelf() {
    await expect(panel.locator('.lamp-slots [data-full]')).toHaveCount(1)
    await expect(panel.locator('.lamp-slots img')).toHaveCount(2)
    await expect(panel.locator(ice)).toHaveAttribute('aria-pressed', 'true')
    await expect(panel.locator('.lamp-outcome strong')).toHaveText(
      lang === 'ru' ? 'Осталась 1 искра' : '1 more spark',
    )
    for (const [w, h] of mobile
      ? [
          [320, 568],
          [568, 320],
          [width, height],
        ]
      : [
          [1024, 728],
          [width, height],
        ]) {
      await page.setViewportSize({ width: w, height: h })
      await expect(panel.locator('[data-find-sparks]')).toBeInViewport({ ratio: 0.99 })
      await expect
        .poll(
          () =>
            panel.evaluate((dialog) => {
              const heading = dialog.querySelector('h2').getBoundingClientRect()
              const row = dialog.querySelector('.lamplight-row')
              const cuts = []
              if (dialog.scrollWidth > dialog.clientWidth + 1) cuts.push('scroll')
              const art = getComputedStyle(row).backgroundImage
              if (!art.includes('showcase.webp')) cuts.push('backdrop')
              for (const img of row.querySelectorAll('.lamp-glass img')) {
                if (!img.complete || !img.naturalWidth) cuts.push('image')
                const rect = img.getBoundingClientRect()
                // The transparent square around the lantern extends beyond its pane.
                // The visible glass is within the central 68% of the square.
                const side = Math.min(rect.height, rect.width)
                if (side * 0.68 > img.parentElement.clientWidth + 1) cuts.push('glass')
                if (
                  rect.bottom - side * 0.954 < heading.bottom &&
                  rect.left < heading.right &&
                  rect.right > heading.left
                )
                  cuts.push('heading')
              }
              for (const tag of dialog.querySelectorAll(
                '.lamp-caption, .lamp-outcome, .lamp-actions button',
              )) {
                if (tag.scrollWidth > tag.clientWidth + 1) cuts.push(tag.className)
              }
              return cuts
            }),
          { message: 'Lantern display ' + lang + ' ' + w + '×' + h },
        )
        .toEqual([])
    }
  }
  async function partial() {
    await expect(panel.locator('[data-lantern-progress]')).toHaveText('1/2')
    await expect(panel.locator('[data-sparks]')).toHaveText('0')
    await expect(panel.locator('[data-find-sparks]')).toBeVisible()
  }
  async function ready() {
    await expect(fir).toHaveAttribute('data-presents', 'solid', { timeout: 12500 })
    await expect(q('.offline')).toBeHidden()
    const lamps = q('.clearing-post')
    await expect(lamps.locator('img[data-snow-ready]')).toHaveCount(3)
    await expect(lamps.locator('.snow-rim:visible')).toHaveCount(3)
    for (const lamp of await lamps.all()) {
      // The brass plinth, not the transparent square of the artwork, must
      // meet the ridge. Measure again when the new palette has loaded.
      const offset = await lamp.evaluate((el) => {
        const image = el.querySelector('img').getBoundingClientRect()
        const bank = el.querySelector('.snow-rim').getBoundingClientRect()
        const base = el.querySelector('.snow-contact').getBoundingClientRect()
        const foot = (base.y + base.height / 2 - image.y) / image.height
        const rise = (base.y + base.height / 2 - bank.y - bank.height / 2) / image.height
        return { foot, rise }
      })
      // In each 224px cutout the metal ends 15px above the painted frost.
      const bottom = { berry: 205, ice: 203, aurora: 204 }[await lamp.getAttribute('data-lantern')]
      expect(Math.abs(bottom - offset.foot * 224 - 15)).toBeLessThan(0.25)
      expect(offset.rise).toBeGreaterThan(0.015)
      expect(offset.rise).toBeLessThan(0.05)
    }
  }
  async function inspectIce() {
    await press('[data-clearing-open]')
    await expect(panel).toBeVisible()
    await press(ice)
  }

  page.setDefaultTimeout(7500)
  page.on('pageerror', (err) => faults.push(width + 'px ' + err.message))
  page.on('response', (res) => {
    const target = new URL(res.url())
    if (
      target.origin === url &&
      res.status() >= 400 &&
      /^\/(?:assets|clearing|api)\//.test(target.pathname)
    )
      faults.push(width + 'px ' + target.pathname + ' ' + res.status())
  })
  await context.route('**/*', (r) =>
    new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
  )
  await page.addInitScript(
    ({ lang, mobile }) => {
      if (window !== top) return
      localStorage.setItem('lang', lang)
      localStorage.setItem('paradeMode', 'off')
      localStorage.setItem('valley-time', mobile ? 'manual:720' : 'manual:0')
    },
    { lang, mobile },
  )

  try {
    await page.goto(url)
    await ready()
    const token = (await context.cookies(url)).find((c) => c.name === 'wlgtree')?.value
    const id = game.store.session(token)
    const me = () => game.store.me(id)
    const { coins, food } = me()
    expect(me().height).toBe(110)
    await press('[data-duck-skip]')
    await expect(q('[data-duck-tip]')).toBeHidden()
    await expect(q('.growth-until')).toBeVisible()
    await expect(q('.growth-until')).toContainText('40')
    await expect(fir).toHaveAttribute('data-lights', 'honey')

    await press('.actions .emerald')
    const mark = q('.growth-mark[data-side][data-from="110"][data-to="120"]')
    await expect(mark).toBeVisible()
    await expect(mark.locator('b')).toContainText('+10')
    await expect(q('.growth-until')).toContainText('30')
    expect(clearingStatus(me()).available).toBe(1)
    await inspectIce()
    await press('[data-kindle]')
    await partial()
    await shelf()
    expect(clearingStatus(me())).toEqual({ levels: [0, 1, 0], earned: 1, spent: 1, available: 0 })
    expect(me().food).toBe(food - 1)

    // Try two locked palettes, compare with the current one and go back.
    // Previewing never spends sparks or changes the live tree.
    await press('[data-lantern-try]')
    await preview('ice')
    await press('[data-light-option=aurora]')
    await preview('aurora')
    await expect(fir).toHaveAttribute('data-lights', 'honey')
    await press(compare)
    await preview('honey')
    await press(compare)
    await preview('aurora')
    await expect(q('[data-light-apply]')).toHaveCount(0)
    await press('[data-light-option=ice]')
    await preview('ice')
    await press('[data-light-open=ice]')
    await partial()
    await press('.modal-lantern .close')
    await expect(panel).toHaveCount(0)
    await expect(fir).toHaveAttribute('data-lights', 'honey')
    await page.waitForFunction(() => !history.state?.wlgOverlay)
    await page.reload()
    await ready()
    await expect(fir).toHaveAttribute('data-lights', 'honey')
    await inspectIce()
    await partial()
    await press('.modal-lantern .close')
    await expect(panel).toHaveCount(0)

    // The free hourly gift is a different discovery, not another feeding.
    await press('.shortcut.hourly')
    await press('.modal-prize .close')
    await expect(q('.modal-prize')).toHaveCount(0)
    expect(clearingStatus(me()).available).toBe(1)
    await inspectIce()
    await press('[data-kindle]')
    await expect(panel).toHaveCount(0)
    await expect(fir).toHaveAttribute('data-lights', 'ice')
    await expect(q('[data-lantern=ice][data-lit]')).toBeVisible()
    expect(clearingStatus(me())).toEqual({ levels: [0, 2, 0], earned: 2, spent: 2, available: 0 })
    expect(me().food).toBe(food)

    await inspectIce()
    await press('[data-lantern-try]')
    await preview('ice')
    await press('[data-light-option=honey]')
    await preview('honey')
    await expect(fir).toHaveAttribute('data-lights', 'ice')
    await press('[data-light-apply=honey]')
    await expect(fir).toHaveAttribute('data-lights', 'honey')
    await expect(q('[data-light-option=honey]')).toHaveAttribute('data-state', 'equipped')
    await press('.modal-tree .close')
    await expect(q('[data-lantern=ice][data-lit]')).toBeVisible()
    expect(me()).toMatchObject({ height: 120, coins, food, clearing: [0, 2, 0], lights: 'honey' })
    // Try unowned beads on the real tree, using sample hooks on a bare
    // tree. No purchase, no saved pattern and no change on the clearing.
    await press('.market')
    await press('.modal-shop [data-shelf=tinsel]')
    await press('[data-tinsel-choice=pearl]')
    await press('[data-trim-try=pearl]')
    await expect(q('.fir-portrait canvas[data-tinsel-key=pearl]')).toBeVisible()
    await expect(q('.view canvas[data-tinsel-key]')).toHaveCount(0)
    await press('.try-trim [role=group] button:last-child')
    await expect(q('.fir-portrait canvas[data-tinsel-key=holly]')).toBeVisible()
    await press('[data-trim-compare]')
    await expect(q('.fir-portrait canvas[data-tinsel-key]')).toHaveCount(0)
    await press('[data-trim-compare]')
    await expect(q('.fir-portrait canvas[data-tinsel-key=holly]')).toBeVisible()
    await press('[data-trim-back=holly]')
    await expect(q('[data-tinsel-choice=holly]')).toHaveAttribute('aria-pressed', 'true')
    await expect(q('[data-trim-try=holly]')).toBeInViewport()
    await press('.modal-shop .close')
    expect(me().tinsel).toBeUndefined()
    expect(me().coins).toBe(coins)
    expect(faults).toEqual([])
    console.log('Clearing passed', { width, height, lang, touch: mobile })
  } finally {
    await context.close()
  }
}

let browser
try {
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  const url = 'http://127.0.0.1:' + game.server.address().port
  browser = await launchGraphics({ args: ['--mute-audio'] })
  await exercise(browser, url, 1366, 768)
  await exercise(browser, url, 390, 844)
} finally {
  await browser?.close()
  await game.close()
}
