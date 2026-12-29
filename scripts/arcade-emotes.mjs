// node scripts/arcade-emotes.mjs against an existing dist. Only the image CDN
// is simulated. The browser, countdown, wave transitions and taps are real.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { expect } from '@playwright/test'
import { io } from 'socket.io-client'
import { createGameServer } from '../server/app.mjs'
import { launchGraphics } from './graphics-browser.mjs'

const local = ['duck', 'deer', 'cat', 'chat', 'heart', 'cookie']
const present = '.catch-drop > .catch-present[data-present]'
const cdn = 'https://static-cdn.jtvnw.net/emoticons/v2/'
function face(name, id, flags = {}) {
  const variant = flags.animated ? 'animated' : 'static'
  return {
    name,
    image: cdn + id + '/' + variant + '/light/3.0',
    key: 'twitch_' + id,
    rarity: 'common',
    price: 36,
    ...flags,
  }
}
const good = ['wlgNyduck', 'wlgNydeer', 'wlgNygift'].map((name, i) => face(name, 'qa' + i))
const missing = face('wlgNyfire', 'missing')
const invalid = [
  face('wlgNyduck', 'old'),
  face('wlgNyball', 'hidden', { hidden: true }),
  face('wlgNyking', 'animated', { animated: true, staticImage: good[1].image }),
]
const globalFace = face('Kappa', 'global')
const extras = [globalFace, ...invalid, missing, ...good]
const art = await Promise.all(
  [1, 2, 3, 4].map((n) => readFile(new URL('../public/art/toy' + n + '.webp', import.meta.url))),
)
const browser = await launchGraphics({ headless: true, software: false, args: ['--mute-audio'] })

async function checkMemoryPair(page) {
  const cards = page.locator('.wg-memory button')
  const seen = new Map()
  async function flip(i) {
    const card = cards.nth(i)
    await page.locator('.wg-memory[aria-busy=false]:not([data-blocked])').waitFor()
    await expect(card).toHaveClass(/wg-back/)
    await card.press('Enter')
    await expect(card).toHaveClass(/wg-face/)
    return card.getAttribute('aria-label')
  }
  // Learn the deck only from visible cards. Match a Twitch pair while it
  // is still on the board, then simulate a late failure of just one copy.
  for (let i = 0; i < 16; i++) {
    const name = await flip(i)
    if (!/^(wlgNy|Kappa)/.test(name)) continue
    if (!seen.has(name)) {
      seen.set(name, i)
      continue
    }
    const first = seen.get(name)
    if (i % 2 === 0 || first !== i - 1) {
      if (i % 2) await flip(i)
      await flip(first)
    }
    const pair = [cards.nth(first), cards.nth(i)]
    for (const card of pair) await expect(card).toHaveClass(/wg-paired/)
    await pair[0].locator('img').dispatchEvent('error')
    const names = ['Алый шар', 'Синий шар', 'Колокольчик', 'Пряник']
    await expect(pair[0].locator('img')).toHaveAttribute('src', /^\/art\/toy[1-4]\.webp$/)
    const src = await pair[0].locator('img').getAttribute('src')
    const index = Number(src.match(/toy(\d)/)[1]) - 1
    for (const card of pair) {
      await expect(card).toHaveAccessibleName(names[index])
      await expect(card).toHaveAccessibleDescription('Пара найдена')
      await expect(card.locator('img')).toHaveAttribute('src', src)
      await card.locator('img').evaluate((img) => img.decode())
    }
    await pair[1].locator('img').dispatchEvent('error')
    for (const card of pair) {
      await expect(card).toHaveAccessibleName('Буква ' + 'ABCD'[index])
      await expect(card).toHaveText('ABCD'[index])
      await expect(card.locator('img')).toHaveCount(0)
    }
    return
  }
  assert.fail('No visible Twitch pair')
}

