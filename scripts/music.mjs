// Run after a Vite build. Use real MP3 decoding and ended events. Only the speakers are muted.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { tracks } from '../src/music/tracks.js'

const playlist = new Map(tracks.map((track) => ['/music/' + track.id + '.mp3', track]))
expect(tracks).toHaveLength(10)
expect(playlist.size).toBe(10)
const browser = await launchGraphics({
  headless: true,
  args: ['--mute-audio'],
})
const app = createGameServer({ dbPath: ':memory:', twitch: () => false })
const errors = []

async function check(origin, phone) {
  const page = await browser.newPage({
    viewport: phone ? { width: 320, height: 480 } : { width: 1366, height: 768 },
    isMobile: phone,
    hasTouch: phone,
    reducedMotion: 'reduce',
  })
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(7500)
  const requests = []
  const models = new Set()
  const delayed = Promise.withResolvers()
  let failure = null
  let broken, previousPath
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname.startsWith('/music/') && url.pathname.endsWith('.glb')) {
      models.add(url.pathname)
      if (phone) return route.fulfill({ status: 503, body: '' })
    }
    if (url.pathname.startsWith('/music/') && url.pathname.endsWith('.mp3')) {
      requests.push(url.pathname)
      // A decoder may make several Range requests for one source.
      if (failure === 'one' && url.pathname !== previousPath) broken ??= url.pathname
      if (failure === 'slow' || failure === 'all' || url.pathname === broken) {
        if (failure === 'slow') await delayed.promise
        return route.fulfill({ status: 503, body: '' })
      }
    }
    return route.continue()
  })
  await page.addInitScript((phone) => {
    localStorage.setItem('paradeMode', 'off')
    if (phone) {
      localStorage.setItem('lang', 'en')
      Object.defineProperty(navigator, 'connection', { value: { saveData: true } })
    }
    window.earlySurfaces = []
    window.graphicsPreferences = new Set()
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      const context = getContext.call(this, type, ...args)
      if (type === 'webgl2' && args[0]) window.graphicsPreferences.add(args[0].powerPreference)
      if (type === 'webgl2' && !this.isConnected && context) window.earlySurfaces.push(this)
      return context
    }
    window.players = new Set()
    window.ends = 0
    window.attempts = []
    const play = HTMLAudioElement.prototype.play
    HTMLAudioElement.prototype.play = function (...args) {
      if (!players.has(this)) {
        players.add(this)
        this.addEventListener('ended', () => window.ends++, true)
      }
      attempts.push(new URL(this.src).pathname)
      window.track = this
      return play.apply(this, args)
    }
  }, phone)
  const toggle = page.locator('.music-toggle')
  const plaque = page.locator('.music-title')
  const horn = page.locator('.gramophone')
  const body = page.locator('.gramophone-body')
  const next = page.locator('.music-next')
  const library = page.locator('.music-library')
  const dialog = page.locator('dialog.music-dialog')
  const songs = dialog.locator('.music-song')
  const selected = dialog.locator('.music-song[aria-current="true"]')
  const play = dialog.locator('.music-play')
  const skip = dialog.locator('.music-skip')
  const close = dialog.locator('.music-close')
  const wide = () => page.viewportSize().width >= 740
  const point = (control) => (phone ? control.tap() : control.click())
  const labels = phone ? ['Play music', 'Pause music'] : ['Включить музыку', 'Выключить музыку']
  const activate = (control = toggle) => (phone ? control.tap() : control.press('Enter'))
  async function button(on) {
    await expect(toggle).toBeInViewport({ ratio: 0.99 })
    await expect(toggle).toBeEnabled()
    await expect(toggle).toHaveAttribute('aria-pressed', String(on))
    await expect(horn).toHaveAttribute('aria-pressed', String(on))
    await expect(toggle).toHaveAccessibleName(labels[+on])
    await expect(library).toBeInViewport({ ratio: 0.99 })
    await expect(library).toHaveAccessibleName(/\S/)
    if (!on || !wide()) await expect(next).toBeHidden()
  }
  async function silent() {
    await expect(page.locator('.avatar')).toBeVisible()
    await button(false)
    await expect(toggle).toHaveAccessibleDescription(phone ? 'Holiday jazz' : 'Новогодний джаз')
    expect(await page.evaluate(() => players.size)).toBe(0)
    expect(requests).toEqual([])
  }
  const time = () => page.evaluate(() => track.currentTime)
  const paused = () => page.waitForFunction(() => [...players].every((audio) => audio.paused))
  async function playing(previous = '', after = 0) {
    await page.waitForFunction(
      ({ previous, after }) =>
        window.track?.currentSrc &&
        new URL(track.currentSrc).pathname !== previous &&
        !track.paused &&
        track.readyState >= 2 &&
        track.currentTime > after + 0.06,
      { previous, after },
    )
    const path = await page.evaluate(() => new URL(track.currentSrc).pathname)
    expect(playlist.has(path), path).toBe(true)
    const title = playlist.get(path)[phone ? 'en' : 'ru']
    // A native modal makes the header inert until it closes.
    if (!(await dialog.isVisible())) {
      await button(true)
      await expect(toggle).toHaveAttribute('aria-busy', 'false')
      if (wide()) {
        await expect(next).toBeInViewport({ ratio: 0.99 })
        await expect(next).toBeEnabled()
        await expect(next).toHaveAccessibleName(phone ? 'Next track' : 'Следующий трек')
      }
      await expect(toggle).toHaveAccessibleDescription(title)
      await expect(plaque).toHaveText(title)
    }
    const { seconds } = playlist.get(path)
    const duration = await page.evaluate(() => track.duration)
    expect(Math.abs(duration - seconds), path).toBeLessThan(0.1)
    if (await page.evaluate(() => 'mediaSession' in navigator && 'MediaMetadata' in window)) {
      await expect.poll(() => page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe(title)
    }
    expect(
      await page.evaluate(
        () =>
          !track.loop &&
          !track.muted &&
          track.volume > 0 &&
          [...players].filter((audio) => !audio.paused).length === 1,
      ),
    ).toBe(true)
    return path
  }
  async function dialogLayout() {
    await expect(dialog).toBeVisible()
    await expect(dialog).toBeInViewport({ ratio: 0.99 })
    for (const control of [play, skip, close]) {
      await expect(control).toBeInViewport({ ratio: 0.99 })
      await expect(control).toHaveAccessibleName(/\S/)
    }
  }
  async function openLibrary() {
    await point(library)
    await dialogLayout()
    await expect(songs).toHaveCount(tracks.length)
    const ids = await songs.evaluateAll((rows) => rows.map((row) => row.dataset.track))
    expect(ids.sort()).toEqual(tracks.map((track) => track.id).sort())
  }
  async function checkSelection(path) {
    await expect(dialog).toBeVisible()
    await expect(selected).toHaveCount(1)
    await expect(selected).toHaveAttribute('data-track', playlist.get(path).id)
  }
  async function closeLibrary() {
    await point(close)
    await expect(dialog).toBeHidden()
  }
  async function browseSilently() {
    await openLibrary()
    await expect(selected).toHaveCount(0)
    await songs.last().scrollIntoViewIfNeeded()
    await expect(songs.last()).toBeInViewport({ ratio: 0.99 })
    await dialogLayout()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    if (!phone) {
      await expect(library).toBeFocused()
      await library.press('Enter')
      await dialogLayout()
      await page.mouse.click(2, 2)
      await expect(dialog).toBeHidden()
    }
    await silent()
  }
  async function selectSong() {
    await openLibrary()
    // Pick a row below the fold. A tap on the same row toggles playback.
    const id = await songs.last().getAttribute('data-track')
    const row = dialog.locator('.music-song[data-track="' + id + '"]')
    const path = '/music/' + id + '.mp3'
    await point(row)
    expect(await playing()).toBe(path)
    await checkSelection(path)
    await point(row)
    await paused()
    await checkSelection(path)
    const stopped = await time()
    await point(row)
    expect(await playing('', stopped)).toBe(path)
    await point(play)
    await paused()
    await checkSelection(path)
    await point(play)
    expect(await playing('', await time())).toBe(path)
    await point(skip)
    const other = await playing(path)
    await checkSelection(other)
    await closeLibrary()
    expect(await playing('', await time())).toBe(other)
  }
  const hide = (hidden) =>
    page.evaluate((hidden) => {
      Object.defineProperties(document, {
        hidden: { configurable: true, value: hidden },
        visibilityState: { configurable: true, value: hidden ? 'hidden' : 'visible' },
      })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)

  await page.goto(origin)
  await silent()
  await expect(plaque).toBeHidden()
  const stable = [toggle, library, page.locator('.tree-tabs')]
  const boxes = () => Promise.all(stable.map((el) => el.boundingBox()))
  const baseline = await boxes()
  if (!phone) {
    await toggle.hover()
    await expect(plaque).toBeVisible()
    const box = await plaque.boundingBox()
    expect(box.x).toBeGreaterThan(baseline[1].x)
    expect(box.x + box.width).toBeLessThan(baseline[2].x)
    await page.mouse.move(0, 0)
    await expect(plaque).toBeHidden()
  }
  await page.keyboard.press('Tab')
  await toggle.focus()
  await expect(plaque).toBeInViewport({ ratio: 0.99 })
  await expect(plaque).toBeVisible()
  await expect.poll(boxes).toEqual(baseline)
  await page.locator('.avatar').focus()
  await expect(plaque).toBeHidden()
  await browseSilently()
  failure = 'slow'
  if (phone) await toggle.tap()
  else await toggle.click()

  await expect.poll(() => requests.length).toBeGreaterThan(0)
  await button(true)
  await expect(toggle).toHaveAttribute('aria-busy', 'true')
  await expect.poll(boxes).toEqual(baseline)
  if (phone) await expect(plaque).toBeHidden()
  await activate()
  await button(false)
  await paused()
  failure = null

  delayed.resolve()
  await page.waitForFunction(() => !!track.error)
  await button(false)
  await expect(page.locator('.toast')).toHaveCount(0)

  // A complete outage must stop after one pass, leaving a usable retry button.
  requests.length = 0
  await page.evaluate(() => (attempts.length = 0))
  failure = 'all'
  await activate()
  await expect(page.locator('.toast')).toContainText(phone ? 'Tap again' : 'Нажмите ещё раз')
  await button(false)
  await paused()
  await expect(toggle).toHaveAccessibleDescription(phone ? 'Holiday jazz' : 'Новогодний джаз')
  expect(new Set(requests)).toEqual(new Set(playlist.keys()))
  expect(await page.evaluate(() => attempts.slice().sort())).toEqual([...playlist.keys()].sort())
  failure = null
  await activate()
  await playing()
  // Start with a fresh queue. A manual retry can resume in the middle of a round.
  requests.length = 0
  await page.reload()
  await silent()
  await activate()
  let current = await playing()
  expect(new Set(requests)).toEqual(new Set([current]))
  if (phone) {
    // At 320 px a long balance shares the row with the note and library.
    const purse = page.locator('.purse')
    const normal = await purse.locator('.coins').innerText()
    await purse.evaluate((el) => {
      el.dataset.long = 'true'
      el.querySelector('.coins').lastChild.textContent = '99999999'
    })
    await expect(next).toBeHidden()
    for (const control of [page.locator('.avatar'), purse, toggle, library]) {
      await expect(control).toBeInViewport({ ratio: 0.99 })
      await control.tap({ trial: true })
    }
    await purse.evaluate((el, balance) => {
      delete el.dataset.long
      el.querySelector('.coins').lastChild.textContent = balance
    }, normal)
  }
  const before = await time()
  await page.evaluate(() => {
    window.original = track
    window.interrupted = false
    for (const event of ['pause', 'seeking', 'loadstart']) {
      track.addEventListener(event, () => (window.interrupted = true), { once: true })
    }
  })
  const shared = page.locator('.tree-tabs button').last()
  if (phone) await shared.tap()
  else await shared.click()
  await expect(page.locator('.view')).toHaveAttribute('data-view', 'world')
  expect(await playing('', before)).toBe(current)
  expect(await page.evaluate(() => track === original && !window.interrupted)).toBe(true)
  await hide(true)
  await paused()
  const stopped = await time()
  await hide(false)
  expect(await playing('', stopped)).toBe(current)
  if (phone) await page.setViewportSize({ width: 812, height: 375 })
  if (phone) await toggle.tap()
  else await toggle.press('Space')
  await button(false)
  await paused()
  await hide(true)
  await hide(false)
  await button(false)
  await paused()
  await expect(toggle).toHaveAccessibleDescription(playlist.get(current)[phone ? 'en' : 'ru'])
  const resumed = await time()
  await activate()
  expect(await playing('', resumed)).toBe(current)

  // Seek close to the end, preserving the browser's real pause/ended ordering.
  const round = []
  for (let i = 0; i < playlist.size; i++) {
    round.push(current)
    await page.evaluate(() => {
      track.currentTime = track.duration - 0.18
    })
    await page.waitForFunction((n) => ends >= n, i + 1)
    current = await playing(current)
  }
  expect(round.slice().sort()).toEqual([...playlist.keys()].sort())
  expect(await page.evaluate(() => ends)).toBe(playlist.size)
  expect(await page.evaluate(() => track === original && players.size === 1)).toBe(true)
  await activate(next)
  current = await playing(current)
  if (phone) {
    await page.setViewportSize({ width: 740, height: 375 })
    await expect(next).toBeInViewport({ ratio: 0.99 })
    await page.setViewportSize({ width: 739, height: 375 })
    await expect(next).toBeHidden()
    await page.setViewportSize({ width: 320, height: 480 })
    await openLibrary()
    await checkSelection(current)
    await page.setViewportSize({ width: 568, height: 320 })
    await dialogLayout()
    await songs.last().scrollIntoViewIfNeeded()
    await expect(songs.last()).toBeInViewport({ ratio: 0.99 })
    await dialogLayout()
  }
  previousPath = current
  failure = 'one'
  await point(phone ? skip : next)
  current = await playing(current)
  if (phone) {
    await checkSelection(current)
    await closeLibrary()
    await page.setViewportSize({ width: 320, height: 480 })
  }
  expect(broken).toBeTruthy()
  expect(current).not.toBe(broken)
  await expect(page.locator('.toast')).toHaveCount(0)
  failure = null
  broken = undefined
  await page.evaluate(() => track.pause())
  await button(false)
  await activate()
  expect(await playing()).toBe(current)
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')))
  await paused()
  await button(false)
  await activate()
  await playing()
  requests.length = 0
  await page.reload()
  await silent()
  await selectSong()
  await expect(body).toHaveAttribute('data-render', phone ? 'art' : '3d')
  expect(
    await body.evaluate((el) => ({
      early: window.earlySurfaces.length,
      reused: window.earlySurfaces.includes(el.querySelector('canvas')),
      released: !('wlgSurface' in window),
    })),
  ).toEqual({ early: phone ? 0 : 1, reused: !phone, released: true })
  expect(await page.evaluate(() => [...window.graphicsPreferences])).toEqual([
    phone ? 'default' : 'high-performance',
  ])
  const rims = body.locator('.snow-rim[data-support="foot"]')
  await expect(rims).toHaveCount(phone ? 2 : 4)
  await expect(rims.last()).toBeVisible()
  await expect(rims.last()).toHaveCSS('pointer-events', 'none')
  await expect(rims.last()).toHaveCSS('mask-image', /hollow\.webp/)
  // The brass feet and the scene must sample the same panorama, including
  // when the model cannot load and the padded illustration takes its place.
  await expect(rims.last()).toHaveCSS(
    'background-image',
    await page.locator('.game > .village').evaluate((sky) => getComputedStyle(sky).backgroundImage),
  )
  expect(await rims.last().evaluate((el) => getComputedStyle(el).backgroundSize)).not.toBe('auto')
  // The model's two front soles are at different heights. A transparent
  // margin occupies the first third of each hollow, so measure where
  // opaque snow starts, not just the presence of the mask.
  async function checkFeet() {
    // The camera's drag surface can overlap the instrument on a narrow field.
    const accessible = await horn.evaluate((button) => {
      const { x, y, width, height } = button.getBoundingClientRect()
      return [0.2, 0.5, 0.8].every((u) =>
        button.contains(document.elementFromPoint(x + width * u, y + height / 2)),
      )
    })
    expect(accessible, 'Gramophone button at ' + page.viewportSize().width).toBe(true)
    const depths = await body.evaluate((el) => {
      const box = el.getBoundingClientRect()
      const soles = el.dataset.render === '3d' ? [0.965, 0.929] : [0.964, 0.964]
      const front = [...el.querySelectorAll('.snow-rim')].filter((r) => r.style.zIndex === '2')
      return front.map((r, i) => {
        const rim = r.getBoundingClientRect()
        const overlap = box.top + soles[i] * box.height - rim.top - rim.height * 0.35
        return overlap / box.height
      })
    })
    expect(depths).toHaveLength(2)
    for (const depth of depths) {
      expect(depth, 'Gramophone foot at ' + page.viewportSize().width).toBeGreaterThan(0.035)
      expect(depth).toBeLessThan(0.07)
    }
  }
  // A hollow can cover a foot correctly while copying a different patch
  // of snow. Its 50% + pixel offsets must point to the panorama's centre.
  async function checkSnow() {
    const error = await rims.last().evaluate((el) => {
      const sky = document.querySelector('.game > .village').getBoundingClientRect()
      const box = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      const scale = box.width / parseFloat(style.width)
      function offset(value) {
        const terms = CSSNumericValue.parse(value).toSum('percent', 'px').values
        return (Array.from(terms).find((term) => term.unit === 'px')?.value ?? 0) * scale
      }
      return Math.hypot(
        box.left + box.width / 2 + offset(style.backgroundPositionX) - sky.left - sky.width / 2,
        box.top + box.height / 2 + offset(style.backgroundPositionY) - sky.top - sky.height / 2,
      )
    })
    expect(error, 'Panorama offset at the front foot').toBeLessThan(1)
  }
  const originalViewport = page.viewportSize()
  for (const viewport of [{ width: 1054, height: 901 }, { width: 390, height: 844 }, originalViewport]) {
    const previousWidth = await body.evaluate((el) => getComputedStyle(el).width)
    await page.setViewportSize(viewport)
    await expect(body).not.toHaveCSS('width', previousWidth)
    await checkFeet()
  }
  expect([...models]).toEqual(
    phone
      ? ['/music/gramophone.meshopt.glb', '/music/gramophone.glb']
      : ['/music/gramophone.meshopt.glb'],
  )
  await expect(body.locator('.gramophone-sounds')).toHaveCount(0)
  // A single step keeps the instrument playable. Moving the scene must
  // leave the toolbar in place and the current recording uninterrupted.
  const same = await playing()
  const view = page.locator('.view')
  const initial = await body.boundingBox()
  const toolbar = await boxes()
  const elapsed = await time()
  await view.press('+')
  await expect(view).toHaveAttribute('data-detail')
  await expect.poll(async () => (await body.boundingBox())?.width).toBeGreaterThan(initial.width + 1)
  await expect(horn).toBeInViewport()
  const enlarged = await body.boundingBox()
  const target = await horn.boundingBox()
  expect(enlarged.x + enlarged.width / 2).toBeLessThan(initial.x + initial.width / 2)
  expect(target.x + target.width / 2).toBeCloseTo(enlarged.x + enlarged.width / 2, 0)
  expect(target.y + target.height / 2).toBeCloseTo(enlarged.y + enlarged.height / 2, 0)
  await checkFeet()
  await checkSnow()
  expect(await boxes()).toEqual(toolbar)
  expect(await playing('', elapsed)).toBe(same)
  await point(horn)
  await paused()
  await button(false)
  await expect(view).toHaveAttribute('data-detail')
  await view.press('0')
  await expect(view).not.toHaveAttribute('data-detail')
  await expect.poll(() => body.boundingBox()).toEqual(initial)
  await checkFeet()
  await checkSnow()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(body.locator('img[src$="/sleep.webp"]')).toHaveCount(3)
  await expect(page.locator('.gramophone-place')).toHaveAttribute('data-mode', 'sleeping')
  // Sample real animation boundaries, including a second launch of every
  // sprite. Only the note beginning its next flight should change colour.
  await page.evaluate(() => {
    window.flights = []
    function record(event) {
      if (event.animationName !== 'horn-phrase') return
      const { target } = event
      const notes = [...target.parentNode.children]
      flights.push({
        colours: notes.map((note) => getComputedStyle(note).filter),
        node: notes.indexOf(target),
      })
    }
    document.addEventListener('animationstart', record)
    document.addEventListener('animationiteration', record)
  })
  const held = await time()
  if (phone) await horn.tap()
  else await horn.press('Enter')
  expect(await playing('', held)).toBe(same)
  await expect(page.locator('.gramophone-place')).toHaveAttribute('data-mode', 'playing')
  await expect(body.locator('img[src$="/note.webp"]')).toHaveCount(2)
  await expect(body.locator('img[src$="/sleep.webp"]')).toHaveCount(0)
  await page.waitForFunction(() => flights.length >= 6, null, { timeout: 12000 })
  const flights = await page.evaluate(() => window.flights.slice(0, 6))
  expect(flights.map((item) => item.node)).toEqual([0, 1, 2, 0, 1, 2])
  expect(new Set(flights.map(({ colours, node }) => colours[node])).size).toBe(6)
  for (const [i, { colours, node }] of flights.entries()) {
    if (!i) continue
    for (let j = 0; j < colours.length; j++)
      if (j !== node) expect(colours[j]).toBe(flights[i - 1].colours[j])
  }
  await activate()
  await paused()
  await button(false)
  await expect(page.locator('.gramophone-place')).toHaveAttribute('data-mode', 'sleeping')
  expect(await page.evaluate(() => players.size)).toBe(1)
  await page.close()
}
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const origin = 'http://127.0.0.1:' + app.server.address().port
  await Promise.all([check(origin, false), check(origin, true)])

  expect(errors).toEqual([])
  console.log(
    'Music passed on desktop and phone: gramophone, 3D and fallback, library, shuffle, real endings, skip, recovery, visibility and reload',
  )
} finally {
  await browser.close()
  await app.close()
}
