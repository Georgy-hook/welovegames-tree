// Run after npm run build. Default: all RU lessons. --en: all EN lessons.
// --check: exercise the walkthrough without taking screenshots or writing GIFs.
// --games: only lesson 3 in both languages, captured from the live UI.
// --tree: only lessons 1–2 in both languages, including the zoom gesture.
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import sharp from 'sharp'
import { mkdir, writeFile } from 'node:fs/promises'
import { createGameServer } from '../server/app.mjs'

const checkOnly = process.argv.includes('--check')
const gamesOnly = process.argv.includes('--games')
const treeOnly = process.argv.includes('--tree')
const recordings = []
// Public recordings must always pass the same hardware check, even on a
// runner configured to allow software rendering for other scripts.
const browser = await launchGraphics({ args: ['--mute-audio'], software: false })
try {
  for (const english of gamesOnly || treeOnly ? [false, true] : [process.argv.includes('--en')])
    await record(english)
  // Don't mix old and new lessons if a selector or an asset was missing.
  if (!checkOnly) {
    await mkdir('public/guide', { recursive: true })
    for (const { path, gif } of recordings) await writeFile(path, gif)
  }
} finally {
  await browser.close()
}

async function record(english) {
  // Keep the walkthrough self-contained. No real accounts, chat messages, CDN
  // requests or missing emotes can end up in the public recordings.
  const game = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
  await new Promise((resolve) => game.server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + game.server.address().port
  let page
  try {
    const { id, token } = game.store.login().result
    game.store.act(id, { type: 'profile', name: english ? 'Tangerine' : 'Мандаринка' })
    const friend = game.store.login().result
    game.store.act(friend.id, { type: 'profile', name: english ? 'Snowflake' : 'Снежинка' })
    game.store.act(friend.id, { type: 'feed' })
    game.store.act(friend.id, { type: 'share', id: game.store.me(friend.id).items[0].id })
    page = await browser.newPage({
      viewport: { width: 1088, height: 680 },
      deviceScaleFactor: 0.75,
      locale: english ? 'en-US' : 'ru-RU',
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(12000)
    await page.context().addCookies([{ name: 'wlgtree', value: token, url, httpOnly: true }])
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
    )
    await page.addInitScript(
      ({ id, english }) => {
        localStorage.setItem('guide-' + id, '1')
        localStorage.setItem('lang', english ? 'en' : 'ru')
        localStorage.setItem('paradeMode', 'off')
        localStorage.setItem('virtualPad', 'off')
      },
      { id, english },
    )
    const find = (s) => (typeof s === 'string' ? page.locator(s) : s)
    const button = (name) => page.getByRole('button', { name, exact: true })
    await page.goto(url)
    await find('.gamebtn.emerald').waitFor()
    await find('.offline').waitFor({ state: 'hidden' })
    await page.evaluate(() => document.fonts.ready)
    await find('.view .winter-fir[data-presents=solid]').waitFor()
    await find('.view .winter-star[data-solid=gold]').waitFor()
    const frames = [],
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
      if (checkOnly) return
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
      if (checkOnly) return console.log('Walkthrough passed', path)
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
    if (!gamesOnly) {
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
      await frame(850)
      const branch = await find('.preview').boundingBox()
      await page.mouse.move(branch.x + branch.width / 2, branch.y + branch.height / 2)
      await page.mouse.wheel(0, -240)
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
      if (treeOnly) return
      await find('.view').press('0')
      await expect(find('.view')).not.toHaveAttribute('data-detail')
      await find('.toast').waitFor({ state: 'hidden' })
    }

    await press('.shortcut.games', 950)
    const posters = find('.wg-choice .wg-poster')
    await expect(posters).toHaveCount(6)
    for (const poster of await posters.all()) await expect(poster).toBeInViewport({ ratio: 0.99 })
    const memory = find('.wg-choice[data-kind=memory]')
    await expect(memory).toBeEnabled()
    await memory.focus()
    await frame(1450)
    await press('.wg-help', 800)
    await expect(find('.wg-guide-head')).toContainText(english ? 'Matching pairs' : 'Найди пару')
    await expect(find('.wg-guide-play')).toBeEnabled()
    await press('.wg-guide-play', 2800)

    const cards = find('.wg-memory button')
    await expect(cards).toHaveCount(16)
    const pad = find('.wg-bar .wg-pad-switch')
    await expect(pad).toHaveAttribute('aria-pressed', 'false')
    await press(pad, 850)
    await expect(find('.wg-pad')).toBeVisible()
    await expect(pad).toHaveAttribute('aria-pressed', 'true')
    await press(pad, 1150)
    await expect(find('.wg-pad')).toBeHidden()
    await expect(pad).toHaveAttribute('aria-pressed', 'false')
    await expect(find('.wg-memory .wg-back')).toHaveCount(16)
    await cards.first().focus()
    await frame(640)

    // Every reveal gets a frame. Only remember images we saw face up. A
    // duplicate must appear by the ninth card, even on a fresh random deal.
    const seen = new Map()
    async function flip(i) {
      const card = cards.nth(i)
      await expect(card).toHaveClass(/wg-back/)
      await expect(card).toHaveAttribute('aria-disabled', 'false')
      await card.press('Enter')
      await expect(card).toHaveClass(/wg-face/)
      const face = await card.locator('img').getAttribute('src')
      const paired = await card.evaluate((el) => el.classList.contains('wg-paired'))
      await frame(paired ? 1750 : 490)
      return face
    }
    for (let i = 0; i < 9; i++) {
      const face = await flip(i)
      if (seen.has(face)) {
        if (i % 2) {
          if (seen.get(face) === i - 1) break // Matched on this turn.
          // The second card matched one from an earlier turn. Wait for
          // both cards to close, then deliberately reopen the known pair.
          await flip(i)
        }
        await flip(seen.get(face))
        break
      }
      seen.set(face, i)
    }
    await expect(find('.wg-memory .wg-paired')).toHaveCount(2)
    await expect(find('.memory-stats')).toContainText('1/8')
    await find('.modal-games .close').press('Enter')
    await find('.modal-games').waitFor({ state: 'hidden' })
    await save(3)
    if (gamesOnly) return
    await find('.toast').waitFor({ state: 'hidden' })

    await press('.shortcut.social')
    await press(find('.soc-row').filter({ hasText: english ? 'Snowflake' : 'Снежинка' }))
    await press(button(english ? 'Give gift' : 'Подарить'))
    await press(find('.soc-toys button:not(:has(.gift-placed))').first(), 800)
    await press(button(english ? 'Send gift' : 'Отправить подарок'))
    await page.getByText(english ? 'Gift sent!' : 'Подарок отправлен!').waitFor()
    await frame(1700)
    await save(4)
  } finally {
    await page?.close()
    await game.close()
  }
}