async function exercise(app, host, scenario) {
  const { id, token } = app.store.login().result
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    locale: 'ru-RU',
    reducedMotion: scenario === 'retry' ? 'reduce' : 'no-preference',
    serviceWorkers: 'block',
  })
  const q = (selector) => page.locator(selector)
  const errors = []
  const requests = new Set()
  const delayed = Promise.withResolvers()
  const optional = new Set()
  let mode = scenario
  let game, peer, message
  page.setDefaultTimeout(9000)
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('websocket', (ws) =>
    ws.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string' && payload.startsWith('42["game",'))
        game = JSON.parse(payload.slice(2))[1]
      if (typeof payload === 'string' && payload.startsWith('42["chat",'))
        message = JSON.parse(payload.slice(2))[1]
    }),
  )
  const back = async () => {
    await q('.wg-back-button').tap()
    await q('.wg-lobby').waitFor()
  }
  async function start(kind) {
    const before = game?.id
    await q('.wg-choice[data-kind=' + kind + ']').tap()
    await q('.wg-' + kind).waitFor()
    assert.equal(game.kind, kind)
    assert.notEqual(game.id, before)
  }
  const author = 'SnowCourierQA'
  const marker = 'PrivateMessageQA'
  async function post(code) {
    // A longer word containing another known emote must not override the exact token.
    const text = marker + ' ' + code + ' prefixwlgNygiftSuffix'
    assert((await peer.timeout(3000).emitWithAck('act', { type: 'chat', text })).ok)
    // The sender's ack alone doesn't prove delivery to the actual game client.
    await expect.poll(() => message?.text, { intervals: [15, 30, 60] }).toBe(text)
    assert.equal(message.name, author)
    assert.notEqual(message.playerId, id)
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
  }
  try {
    await page.context().addCookies([{ name: 'wlgtree', value: token, url: host, httpOnly: true }])
    await page.addInitScript((id) => {
      localStorage.setItem('guide-' + id, '1')
      localStorage.setItem('lang', 'ru')
      localStorage.setItem('virtualPad', 'off')
      localStorage.setItem('paradeMode', 'off')
      localStorage.setItem('arcade-music', 'off')
      localStorage.setItem('arcade-sounds', 'off')
    }, id)
    await page.route('**/*', async (route) => {
      const src = route.request().url()
      const url = new URL(src)
      if (url.origin === host) {
        if (url.pathname.startsWith('/arcade/present-')) {
          optional.add(url.pathname)
          if (mode === 'emergency') return route.abort()
        }
        return route.continue()
      }
      if (!src.startsWith(cdn)) return route.abort()
      requests.add(src)
      const current = mode
      if (current === 'offline' || current === 'emergency') return route.abort()
      if (current === 'switch') await delayed.promise
      const i = good.findIndex((f) => f.image === src)
      // The global image is intentionally faster than all channel emotes.
      if (i >= 0) await sleep(100 + i * 40)
      const unavailable = i < 0 && src !== globalFace.image
      await route
        .fulfill({
          contentType: 'image/webp',
          // Playwright supplies a permissive origin for an empty headers object.
          headers: {
            'Access-Control-Allow-Origin': current === 'retry' ? 'https://other.invalid' : '*',
          },
          status: unavailable ? 404 : 200,
          // Image-only clients can decode a 404 with a valid image body.
          body: unavailable || current === 'corrupt' ? Buffer.from('broken webp') : art[i < 0 ? 3 : i],
        })
        .catch((err) => {
          if (current !== 'switch' && !page.isClosed()) errors.push(err.message)
        })
    })
    await page.goto(host)
    await q('.shortcut.games').tap()
    await q('.wg-choice:enabled').first().waitFor()
    if (scenario === 'memory') {
      await start('memory')
      await checkMemoryPair(page)
      await back()
      assert.deepEqual(errors, [])
      console.log('memory: both cards share a late fallback')
      return
    }
    if (scenario === 'chat') {
      const session = app.store.login().result
      peer = io(host, {
        transports: ['websocket'],
        extraHeaders: { Cookie: 'wlgtree=' + session.token },
        reconnection: false,
      })
      await once(peer, 'connect', { signal: AbortSignal.timeout(6000) })
      assert((await peer.timeout(3000).emitWithAck('act', { type: 'profile', name: author })).ok)
      // Include short-lived popups, hidden labels and attributes on both runs.
      await q('.wg-games').evaluate(
        (root, tokens) => {
          window.catchPrivacy = { rounds: 0, leaks: [] }
          const seen = new WeakSet()
          new MutationObserver(() => {
            const field = root.querySelector('.wg-catch')
            if (!field) return
            if (!seen.has(field)) {
              seen.add(field)
              window.catchPrivacy.rounds++
            }
            const html = field.closest('.wg-stage').outerHTML
            for (const token of tokens) if (html.includes(token)) window.catchPrivacy.leaks.push(token)
          }).observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
        },
        [author, marker, 'prefixwlgNygiftSuffix'],
      )
      await post('wlgNyduck')
    }
    await start('catch')
    if (scenario === 'switch') {
      await expect.poll(() => requests.size).toBeGreaterThan(0)
      await q('.wg-countdown').waitFor()
      await back()
      await start('lights')
      delayed.resolve()
      await sleep(300)
      await expect(q('.wg-lights')).toBeVisible()
      await expect(q(present)).toHaveCount(0)
      requests.clear()
      mode = 'offline'
      await back()
      await start('catch')
    }

    await q('.wg-catch[data-roster="ready"]').waitFor({ timeout: 2900 })
    await expect(q('.wg-countdown')).toBeVisible({ timeout: 500 })
    await expect(q(present)).toHaveCount(3)
    const faces = async () =>
      q(present).evaluateAll((nodes) =>
        nodes.map((node) => {
          const face = node.querySelector('img.catch-face')
          const box = node.querySelector('img.catch-box')
          return {
            name: node.dataset.present,
            src: face?.currentSrc,
            ready: !!(face?.complete && face.naturalWidth),
            box: !!(box?.complete && box.naturalWidth),
          }
        }),
      )
    await expect.poll(async () => (await faces()).filter((f) => f.ready).length).toBe(3)
    if (scenario === 'retry') {
      // The CDN permits <img> but not fetch(). Chrome may reuse the decoded
      // image even with HTTP caching off. Deliver the late error explicitly.
      const lead = q(present).first()
      await expect(lead).toHaveAttribute('data-present', /^wlg/)
      await expect(lead.locator('.catch-face')).toHaveAttribute('src', /^https:/)
      await lead.locator('.catch-face').dispatchEvent('error')
      await expect(lead).toHaveAttribute('data-present', 'gift')
      await expect(lead.locator('.catch-box')).toHaveCount(0)
      await expect.poll(async () => (await faces())[0].ready).toBe(true)
    }
    const before = await faces()
    assert.equal(game.wave, 0)
    assert.ok(optional.size, 'Expected optional local presents during countdown')
    if (scenario === 'empty') assert.equal(requests.size, 0)
    else assert.ok(requests.size, 'Missing CDN attempts in ' + scenario)
    for (const bad of invalid) assert(!requests.has(bad.image), 'Invalid emote requested: ' + bad.name)
    const first = before[0]
    const lane = q('.catch-lane').nth(game.rows[0].lane)
    await expect(lane).toHaveAttribute('data-target', 'gift')
    if (scenario === 'online' || scenario === 'chat') {
      const i = good.findIndex((f) => f.name === first.name)
      assert(i >= 0, 'First gift should be a decoded channel emote: ' + first.name)
      assert(requests.has(missing.image), '404 branch not exercised')
      assert(requests.has(good[i].image))
      assert.match(first.src, /^blob:/)
      assert(first.box)
      await expect(lane).toHaveAccessibleName(new RegExp('\\b' + first.name + '\\b'))
      // A local ornament is also a blob. Compare actual displayed bytes.
      const bytes = await page.evaluate(async (url) => {
        const response = await fetch(url)
        return [...new Uint8Array(await response.arrayBuffer())]
      }, first.src)
      assert(Buffer.from(bytes).equals(art[i]), 'Wrong Twitch image under the correct name')
      for (const gift of before) assert.notEqual(gift.name, missing.name)
      if (scenario === 'chat') {
        assert.equal(first.name, 'wlgNyduck')
        await post('wlgNydeer')
        assert.deepEqual(await faces(), before, 'Chat replaced the active roster')
      }
    } else if (scenario === 'retry') {
      assert.equal(first.name, 'gift')
      assert.match(first.src, /^blob:/)
      await expect(lane).not.toHaveAccessibleName(/wlgNy|Kappa/)
      await expect(q('.catch-notice')).not.toContainText(/wlgNy|Kappa/)
    } else {
      for (const gift of before) {
        if (scenario === 'emergency') assert.equal(gift.name, 'gift')
        else assert(local.includes(gift.name), 'Unexpected fallback: ' + gift.name)
      }
      await expect(lane).not.toHaveAccessibleName(/wlgNy|Kappa/)
    }

    await q('.wg-countdown').waitFor({ state: 'hidden' })
    await lane.tap()
    await expect(q(present).first().locator('img.catch-face')).toBeInViewport({ timeout: 1600 })
    assert.deepEqual(await faces(), before, 'A drop changed after the countdown')
    const popup = q('b.catch-pop')
    // The receipt lasts at most 470 ms. Locator backoff can skip its entire
    // visible lifetime when the first contact takes a couple of seconds.
    await page.waitForFunction(() => document.querySelector('b.catch-pop')?.offsetWidth > 0, undefined, {
      polling: 'raf',
      timeout: 4000,
    })
    assert.equal(game.wave, 1)
    assert.equal(game.caught, 1)
    if (scenario === 'online' || scenario === 'chat' || scenario === 'retry') {
      assert.equal(await popup.getAttribute('data-present'), first.name)
      await expect(popup.locator('img').first()).toBeVisible({ timeout: 450 })
      await expect(popup.locator('img').first()).toHaveAttribute('src', first.src)
    }
    // Both upcoming drops still represent the very same waves after the
    // server advances the three-row preview. Verify URLs as well as names.
    const after = await faces()
    assert.deepEqual(after.slice(0, 2), before.slice(1))
    const next = q('.catch-lane').nth(game.rows[0].lane)
    await expect(next).toHaveAttribute('data-target', 'gift')
    if (after[0].name.startsWith('wlg'))
      await expect(next).toHaveAccessibleName(new RegExp('\\b' + after[0].name + '\\b'))
    if (scenario === 'retry') {
      // Reduced motion still retires the receipt before the second drop.
      await page.waitForFunction(() => document.querySelector('b.catch-pop')?.hidden, undefined, {
        polling: 'raf',
        timeout: 1000,
      })
      assert.equal(game.wave, 1)
    }
    if (scenario === 'online') {
      // The 16th gift is immediately followed by a shield. Both the guest
      // and the guard instructions must survive this particular overlap.
      const guests = new Set()
      for (let wave = 2; wave <= 18; wave++) {
        const current = q('.catch-drop[data-current] [data-cameo]')
        const cameo = await current.evaluateAll((list) => list[0]?.dataset.cameo)
        if (cameo) {
          guests.add(cameo)
          assert(
            await current
              .locator('img.catch-face')
              .evaluate((img) => img.complete && img.naturalWidth > 0),
          )
        }
        await q('.catch-lane').nth(game.rows[0].lane).tap()
        await expect.poll(() => game.wave, { intervals: [30], timeout: 2500 }).toBe(wave)
        if (wave === 17) {
          assert.equal(game.streak, 16)
          await expect(popup).toHaveText(/harronis/, { timeout: 400 })
          await expect(popup).toBeVisible()
          await expect(q('.catch-notice')).toContainText('Щит на 3 волны')
        }
      }
      assert.deepEqual([...guests].sort(), ['dodo', 'gg', 'pizza'])
      assert.equal(game.shield, 3)
      await expect(q('.catch-notice')).toContainText('Ловим рядом')
      await expect(q('.catch-guard')).toBeVisible()
    }
    await back()
    if (scenario === 'chat') {
      await start('catch')
      await q('.wg-catch[data-roster="ready"]').waitFor({ timeout: 2900 })
      const lead = q(present).first()
      await expect(lead).toHaveAttribute('data-present', 'wlgNydeer')
      await expect(q('.catch-lane').nth(game.rows[0].lane)).toHaveAccessibleName(/\bwlgNydeer\b/)
      await q('.wg-countdown').waitFor({ state: 'hidden' })
      await expect(lead.locator('img.catch-face')).toBeInViewport({ timeout: 1600 })
      assert.equal((await faces())[0].name, 'wlgNydeer')
      assert.deepEqual(await page.evaluate(() => window.catchPrivacy), { rounds: 2, leaks: [] })
      await back()
      await q('.modal-games .close').tap()
      await q('.chat-button').tap()
      // The catalog contains an older ID with the same code. Chat and the
      // next run must use the same replacement rather than a stale picture.
      const sentDuck = q('.chat-msg bdi img[alt="wlgNyduck"]').last()
      await expect(sentDuck).toHaveAttribute('src', good[0].image)
      await sentDuck.evaluate((img) => img.decode())
    }
    assert.deepEqual(errors, [])
    console.log(
      scenario,
      before.map((f) => f.name),
      'caught and advanced',
    )
  } finally {
    delayed.resolve()
    peer?.disconnect()
    await page.close()
  }
}

async function suite(catalog, scenarios) {
  const app = createGameServer({ dbPath: ':memory:', extras: catalog, twitch: () => false })
  try {
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    const host = 'http://127.0.0.1:' + app.server.address().port
    for (const scenario of scenarios) await exercise(app, host, scenario)
  } finally {
    app.server.closeAllConnections()
    await app.close()
  }
}

try {
  await suite(extras, ['online', 'retry', 'offline', 'corrupt', 'emergency', 'switch', 'chat', 'memory'])
  await suite([], ['empty'])
} finally {
  await browser.close()
}
