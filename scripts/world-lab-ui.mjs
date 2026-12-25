// An isolated round with real sockets, a touch player and a desktop observer.
// Advance the server clock only after the votes have reached both pages.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { createGameServer } from '../server/app.mjs'
import { launchGraphics } from './graphics-browser.mjs'
import { joinSpectators } from './spectators.mjs'

let clock = Date.now()
const game = createGameServer({
  dbPath: ':memory:',
  extras: [],
  twitch: () => false,
  now: () => clock,
  percent: () => 99,
  mutagenRoll: () => 0,
})
const { store } = game
const clients = []
const faults = []
const browser = await launchGraphics({ args: ['--mute-audio'] })
async function openPlayer(url, { id, token }, lang, width, height) {
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: width < 700,
    hasTouch: width < 700,
    reducedMotion: 'no-preference',
  })
  page.setDefaultTimeout(7500)
  page.on('pageerror', (e) => faults.push(e.message))
  await page.context().addCookies([{ url, name: 'wlgtree', value: token }])
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  await page.addInitScript(
    ({ id, lang }) => {
      localStorage.setItem('lang', lang)
      localStorage.setItem('guide-' + id, '1')
      localStorage.setItem('theme', lang === 'en' ? 'day' : 'night')
      localStorage.setItem('paradeMode', 'off')
      localStorage.setItem('motion', 'on')
    },
    { id, lang },
  )
  await page.goto(url)
  await page.locator('.view .winter-fir[data-presents=solid]').waitFor()
  return page
}

async function checkDialog(page, phase, width, height) {
  await page.setViewportSize({ width, height })
  const lab = page.locator('.world-lab[data-phase=' + phase + ']')
  await expect(lab).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await expect
    .poll(
      () =>
        lab.evaluate((el) => {
          const dialog = el.closest('.dialog')
          const bounds = dialog.getBoundingClientRect()
          const issues = []
          if (
            bounds.left < -1 ||
            bounds.right > innerWidth + 1 ||
            bounds.top < -1 ||
            bounds.bottom > innerHeight + 1
          )
            issues.push('dialog outside viewport')
          for (const n of [
            dialog,
            el,
            ...el.querySelectorAll('button,.wl-option b,.wl-score,.wl-rules,.wl-row'),
          ]) {
            if (n.clientWidth && n.scrollWidth > n.clientWidth + 1)
              issues.push([n.className, n.scrollWidth, n.clientWidth])
            if (
              n.matches('.wl-option b') &&
              n.getBoundingClientRect().width > n.parentElement.getBoundingClientRect().width + 1
            )
              issues.push(n.innerText)
          }
          return issues
        }),
      { message: phase + ' ' + width + 'x' + height },
    )
    .toEqual([])
}

async function send(i, move) {
  const ack = await clients[i].timeout(4500).emitWithAck('act', move)
  expect(ack.ok, move.type + ' ' + ack.error).toBe(true)
}

