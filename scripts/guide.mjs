// Run from the project root after npm run build. Capture only rendered pages.
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import sharp from 'sharp'
import { mkdir, writeFile } from 'node:fs/promises'
import { createGameServer } from '../server/app.mjs'

const english = process.argv.includes('--en')
// Keep the walkthrough self-contained. No real accounts, chat messages, CDN
// requests or missing emotes can end up in the public recordings.
const game = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
await new Promise((resolve) => game.server.listen(0, '127.0.0.1', resolve))
const url = 'http://127.0.0.1:' + game.server.address().port
const browser = await launchGraphics({ args: ['--mute-audio'] })
try {
  const { id, token } = game.store.login().result
  game.store.act(id, { type: 'profile', name: english ? 'Tangerine' : 'Мандаринка' })
  const friend = game.store.login().result
  game.store.act(friend.id, { type: 'profile', name: english ? 'Snowflake' : 'Снежинка' })
  game.store.act(friend.id, { type: 'feed' })
  game.store.act(friend.id, { type: 'share', id: game.store.me(friend.id).items[0].id })
  await mkdir('public/guide', { recursive: true })
  const page = await browser.newPage({
    viewport: { width: 1088, height: 680 },
    deviceScaleFactor: 0.75,
    locale: english ? 'en-US' : 'ru-RU',
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(12000)
  await page.context().addCookies([{ name: 'wlgtree', value: token, url, httpOnly: true }])
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  await page.addInitScript(
    ({ id, english }) => {
      localStorage.setItem('guide-' + id, '1')
      localStorage.setItem('lang', english ? 'en' : 'ru')
      localStorage.setItem('paradeMode', 'off')
    },
    { id, english },
  )
  const find = (s) => (typeof s === 'string' ? page.locator(s) : s)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const wait = (ms) => page.waitForTimeout(ms)
  await page.goto(url)
  await find('.gamebtn.emerald').waitFor()
  await find('.offline').waitFor({ state: 'hidden' })
  await page.evaluate(() => document.fonts.ready)
  await find('.view .winter-fir[data-presents=solid]').waitFor()
  await find('.view .winter-star[data-solid=gold]').waitFor()
  const recordings = [],
    frames = [],
    delay = []
  async function frame(ms) {
    // Include icons hidden only until their first load. display:none sheets,
    // e.g. collapsed buttons in the compact HUD, intentionally stay lazy.
    await page.waitForFunction(() =>
      [...document.images].every(
        (img) =>
          !img.checkVisibility() ||
          (img.complete && img.naturalWidth && !img.hasAttribute('data-icon-pending')),
      ),
    )
    await page.evaluate(async () => {
      await Promise.all(
        [...document.images]
          .filter((img) => img.checkVisibility({ visibilityProperty: true }))
          .map((img) => img.decode()),
      )
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })
    frames.push(await page.screenshot())
    delay.push(ms)
  }
  async function press(target, ms = 850) {
    const node = find(target)
    await node.focus()
    await frame(ms)
    await node.press('Enter')
  }
  async function save(n) {
    const path = 'public/guide/' + (english ? 'en-' : '') + n + '.gif'
    const gif = await sharp(frames, { join: { animated: true } })
      .gif({ loop: 0, delay, dither: 0.2, effort: 8, interFrameMaxError: 8, interPaletteMaxError: 6 })
      .toBuffer()
    const m = await sharp(gif, { animated: true }).metadata()
    if (
      m.format !== 'gif' ||
      m.loop !== 0 ||
      m.width !== 816 ||
      m.pageHeight !== 510 ||
      m.delay.join() !== delay.join()
    )
      throw Error('Invalid capture ' + path + ' ' + m.delay)
    recordings.push({ path, gif })
    console.log(
      path,
      m.width,
      m.pageHeight,
      m.pages,
      delay.reduce((s, n) => s + n, 0) + 'ms',
      gif.length,
    )
    frames.length = delay.length = 0
  }
  await page.keyboard.press('Tab')
  await press('.gamebtn.emerald', 1250)
  await expect(find('.growth')).toContainText('120')
  await find('.view .winter-fir[data-presents=solid]').waitFor()
  await frame(1650)
  await press('.tree-tabs button:last-child')
  await find('.view .winter-star[data-solid=community]').waitFor()
  await find('.view button.hanging[data-solid]').waitFor()
  await find('.view button.hanging').focus()
  await frame(1350)
  await save(1)
  await find('.tree-tabs button:first-child').press('Enter')
  await find('.view .winter-star[data-solid=gold]').waitFor()
  await find('.toast').waitFor({ state: 'hidden' })

  await press('.gamebtn.azure', 1000)
  await press(find('.product-card').first())
  await press(button(english ? 'Hang on tree' : 'Повесить на ёлку'))
  await find('.place').waitFor()
  await press(button(english ? 'Zoom in' : 'Приблизить'), 850)
  await find('.view[data-detail]').waitFor()
  await press('.shape-toggle', 780)
  await press('.shape-picker [data-shape=drop]', 1080)
  await find('.preview[data-solid=drop]').waitFor()
  await frame(660)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  await frame(500)
  await press('.hang-yes', 600)
  await find('.view button.hanging[data-solid=drop]').waitFor()
  await frame(1600)
  await save(2)
  await button(english ? 'Fit tree' : 'Вся ёлка').press('Enter')
  await find('.toast').waitFor({ state: 'hidden' })

  await press('.shortcut.games')
  await press(find('.wg-choice').first())
  await find('.wg-memory').waitFor()
  await press('.wg-bar .wg-pad-switch', 850)
  await find('.wg-pad').waitFor()
  await frame(800)
  // Play to the end using only the cards already seen in the UI.
  const cards = find('.wg-memory button')
  const seen = []
  async function flip(i) {
    await cards.nth(i).press('Enter')
    await wait(130)
    return cards
      .nth(i)
      .getAttribute('aria-label', { timeout: 500 })
      .catch(() => null)
  }
  for (let i = 0; i < 16; i += 2) {
    seen[i] = await flip(i)
    if (i === 0) await frame(500)
    seen[i + 1] = await flip(i + 1)
    if (i === 0) await frame(550)
    if (seen[i] !== seen[i + 1]) await wait(580)
  }
  for (let i = 0; i < 16 && (await cards.count()); i++) {
    if ((await cards.nth(i).getAttribute('aria-disabled')) === 'true') continue
    await flip(i)
    await flip(seen.indexOf(seen[i], i + 1))
    if ((await cards.count()) && frames.length < 9) await frame(300)
  }
  await find('.wg-center[data-result=win]').waitFor()
  await frame(1200)
  await find('.close').press('Enter')
  await press('.market')
  await press('[data-hourly-coins]', 1000)
  await find('[data-hourly-coins][data-wait=credited]').waitFor()
  await frame(1550)
  await save(3)
  await find('.close').press('Enter')
  await find('.toast').waitFor({ state: 'hidden' })

  await press('.shortcut.social')
  await press(find('.soc-row').filter({ hasText: english ? 'Snowflake' : 'Снежинка' }))
  await press(button(english ? 'Give gift' : 'Подарить'))
  await press(find('.soc-toys button:not(:has(.gift-placed))').first(), 800)
  await press(button(english ? 'Send gift' : 'Отправить подарок'))
  await page.getByText(english ? 'Gift sent!' : 'Подарок отправлен!').waitFor()
  await frame(1700)
  await save(4)
  // Don't mix old and new lessons if a selector or an asset was missing.
  for (const { path, gif } of recordings) await writeFile(path, gif)
} finally {
  await browser.close()
  await game.close()
}
