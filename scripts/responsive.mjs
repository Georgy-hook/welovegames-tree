// Run from the project root after npm run build: node scripts/responsive.mjs
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { access } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'

const screens = [
  [320, 568, 'ru', 'night'],
  [568, 320, 'en', 'day'],
  [390, 844, 'en', 'night'],
  [844, 390, 'ru', 'day'],
  [667, 375, 'ru', 'night'],
  [768, 1024, 'en', 'day'],
  [1366, 768, 'ru', 'day'],
  [320, 480, 'ru', 'night'],
  [1024, 600, 'en', 'night'],
]
const kinds = ['memory', 'snow', 'snake', 'match', 'lights', 'catch']
const issues = []
await access('dist/index.html')
const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
let browser
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  browser = await launchGraphics()
  const timer = setTimeout(() => browser.close(), 270_000)
  try {
    for (const [i, screen] of screens.entries()) await exercise(url, i, ...screen)
    assert.deepEqual(issues, [])
    console.log(
      'Passed: 9 screens, 6 games, lobby, pad on/off, rotation, persistence, keyboard and touch',
    )
  } finally {
    clearTimeout(timer)
  }
} finally {
  await browser?.close()
  await app.close()
}

async function exercise(url, index, width, height, lang, theme) {
  const touch = width < 1000
  const p = await browser.newPage({
    viewport: { width, height },
    hasTouch: touch,
    isMobile: touch,
    locale: lang,
  })
  const label = [width + 'x' + height, lang, theme].join(' ')
  p.setDefaultTimeout(5000)
  p.on('pageerror', (e) => issues.push(label + ' ' + e.message))
  await p.route('**/*', (route) =>
    new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
  )
  await p.addInitScript(
    ({ lang, theme }) => {
      localStorage.setItem('lang', lang)
      localStorage.setItem('valley-time', theme === 'day' ? 'manual:720' : 'manual:0')
    },
    { lang, theme },
  )

  // Count actual outgoing commands. A duplicate packet can be silently ignored by the game server.
  const packets = [],
    expected = []
  p.on('websocket', (ws) =>
    ws.on('framesent', ({ payload }) => {
      if (typeof payload === 'string' && payload.startsWith('42["game:'))
        packets.push(JSON.parse(payload.slice(2)))
    }),
  )
  const moves = () => packets.filter(([event]) => event === 'game:move').map((packet) => packet[2])
  async function oneMove(action, cell) {
    const before = moves().length
    expected.push(cell)
    await action()
    await expect.poll(() => moves().length, { timeout: 1600 }).toBeGreaterThan(before)
    await p.waitForTimeout(100)
    assert.deepEqual(moves().slice(before), [cell], 'Unexpected or duplicate move')
  }

  const get = (selector) => p.locator(selector)
  const press = (key) => p.keyboard.press(key)
  const hit = (locator) => (touch ? locator.tap() : locator.click())
  const toggle = get('.wg-pad-switch')
  const choices = get('.wg-choice')
  const board = get('.wg-grid, .wg-snake, .wg-catch')
  const pad = get('.wg-pad')
  const slot = (key) => pad.locator('[data-slot="' + key + '"]')
  const pressed = (value) => expect(toggle).toHaveAttribute('aria-pressed', String(value))
  async function flip(value) {
    await hit(toggle)
    await pressed(value)
    assert.equal(await p.evaluate(() => localStorage.getItem('virtualPad')), value ? 'on' : 'off')
  }
  async function open(expected) {
    await get('main.' + theme).waitFor()
    await get('.offline').waitFor({ state: 'hidden' })
    await hit(get('.shortcut.games'))
    await expect(choices).toHaveCount(6)
    await expect(choices.first()).toBeEnabled()
    await expect(choices.first()).toContainText(lang === 'ru' ? 'Найди пару' : 'Matching pairs')
    await pressed(expected)
    await expect(toggle).toHaveAccessibleName(
      lang === 'ru' ? 'Виртуальные кнопки' : 'On-screen controls',
    )
    await expect(get('.wg-normal')).toHaveAttribute('aria-pressed', 'true')
    await expect(get('.wg-medal')).toHaveAttribute('aria-pressed', 'false')
    for (const [i, name] of kinds.entries()) {
      const choice = choices.nth(i)
      await expect(choice).toHaveAttribute('data-kind', name)
      await expect(choice).toBeVisible()
      await expect(choice).toBeEnabled()
      await expect(choice).toHaveAccessibleName(/\S/)
    }
    await measure('lobby', expected)
    await hit(get('.wg-trophies'))
    await expect(get('.wg-records [data-record]')).toHaveCount(kinds.length)
    await measure('records', expected)
    await hit(get('.wg-back-button'))
    await expect(get('.wg-trophies')).toBeFocused()
    await hit(get('.wg-help'))
    await expect(get('.wg-guide')).toBeVisible()
    await measure('guide', expected)
    await hit(get('.wg-back-button'))
    await expect(choices.first()).toBeEnabled()
  }

  async function layout(kind, enabled) {
    await pressed(enabled)
    await expect(board).toBeVisible()
    if (enabled) await expect(pad).toBeVisible()
    else await expect(pad).toBeHidden()
    if (enabled) {
      const keys =
        kind === 'catch'
          ? ['1', '3']
          : kind === 'snake'
            ? ['0', '1', '2', '3']
            : ['0', '1', '2', '3', 'action']
      await expect(pad.getByRole('button')).toHaveCount(keys.length)
      for (const key of keys) await expect(slot(key)).toHaveAccessibleName(/.+/)
    }
    await measure(kind, enabled)
  }

  async function measure(kind, enabled) {
    // Let the modal finish its entrance without waiting for looping game animations.
    if (kind === 'lobby')
      await get('.modal-games .dialog').evaluate(async (el) => {
        await Promise.allSettled(
          el
            .getAnimations()
            .filter((a) => a.animationName === 'winter-arrive')
            .map((a) => a.finished),
        )
      })
    const tools = get('.wg-games :is(.wg-help,.wg-sound,.wg-normal,.wg-medal,.wg-trophies):visible')
    for (const control of await tools.all()) {
      await expect(control).toBeEnabled()
      await expect(control).toHaveAccessibleName(/\S/)
    }
    await p.evaluate(() =>
      document.fonts.ready.then(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      ),
    )
    // Measure before clicking. Playwright would otherwise auto-scroll a clipped button into view.
    const errors = await p.evaluate(() => {
      const errors = []
      const rect = (el) => el.getBoundingClientRect()
      const game = document.querySelector('.wg-grid,.wg-snake,.wg-catch')
      const controller = document.querySelector('.wg-pad')?.checkVisibility()
        ? document.querySelector('.wg-pad')
        : null
      if (controller) {
        const a = rect(game),
          b = rect(controller)
        if (
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
        )
          errors.push('pad overlaps board')
        if (innerWidth > innerHeight && b.left < a.right - 1)
          errors.push('landscape pad should sit beside the board')
        if (innerWidth <= 390 && b.top < a.bottom - 1)
          errors.push('portrait phone pad should sit below the board')
      }
      for (const cell of game?.querySelectorAll('button') ?? []) {
        const r = rect(cell)
        if (!cell.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) {
          errors.push('unreachable cell ' + cell.getAttribute('aria-label'))
          break
        }
      }
      const dialog = document.querySelector('.modal-games .dialog')
      if (dialog.scrollTop || dialog.scrollLeft) errors.push('dialog scrolled before input')
      if (dialog.scrollHeight > dialog.clientHeight + 2) errors.push('dialog overflows vertically')
      if (dialog.scrollWidth > dialog.clientWidth + 2) errors.push('dialog overflows horizontally')
      const close = rect(dialog.querySelector('.close'))
      for (const button of dialog.querySelectorAll('.wg-bar button,.wg-menu > .wg-sound')) {
        const r = rect(button)
        if (
          Math.min(r.right, close.right) - Math.max(r.left, close.left) > 1 &&
          Math.min(r.bottom, close.bottom) - Math.max(r.top, close.top) > 1
        )
          errors.push(button.className + ' overlaps Close')
      }
      for (const el of dialog.querySelectorAll(
        '.wg-grid,.wg-snake,.wg-catch,.wg-pad,.wg-pad button,.wg-pad-switch,.wg-bar button,.wg-choice,.wg-help,.wg-sound,.wg-modes button,.lights-actions button,.wg-trophies,.wg-back-button,.wg-guide button,.wg-records button,.close',
      )) {
        if (!controller && el.closest('.wg-pad')) continue
        if (el.matches('.wg-help,.wg-sound,.wg-normal,.wg-medal') && !el.getClientRects().length)
          continue
        const r = rect(el)
        const name =
          el.className +
          ' ' +
          (el.dataset.slot ?? el.dataset.kind ?? el.getAttribute('aria-label') ?? '')
        if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
          errors.push(name + ' invisible')
        if (el.matches('.wg-key') && Math.min(r.width, r.height) < 39)
          errors.push('small touch target ' + name)
        if (
          !r.width ||
          !r.height ||
          r.top < -1 ||
          r.left < -1 ||
          r.right > innerWidth + 1 ||
          r.bottom > innerHeight + 1
        )
          errors.push(
            name + ' outside viewport ' + [r.x, r.y, r.width, r.height].map(Math.round).join(','),
          )
        for (let parent = el.parentElement; parent; parent = parent.parentElement) {
          const s = getComputedStyle(parent),
            b = rect(parent)
          if (
            (s.overflowY !== 'visible' && (r.top < b.top - 1 || r.bottom > b.bottom + 1)) ||
            (s.overflowX !== 'visible' && (r.left < b.left - 1 || r.right > b.right + 1))
          ) {
            errors.push(name + ' clipped by ' + parent.className)
            break
          }
        }
        if (
          el.matches('button') &&
          !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        )
          errors.push(name + ' covered')
      }
      return errors
    })
    if (errors.length) issues.push({ label, viewport: p.viewportSize(), kind, enabled, errors })
  }

  async function navigate(columns) {
    const cells = get('.wg-grid button')
    await expect(cells).toHaveCount(columns ** 2)
    const cursor = async (i) => {
      await expect(cells.nth(i)).toHaveAttribute('tabindex', '0')
      await expect(get('.wg-grid button[tabindex="0"]')).toHaveCount(1)
    }
    await cursor(0)
    for (const [key, i] of [
      ['ArrowLeft', 0],
      ['ArrowRight', 1],
      ['s', columns + 1],
      ['a', columns],
      ['w', 0],
      ['d', 1],
      ['ArrowDown', columns + 1],
      ['ArrowUp', 1],
      ['ArrowLeft', 0],
    ]) {
      await press(key)
      await cursor(i)
    }
    for (const [key, i] of [
      [1, 1],
      [2, columns + 1],
      [3, columns],
      [0, 0],
    ]) {
      await hit(slot(key))
      await cursor(i)
    }
  }

  async function checkLights() {
    const actions = get('.lights-actions button')
    await expect(actions).toHaveCount(2)
    const hint = get('.lights-actions [aria-keyshortcuts~="N"]')
    const restore = get('.lights-actions [aria-keyshortcuts="R"]')
    for (const control of [hint, restore]) {
      await expect(control).toBeVisible()
      await expect(control).toHaveAccessibleName(/\S/)
    }
    await expect(restore).toHaveAttribute('aria-disabled', 'true')
    const note = get('.wg-music')
    await expect(note).toHaveAttribute('aria-keyshortcuts', 'Shift+N')
    const musicBefore = await note.getAttribute('aria-pressed')
    await oneMove(() => press('n'), 16)
    await expect(note).toHaveAttribute('aria-pressed', musicBefore)
    const suggested = get('.wg-lights button[data-hint]')
    await expect(suggested).toBeFocused()
    const lamp = await suggested.evaluate((el) => [...el.parentElement.children].indexOf(el))
    const cell = get('.wg-lights button').nth(lamp)
    await hit(hint) // Locate the same lamp without spending a second hint.
    await expect(cell).toBeFocused()
    await oneMove(() => hit(slot('action')), lamp)
    await expect(suggested).toHaveCount(0)
    const lamps = () =>
      get('.wg-lights button').evaluateAll((buttons) =>
        buttons.map((b) => b.getAttribute('aria-pressed')),
      )
    const best = await lamps()
    // Intentionally reverse the last move after the double-tap guard expires.
    await p.waitForTimeout(330)
    await oneMove(() => hit(cell), lamp)
    await expect(restore).toHaveAttribute('aria-disabled', 'false')
    assert.notDeepEqual(await lamps(), best)
    await oneMove(() => hit(restore), 17)
    await expect(restore).toHaveAttribute('aria-disabled', 'true')
    assert.deepEqual(await lamps(), best)
  }

  async function checkCatch() {
    const lanes = get('.wg-catch .catch-lane')
    await expect(lanes).toHaveCount(5)
    const selected = async (lane) => {
      await expect(lanes.nth(lane)).toHaveAttribute('aria-pressed', 'true')
      await expect(get('.catch-lane[aria-pressed="true"]')).toHaveCount(1)
    }
    async function steer(action, lane) {
      await oneMove(action, lane)
      await selected(lane)
    }
    await selected(2)
    await steer(() => hit(slot(3)), 1)
    await steer(() => hit(slot(1)), 2)
    await flip(false)
    await layout('catch', false)
    await steer(() => press('ArrowRight'), 3)
    await steer(() => press('a'), 2)
    await steer(() => hit(lanes.nth(4)), 4)
    await press('ArrowRight') // Edge input must not wrap or send a redundant packet.
    await selected(4)
    const { x, y, width: w, height: h } = await board.boundingBox()
    const from = Math.round(x + w * 0.9)
    const to = Math.round(x + w * 0.1)
    const middle = Math.round(y + h / 2)
    // Start in the current lane and move in a single sample across all five lanes.
    await steer(async () => {
      if (!touch) {
        await p.mouse.move(from, middle)
        await p.mouse.down()
        await p.mouse.move(to, middle)
        await p.mouse.up()
        return
      }
      const client = await p.context().newCDPSession(p)
      const drag = (type, x) =>
        client.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: x == null ? [] : [{ x, y: middle }],
        })
      try {
        await drag('touchStart', from)
        await drag('touchMove', to)
        await drag('touchEnd')
      } finally {
        await client.detach()
      }
    }, 0)
    await flip(true)
    await selected(0)
    await steer(() => hit(slot(1)), 1)
  }

  let rival,
    kind = 'lobby'
  try {
    await p.goto(url)
    await open(touch)
    await press('g')
    await pressed(!touch)
    await press('g')
    await pressed(touch)
    await flip(!touch)
    await measure('lobby', !touch)
    await flip(touch)
    for (const [i, name] of kinds.entries()) {
      kind = name
      if (kind === 'snow') {
        // A second local guest joins immediately, without an eight-second bot countdown.
        const res = await fetch(url + '/api/session', {
          method: 'POST',
          signal: AbortSignal.timeout(5000),
        })
        await res.arrayBuffer()
        rival = io(url, {
          transports: ['websocket'],
          reconnection: false,
          extraHeaders: { Cookie: res.headers.get('set-cookie').split(';')[0] },
        })
        await once(rival, 'connect', { signal: AbortSignal.timeout(5000) })
        rival.emit('game:start', 'snow')
      }
      await hit(get('.wg-choice[data-kind="' + kind + '"]'))
      await get('.wg-' + kind).waitFor()
      const starts = () => packets.filter(([event]) => event === 'game:start').length
      assert.equal(starts(), i + 1)
      await layout(kind, touch)
      await flip(!touch)
      await layout(kind, !touch)
      if (kind !== 'snake' && kind !== 'catch') {
        // A hardware keyboard must also work when the pad is hidden.
        if (!touch) await flip(false)
        await press('ArrowRight')
        await expect(get('.wg-grid button').nth(1)).toHaveAttribute('tabindex', '0')
        await press('ArrowLeft')
        await flip(true)
      } else if (touch) await flip(true)
      if (index === 0) {
        await p.setViewportSize({ width: height, height: width })
        await layout(kind, true)
        if (kind === 'lights' || kind === 'catch') {
          await flip(false)
          await layout(kind, false)
          await flip(true)
          await layout(kind, true)
        }
        await p.setViewportSize({ width, height })
        await layout(kind, true)
      }
      if (kind === 'catch') {
        await checkCatch()
      } else if (kind === 'snake') {
        const before = moves().length
        assert.equal(packets.filter(([event]) => event === 'game:start').at(-1)[4], 'local-snake-v1')
        await hit(slot(0))
        await press('d')
        // Layout checks may finish during the countdown. Both slots can
        // still be occupied. Wait for those turns to reach the board before
        // testing the next pair of inputs, regardless of renderer speed.
        await expect(board).toHaveAttribute('data-ack', '2', { timeout: 4000 })
        await expect(get('.wg-turn:not(.wg-danger)')).toHaveCount(0, { timeout: 4000 })
        // Give the five-cell body two straight steps out of the corner.
        // Otherwise left on tick four deliberately bites the starting tail.
        const corner = Number(await board.getAttribute('data-tick'))
        await expect
          .poll(async () => Number(await board.getAttribute('data-tick')))
          .toBeGreaterThanOrEqual(corner + 2)
        await press('ArrowDown')
        await expect(board).toHaveAttribute('data-ack', '3')
        if (touch) {
          // A real touch drag, with the on-screen arrows hidden, should turn only once.
          await flip(false)
          await layout(kind, false)
          const client = await p.context().newCDPSession(p)
          const box = await board.boundingBox()
          const x = Math.floor(box.x + box.width * 0.68),
            y = Math.floor(box.y + box.height * 0.52)
          const drag = (type, dx) =>
            client.send('Input.dispatchTouchEvent', {
              type,
              touchPoints: type === 'touchEnd' ? [] : [{ x: x - dx, y }],
            })
          try {
            await drag('touchStart', 0)
            await drag('touchMove', 20)
            await drag('touchMove', 40)
            await drag('touchEnd', 40)
            await expect(board).toHaveAttribute('data-ack', '4')
          } finally {
            await client.detach()
          }
          await flip(true)
        }
        assert.equal(moves().length, before, 'Local turns must stay on the device')
      } else {
        const cells = get('.wg-grid button')
        await navigate({ memory: 4, snow: 3, match: 6, lights: 3 }[kind])
        if (kind === 'lights') {
          await checkLights()
        } else if (kind === 'memory') {
          await press('ArrowRight')
          await oneMove(async () => {
            await p.keyboard.down('Enter')
            await p.keyboard.down('Enter') // repeated key while held
            await p.keyboard.up('Enter')
          }, 1)
          await expect(cells.nth(1)).toHaveClass(/wg-face/)
          if (index === 0) {
            // A live rotation must retain both the revealed card and the cursor.
            await p.setViewportSize({ width: height, height: width })
            await layout(kind, true)
            await p.setViewportSize({ width, height })
            await expect(cells.nth(1)).toHaveClass(/wg-face/)
            await expect(cells.nth(1)).toHaveAttribute('tabindex', '0')
          }
          await hit(slot(1))
          await oneMove(() => hit(slot('action')), 2)
        } else if (kind === 'match') {
          const group = get('.wg-match button[aria-disabled=false]').first()
          const target = () => group.evaluate((el) => Array.from(el.parentElement.children).indexOf(el))
          await group.focus()
          const original = await board.boundingBox()
          const miss = get('.wg-match button[aria-disabled=true]').first()
          if (await miss.count()) {
            // The cell is intentionally unavailable for scoring. Touch the board here
            // to check the explanation presented for a missed move.
            const { x, y, width: w, height: h } = await miss.boundingBox()
            if (touch) await p.touchscreen.tap(x + w / 2, y + h / 2)
            else await p.mouse.click(x + w / 2, y + h / 2)
            await expect(get('.match-result')).toHaveText(/Нужно три|Find 3/)
            assert.deepEqual(await board.boundingBox(), original, 'Board moved on missed tap')
            await group.focus()
          }
          await oneMove(() => press('Enter'), await target())
          await expect(get('.match-stats span').last()).toContainText('11')
          assert.deepEqual(await board.boundingBox(), original, 'Board moved after scoring')
          // The server enforces a 220 ms delay between match turns.
          await p.waitForTimeout(250)
          await oneMove(() => hit(group), await target())
          await expect(get('.match-stats span').last()).toContainText('10')
        } else {
          const target = get('.wg-target')
          const shoot = async (action, cell) => {
            await target.waitFor()
            await oneMove(action, cell)
            await target.waitFor({ state: 'hidden' })
          }
          await press('ArrowRight')
          if (!touch) await shoot(() => press('Enter'), 1)
          if (index === 0) await shoot(() => hit(slot('action')), 1)
          for (const digit of index === 1 ? [2, 8] : index === 2 ? [3, 9] : [index + 1])
            await shoot(() => press(String(digit)), digit - 1)
          rival.disconnect()
        }
      }
      assert.equal(starts(), i + 1, 'Round restarted while playing')
      if (!touch) await flip(false)
      await hit(get('.wg-bar .btn').first())
      await pressed(touch)
      await expect(choices).toHaveCount(6)
    }
    await flip(!touch)
    await p.reload()
    await open(!touch)
    await choices.first().focus()
    await press('End')
    await expect(choices.last()).toBeFocused()
    await press('Home')
    await expect(choices.first()).toBeFocused()
    await press('ArrowRight')
    await expect(choices.nth(1)).toBeFocused()
    await press('ArrowLeft')
    await press('Enter')
    await layout('memory', !touch)
    await press('Escape')
    await expect(choices.first()).toBeFocused()
    await press('Escape')
    await expect(get('.wg-games')).toHaveCount(0)
    await hit(get('.glass.square').first())
    await pressed(!touch)
    await flip(touch)
    await press('Escape')
    await open(touch)
    await press('Escape')
    const before = moves().length
    await press('ArrowRight')
    await press('d')
    assert.equal(moves().length, before)
    assert.deepEqual(moves(), expected, 'Unexpected packets outside intentional actions')
    console.log(
      label,
      moves().length,
      'moves',
      issues.filter((item) => item.label === label),
    )
  } catch (error) {
    console.error(label, kind, issues)
    throw error
  } finally {
    rival?.disconnect()
    await p.close()
  }
}