try {
  game.server.listen(0, '127.0.0.1')
  await once(game.server, 'listening')
  const url = 'http://127.0.0.1:' + game.server.address().port
  const players = Array.from({ length: 5 }, (_, i) => {
    const p = store.login().result
    store.act(p.id, { type: 'profile', name: 'LabTest' + i })
    if (i > 0) store.act(p.id, { type: 'feed' })
    return p
  })
  await joinSpectators(url, players.slice(1), clients)
  const ru = await openPlayer(url, players[0], 'ru', 320, 568)
  await ru.locator('button.emerald').tap()
  await expect(ru.locator('.tree-tabs [data-lab-ready]')).toBeVisible()
  await ru.locator('.shortcut.bag').tap()
  await ru.locator('[data-lab-bag]').tap()
  await expect(ru.locator('.modal-worldLab h2')).toContainText('Мутация общей ёлки')
  await checkDialog(ru, 'collect', 320, 568)
  await ru.keyboard.press('Escape')
  const hud = ru.locator('.growth [data-lab-open]')
  await expect(hud).toBeInViewport({ ratio: 1 })
  await hud.tap()
  await ru.locator('[data-lab-donate]').tap()
  await expect(ru.locator('[data-lab-donate]')).toHaveCount(0)
  await expect(ru.locator('.wl-row')).toContainText('1 / 3')
  const en = await openPlayer(url, players[1], 'en', 1366, 768)
  await en.locator('.tree-tabs button').last().click()
  const view = en.locator('.view[data-view=world]')
  await en.locator('.growth [data-lab-open]').click()
  await expect(en.locator('.modal-worldLab h2')).toContainText('Shared tree mutation')
  await checkDialog(en, 'collect', 1366, 768)
  await en.locator('[data-lab-donate]').click()
  await expect(ru.locator('.wl-row')).toContainText('2 / 3')
  await send(1, { type: 'labDonate', round: 1 })
  await checkDialog(ru, 'vote', 568, 320)
  await checkDialog(ru, 'vote', 390, 844)
  await checkDialog(en, 'vote', 320, 568)
  await checkDialog(en, 'vote', 1366, 768)
  const confirm = ru.locator('[data-lab-vote]')
  await expect(confirm).toBeDisabled()
  await ru.locator('[data-lab-option=aurora]').tap()
  await checkDialog(ru, 'vote', 320, 568)
  if (process.argv.includes('--capture')) await ru.screenshot({ path: 'work/ballot/ru.png' })
  await confirm.tap()
  await expect(confirm).toHaveCount(0)
  await en.locator('[data-lab-option=keep]').click()
  await en.locator('[data-lab-vote]').click()
  await expect(en.locator('[data-lab-vote]')).toHaveCount(0)
  for (const i of [1, 2]) await send(i, { type: 'labVote', round: 1, key: 'aurora' })
  await expect(ru.locator('[data-lab-option=aurora]')).toContainText('75%')
  await expect(en.locator('[data-lab-option=aurora]')).toContainText('75%')
  await en.keyboard.press('Escape')
  await send(1, { type: 'share', id: store.me(players[2].id).items[0].id })
  await expect(view.locator('.hanging')).toHaveCount(1)
  await expect(view.locator('button[data-present]').first()).toBeVisible()
  await en.locator('.top .square').click()
  await en.locator('[data-parade]').click()
  await en.locator('.scene-heading select').selectOption('')
  await en.locator('button[data-scene=trio]').click()
  const cast = en.locator('.parade')
  await expect(cast).toHaveAttribute('data-scene', 'santa-bells', { timeout: 16000 })
  const trio = 'rabbit-hurdles wind-gust'
  await expect(cast).toHaveAttribute('data-companion', trio)
  await en.mouse.move(640, 350)
  await en.mouse.wheel(0, -120)
  await expect(view).toHaveAttribute('data-detail', /.+/)
  const rabbit = cast.locator('img[data-actor=rabbit]')
  await expect(rabbit).toBeVisible()
  const size = () =>
    rabbit.evaluate((img) => {
      const m = new DOMMatrixReadOnly(getComputedStyle(img.parentElement).transform)
      return 210 * Math.hypot(m.a, m.b)
    })
  await expect.poll(size).toBeGreaterThan(5)
  const before = await size()
  clock = store.world().lab.endsAt + 1
  await expect(view).toHaveAttribute('data-tree-color', 'blue')
  await expect(view).toHaveAttribute('data-tree-crown', 'cascade')
  await expect(cast).toHaveAttribute('data-companion', trio)
  const after = await size()
  await expect(view).toHaveAttribute('data-detail', /.+/)
  expect(Math.abs(after - before)).toBeLessThan(0.5)
  await expect(view.locator('.hanging')).toHaveCount(1)
  await expect(view.locator('[data-top=community]')).toBeVisible()
  await expect(view.locator('button[data-present]').first()).toBeVisible()
  await checkDialog(ru, 'done', 320, 568)
  await expect(ru.locator('[data-winner]')).toContainText('Северное сияние')
  // Reconnect just before the cooldown elapses. No feeds or votes will wake
  // the room, so both a still-open dialog and the underlying HUD must advance.
  const winner = store.world().lab.winner
  clock = store.world().lab.nextAt - 4500
  await ru.reload()
  await ru.locator('.tree-tabs button').last().tap()
  await expect(ru.locator('.view[data-view=world]')).toHaveAttribute('data-tree-color', 'blue')
  await hud.tap()
  await expect(ru.locator('.world-lab[data-phase=done] [data-winner]')).toContainText('Северное сияние')
  clock = store.world().lab.nextAt + 1
  await expect(ru.locator('.world-lab[data-phase=collect]')).toBeVisible({ timeout: 7500 })
  await expect(hud).toContainText('0/3')
  await expect(ru.locator('[data-lab-option=aurora]')).toHaveCount(0)
  await checkDialog(ru, 'collect', 320, 568)
  await ru.keyboard.press('Escape')
  await ru.locator('button.emerald').tap()
  await expect(hud).toHaveAttribute('data-lab-ready', 'true')
  await hud.tap()
  await ru.locator('[data-lab-donate]').tap()
  await expect(ru.locator('.wl-row')).toContainText('1 / 3')
  clock = store.world().lab.endsAt + 1
  await expect(ru.locator('.world-lab [role=status]')).toContainText('Не хватило доз')
  await ru.keyboard.press('Escape')
  await ru.locator('.shortcut.bag').tap()
  await expect(ru.locator('[data-lab-bag]')).toBeVisible()
  expect(store.world().genome.color).toBe('blue')
  // No real Twitch requests or credentials. Verify the optional stream gate
  // in the actual client, then check the account/login route it presents.
  await en.close()
  await ru.close()
  const restricted = createGameServer({
    dbPath: ':memory:',
    extras: [],
    twitch: () => true,
    labTwitchOnly: true,
  })
  try {
    restricted.server.listen(0, '127.0.0.1')
    await once(restricted.server, 'listening')
    const origin = 'http://127.0.0.1:' + restricted.server.address().port
    const account = restricted.store.login().result
    restricted.store.act(account.id, { type: 'profile', name: 'Observer' })
    restricted.store.act(account.id, { type: 'feed' })
    const guest = await openPlayer(origin, account, 'ru', 390, 844)
    await guest.locator('.tree-tabs button').last().tap()
    await guest.locator('.growth [data-lab-open]').tap()
    await expect(guest.locator('.world-lab [role=status]')).toContainText('Twitch')
    await expect(guest.locator('[data-lab-donate]')).toHaveCount(0)
    await guest.getByRole('button', { name: 'В профиль', exact: true }).tap()
    await expect(guest.locator('.modal-profile a.twitch')).toBeVisible()
    await guest.close()
  } finally {
    await restricted.close()
  }
  expect(faults).toEqual([])
  console.log({
    locales: ['ru', 'en'],
    winner,
    refund: true,
    rabbitSizeDelta: Math.abs(after - before),
    faults,
  })
} finally {
  await browser.close()
  for (const client of clients) client.disconnect()
  await game.close()
}
