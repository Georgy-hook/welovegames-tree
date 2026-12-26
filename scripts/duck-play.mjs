// A fresh guest completes Ducky's album through the same controls as a player.
// Run against the built game. No store mutations, fixture account or network stubs.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { launchGraphics } from './graphics-browser.mjs'

const game = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const browser = await launchGraphics({ args: ['--mute-audio'] })
const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce' })
page.setDefaultTimeout(7500)
const faults = []
page.on('pageerror', (e) => faults.push(e.message))
const q = (selector) => page.locator(selector)
const click = (selector) => q(selector).click()
const button = (name) => page.getByRole('button', { name, exact: true }).click()
const finds = []
async function album(newFind) {
  if (newFind) finds.push(newFind)
  await click('.identity .square')
  await click('[data-duck-album]')
  const score = q('.modal-discoveries .duck-score progress')
  await expect(score).toHaveAttribute('max', '7')
  await expect(score).toHaveAttribute('value', String(finds.length))
  const found = q('[data-discovery][data-found]')
  await expect(found).toHaveCount(finds.length)
  expect(await found.evaluateAll((items) => items.map((item) => item.dataset.discovery).sort())).toEqual(
    [...finds].sort(),
  )
  await expect(q('[data-duck-prize][data-found]')).toHaveCount(finds.length === 7 ? 1 : 0)
}
async function follow(key) {
  await click(key === 'badge' ? '[data-duck-prize]' : '[data-discovery=' + key + ']')
  await click('[data-duck-action=' + key + ']')
}

async function playMemory() {
  await click('.wg-choice[data-kind=memory]')
  const cards = q('.wg-memory > button')
  const result = q('.wg-final')
  await expect(cards).toHaveCount(16)
  async function reveal(i) {
    const card = cards.nth(i)
    await card.click()
    // The board can be replaced by the result on the final match.
    return card.and(q('.wg-face')).or(result).first().getAttribute('aria-label')
  }
  // Turn over two unknown cards at a time. Remember only labels the player
  // has actually seen, then revisit the mismatches when the board is ready.
  const remembered = new Map()
  const pairs = []
  for (let i = 0; i < 16; i += 2) {
    const first = await reveal(i)
    const second = await reveal(i + 1)
    if (!second || first === second) continue
    for (const [label, index] of [
      [first, i],
      [second, i + 1],
    ]) {
      if (remembered.has(label)) pairs.push([remembered.get(label), index])
      else remembered.set(label, index)
    }
    await q('.wg-memory[data-blocked]').waitFor({ state: 'detached' })
  }
  for (const [a, b] of pairs) {
    await reveal(a)
    await reveal(b)
  }
  await expect(result).toHaveAttribute('data-result', 'win')
  await expect(result.locator('.wg-summary')).toContainText('8/8')
  await page.keyboard.press('Escape')
  await expect(q('.wg-choice[data-kind=memory]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(q('.modal-games')).toHaveCount(0)
}

try {
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  const url = 'http://127.0.0.1:' + game.server.address().port
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  await page.goto(url)
  await click('[data-duck-skip]')
  await album()
  await follow('feed')
  await click('.actions .emerald')
  await expect(q('.actions .emerald strong')).toHaveText('2')
  await expect(q('.growth')).toContainText('120')

  await album('feed')
  await follow('place')
  await q('.modal-bag [data-item]').first().click()
  await button('Повесить на ёлку')
  await click('.place')
  const toy = q('.view button.hanging[data-shape=classic]')
  await expect(toy).toBeVisible()
  const item = '.modal-bag [data-item="' + (await toy.getAttribute('data-ornament')) + '"]'

  // Change the same ornament: no duplicate credit for hanging it again.
  await album('place')
  await follow('shape')
  await click(item)
  await button('Перевесить')
  await click('.shape-toggle')
  await click('.shape-picker [data-shape=star]')
  await click('.place')
  const star = '.view button.hanging[data-shape=star]'
  await expect(q(star)).toHaveCount(1)
  await album('shape')
  await follow('tinsel')
  await click('.tinsel-pattern')
  await q('.tinsel-settings input[name=turns]').press('End')
  await click('.tinsel-save')
  await expect(q('.tinsel-editor')).toHaveCount(0)

  await album('tinsel')
  await follow('together')
  await expect(q('.view')).toHaveAttribute('data-view', 'world')
  await expect(q('.view button.hanging')).toHaveCount(0)
  await click('.actions .azure')
  await click(item)
  await button('Копия для общей ёлки')
  await expect(q(star)).toHaveCount(1)
  await click('.modal-bag .close')
  await album('together')
  await follow('gift')
  await expect(q('.view')).toHaveAttribute('data-view', 'my')
  await expect(q(star)).toHaveCount(1)
  await click('.hourly')
  await click('.modal-prize .close')
  await album('gift')
  await follow('arcade')
  await playMemory()

  await expect(q('.square .duck-reward')).toBeVisible()
  const balance = await q('.purse').getAttribute('aria-label')
  await album('arcade')
  await follow('badge')
  const badge = q('[data-style=d10]')
  await expect(badge).toBeFocused()
  await expect(badge).toHaveAttribute('aria-pressed', 'false')
  await badge.click()
  await click('.studio-save')
  await click('.modal-profile .close')
  await expect(q('.purse')).toHaveAttribute('aria-label', balance)
  await page.waitForFunction(() => !history.state?.wlgOverlay)
  await page.reload()
  await expect(q(star)).toBeVisible()
  await expect(q('.square .duck-reward,[data-duck-tip]')).toHaveCount(0)
  await expect(q('.purse')).toHaveAttribute('aria-label', balance)
  await album()
  await follow('badge')
  await expect(badge).toHaveAttribute('aria-pressed', 'true')
  expect(faults).toEqual([])
  console.log('Duck play passed: fresh guest, 7/7 via UI, 8/8 pairs, free badge persisted after reload')
} finally {
  await browser.close()
  await game.close()
}
