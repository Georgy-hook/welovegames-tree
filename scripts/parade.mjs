// Launch against a build in ./dist with an isolated account and the real browser renderers.
import { once } from 'node:events'
import { expect } from '@playwright/test'
import { launchGraphics } from './graphics-browser.mjs'
import { createGameServer } from '../server/app.mjs'
import { branchPoint } from '../server/placement.mjs'
import { scenes } from '../src/parade/catalog.js'
import { pinchTree } from './camera-gestures.mjs'
import { probeTree } from './tree-probe.mjs'

const browser = await launchGraphics({ args: ['--mute-audio'] })
const app = createGameServer({ dbPath: ':memory:', extras: [], twitch: () => false })
const issues = []
try {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  const { store } = app
  const { id, token } = store.login().result
  store.reward(id, 2860)
  for (let i = 0; i < 32; i++) {
    if (i >= 3) store.act(id, { type: 'buy', key: 'food' })
    store.act(id, { type: 'feed' })
  }
  // Snap the test ornaments to the same fixed canopy the browser displays.
  // The account's randomly seeded server tree may have an entirely different
  // set of hooks. Pagoda's right pendant is close to the standing limit.
  const originalMe = store.me
  store.me = (...args) => {
    const tree = { ...originalMe(...args), species: 'fir', seed: 7, crown: 'pagoda' }
    for (const item of tree.items) {
      if (item.x === null) continue
      const { x, y } = branchPoint(tree, item, { x: item.x < 0.5 ? 0.163 : 0.837, y: 0.77 })
      Object.assign(item, { x, y })
    }
    return tree
  }
  for (const x of [0.17, 0.83]) {
    const item = store.act(id, { type: 'buy', key: 'toy1' }).result
    store.act(id, { type: 'place', id: item.id, x, y: 0.77, shape: 'round' })
  }
  const inventory = store.me(id).items
  const page = await browser.newPage({
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'no-preference',
  })
  page.on('pageerror', (err) => issues.push(err.message))
  page.setDefaultTimeout(6000)
  await page.addInitScript(probeTree)
  await page.context().addCookies([{ name: 'wlgtree', value: token, url }])
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()))
  const find = (selector) => page.locator(selector)
  const scene = (key) => find(`button[data-scene="${key}"]`)
  const mode = (key) => find(`button[data-mode="${key}"]`)
  const parade = find('.parade')
  const next = find('[data-next-scene]')
  const stop = find('[data-stop-scenes]')
  const catalog = find('.scene-catalog button')
  const ids = () => catalog.evaluateAll((list) => list.map((el) => el.dataset.scene))
  async function open() {
    await find('.top .square').tap()
    await find('[data-parade]').tap()
    await expect(scene('playlist')).toBeVisible()
  }
  async function active(key) {
    await expect(find('.shade')).toHaveCount(0)
    await expect(parade).toHaveAttribute('data-scene', key)
    await expect(parade).toHaveAttribute('data-side', /^(left|right)$/)
    await expect(parade).toBeVisible()
  }
  async function idle() {
    await expect(parade).toBeHidden()
    await expect(find('.parade[data-scene]')).toHaveCount(0)
    await expect(parade.locator('canvas[data-model], .parade-cast > *')).toHaveCount(0)
    await expect(parade).not.toHaveAttribute('data-front')
    await expect(stop).toBeHidden()
    await expect(next).toBeHidden()
  }
  const requests = []
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/parade/')) requests.push(r.url())
  })
  await page.goto(url)
  await expect(find('.view .hanging')).toHaveCount(2)
  expect(requests).toEqual([])
  await expect(parade).toHaveAttribute('data-scene', /.+/, { timeout: 12500 })
  const autoScene = await parade.getAttribute('data-scene')
  expect(scenes.map((s) => s.id)).toContain(autoScene)
  async function checkProjection(id) {
    await pinchTree(page)
    await active(id)
    const field = await find('.game > .village').boundingBox()
    expect(field.width).toBeGreaterThan(page.viewportSize().width)
    expect(await parade.boundingBox()).toEqual(field)
    if (await find('.falling-snow').count())
      expect(await find('.falling-snow').boundingBox()).toEqual(field)
    await pinchTree(page, false)
    await active(id)
    expect(await parade.boundingBox()).toEqual(await find('.game > .village').boundingBox())
  }
  await checkProjection(autoScene)
  await page.keyboard.press('Escape')
  await idle()
  // An old tab may open Winter scenes for the first time after deployment.
  // The dialog, including its styles, must be available without another chunk.
  const chunks = /\/assets\/[^/]+\.(?:js|css)$/
  const missing = (route) => route.fulfill({ status: 404 })
  await page.route(chunks, missing)
  await open()
  await page.unroute(chunks, missing)
  await expect(mode('normal')).toHaveAttribute('aria-pressed', 'true')
  expect(await ids()).toEqual(scenes.map((s) => s.id))
  const catCard = scene('cat-paw').locator('img')
  await expect
    .poll(() => catCard.evaluate((img) => img.currentSrc))
    .toMatch(/\/parade\/cards\/cat\.webp$/)
  const dialog = page.getByRole('dialog')
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  for (const key of ['rare', 'often', 'off']) {
    await mode(key).tap()
    await expect(mode(key)).toHaveAttribute('aria-pressed', 'true')
  }
  await page.reload()
  const village = find('.game > .village')
  await expect(village).toBeVisible()
  const overview = await village.boundingBox()
  await pinchTree(page)
  await expect.poll(async () => (await village.boundingBox()).width).toBeGreaterThan(overview.width)
  await open()
  await expect(mode('off')).toHaveAttribute('aria-pressed', 'true')
  // Keep the 3x face on a small phone. Lose one optional fox pose:
  // retry that frame at the original size, not the entire sequence.
  const peekStart = requests.length
  const unavailable = '**/parade/peek/9.webp'
  await page.route(unavailable, missing)
  try {
    await scene('fox-hide').tap()
    await active('fox-hide')
    await expect.poll(() => village.boundingBox()).toEqual(overview)
    const fox = parade.locator('img[data-actor=fox]')
    const body = parade.locator('.snowman img').first()
    const gaze = parade.locator('.snowman img').last()
    for (const [width, height] of [
      [320, 568],
      [568, 320],
    ]) {
      await page.setViewportSize({ width, height })
      await expect(fox).toHaveJSProperty('naturalWidth', 144)
      await expect(body).toHaveJSProperty('naturalWidth', 627)
      await expect(gaze).toHaveJSProperty('naturalHeight', 720)
      await expect(body).toBeInViewport()
    }
    const files = requests.slice(peekStart).map((u) => new URL(u).pathname)
    expect(files).toContain('/parade/peek/9.webp')
    expect([...new Set(files.filter((f) => f.startsWith('/parade/fox/')))]).toEqual([
      '/parade/fox/9.webp',
    ])
  } finally {
    await page.unroute(unavailable, missing)
  }
  await page.keyboard.press('Escape')
  await idle()
  await page.setViewportSize({ width: 320, height: 568 })
  await open()
  // Skip the first model before its renderer exists, then lose the idle
  // context. A later playlist entry must still be able to use WebGL.
  const firstFile = '**/parade/georgy.v1.meshopt.glb'
  const gate = Promise.withResolvers()
  await page.route(firstFile, async (route) => {
    await gate.promise
    await route.abort()
  })
  try {
    const pending = page.waitForRequest(firstFile)
    await scene('georgy-toast').click()
    await pending
    const preparing = find('.parade-remote[data-loading]')
    await expect(preparing).toBeVisible()
    await expect(stop).toBeInViewport()
    await expect(next).toBeHidden()
    await stop.tap()
    await expect(preparing).toHaveCount(0)
    await idle()
  } finally {
    gate.resolve()
    await page.unroute(firstFile)
  }
  const standby = parade.locator('canvas')
  const idleLoss = await standby.evaluateHandle((el) =>
    el.getContext('webgl2')?.getExtension('WEBGL_lose_context'),
  )
  if (await idleLoss.evaluate((extension) => !!extension)) {
    const interrupted = await standby.evaluate(
      (el, extension) =>
        new Promise((resolve) => {
          el.addEventListener('webglcontextlost', (event) => resolve(event.defaultPrevented), {
            once: true,
          })
          extension.loseContext()
        }),
      idleLoss,
    )
    expect(interrupted).toBe(true)
    await idleLoss.evaluate((extension) => extension.restoreContext())
    await expect
      .poll(() => standby.evaluate((el) => el.getContext('webgl2').isContextLost()))
      .toBe(false)
  }
  await idleLoss.dispose()
  await open()
  await find('.scene-showcase select').selectOption('cat')
  expect(await ids()).toEqual(scenes.filter((s) => s.actor === 'cat').map((s) => s.id))
  // Autoplay off must still allow explicit previews. Check the actual pendulum reaction.
  await expect(find('.view .hanging[data-solid="round"][data-projected]')).toHaveCount(2)
  for (const zoom of [false, true]) {
    if (zoom) await open()
    await page.evaluate(() => (window.firFrames.wave.length = 0))
    await scene('cat-paw').tap()
    await expect(find('.view[data-detail]')).toHaveCount(0)
    await active('cat-paw')
    const kitten = parade.locator('img[data-actor=cat]')
    await expect(kitten).toBeInViewport()
    await expect(parade).toHaveAttribute('data-front')
    await expect(parade.locator('.snow-contact[data-support="kitten"]')).toHaveCount(1)
    const paw = parade.locator('.snow-rim[data-support="kitten"]')
    await expect(paw).toBeVisible()
    await expect(find('canvas.valley[data-ready]')).toBeVisible()
    await expect(paw).toHaveCSS('background-image', 'none')
    await expect(paw).toHaveCSS('mask-image', /hollow\.webp/)
    await expect(parade).toHaveCSS('mask-image', /blob:/)
    await expect(find('.snow-bed canvas')).toBeVisible()
    await expect.poll(() => kitten.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0)
    // Compare the wide shot and a zoom after the approach. Read the projected GLB and the
    // leading toe on the painted frame, before the next pendulum tick.
    await parade.evaluate((layer) => {
      window.pawHits = []
      const listen = (e) => {
        if (e.detail.kind !== 'paw') return
        document.removeEventListener('fir-cue', listen, true)
        queueMicrotask(() => {
          const kitten = layer.querySelector('img[data-actor=cat]')
          const toy = [...document.querySelectorAll('.view .hanging[data-projected]')].find(
            (el) => el.querySelector('.bauble')?.getAnimations().length,
          )
          const k = kitten.getBoundingClientRect()
          const g = toy.getBoundingClientRect()
          const left = layer.dataset.side === 'left'
          const dx =
            k.left + (k.width * (left ? 275 : 45)) / 320 - (g.left + g.width * (left ? 0.33 : 0.67))
          const dy = k.top + (k.height * 63) / 320 - (g.top + g.height * 0.94)
          window.pawHits.push({ delta: Math.hypot(dx, dy), pose: kitten.src.split('/').pop() })
        })
      }
      document.addEventListener('fir-cue', listen, true)
    })
    if (zoom) {
      await page.waitForFunction(() =>
        /\/cat\/(4|6)\.webp$/.test(document.querySelector('.parade img[data-actor=cat]')?.src),
      )
      const clearing = await find('.view').boundingBox()
      await page.mouse.move(clearing.x + clearing.width / 2, clearing.y + clearing.height * 0.87)
      await page.mouse.wheel(0, -50)
      await expect(find('.view')).toHaveAttribute('data-detail')
      await expect(parade).toHaveCSS('z-index', 'auto')
    }
    await page.waitForFunction(
      () => {
        return (
          document.querySelector('.parade[data-touched=true]') &&
          [...document.querySelectorAll('.hanging .bauble')].some((el) => el.getAnimations().length)
        )
      },
      null,
      { timeout: 7500 },
    )
    const [hit] = await page.evaluate(() => window.pawHits)
    console.log(zoom ? 'Zoomed paw to glass' : 'Wide paw to glass', hit)
    expect(hit.pose).toBe('10.webp')
    expect(hit.delta).toBeLessThan(1)
    await expect
      .poll(() =>
        page.evaluate(() =>
          window.firFrames.wave.some(([, light, flex, mode]) => mode === 2 && light > 0 && flex > 0),
        ),
      )
      .toBe(true)
    await page.keyboard.press('Escape')
    await idle()
    await expect.poll(() => page.evaluate(() => window.firFrames.wave.at(-1)?.[3])).toBe(0)
    await expect
      .poll(() =>
        find('.hanging .bauble').evaluateAll((nodes) => nodes.flatMap((n) => n.getAnimations()).length),
      )
      .toBe(0)
    expect(store.me(id).items).toEqual(inventory)
  }

  await open()
  await scene('playlist').tap()
  await active(scenes[0].id)
  const remote = find('.parade-remote')
  expect(
    await remote.evaluate((el) => {
      const title = el.querySelector('span > span').getBoundingClientRect()
      const frame = el.getBoundingClientRect()
      return (
        title.left >= frame.left &&
        title.right <= frame.right &&
        title.top >= frame.top &&
        title.bottom <= frame.bottom
      )
    }),
  ).toBe(true)
  const firstModel = scenes.findIndex((s) => s.kind === '3d')
  for (let i = 1; i <= firstModel; i++) {
    await next.tap()
    await active(scenes[i].id)
  }
  const canvas = parade.locator('canvas')
  await expect(canvas).toHaveAttribute('data-model', scenes[firstModel].actor)
  if (scenes[firstModel].actor === 'georgy') {
    for (const model of ['cloud', 'georgy']) {
      const variant = model === 'georgy' ? '.v1' : ''
      expect(requests).toContain(url + '/parade/' + model + variant + '.meshopt.glb')
      expect(requests).not.toContain(url + '/parade/' + model + '.glb')
    }
    await expect(parade.locator('img[data-actor=georgy]')).toHaveCount(0)
    await expect(parade.locator('.snow-rim, .snow-spray, .snow-print')).toHaveCount(0)
  }
  await expect(canvas).toBeInViewport()
  // Sample a live frame before the browser clears the transparent WebGL buffer.
  await page.waitForFunction(() => {
    const el = document.querySelector('.parade canvas[data-model]')
    const gl = el?.getContext('webgl2')
    if (!gl || gl.isContextLost()) return false
    const pixels = new Uint8Array(el.width * el.height * 4)
    gl.readPixels(0, 0, el.width, el.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 128) return true
    return false
  })
  await checkProjection(scenes[firstModel].id)
  await expect(canvas).toHaveAttribute('data-model', scenes[firstModel].actor)
  // Synchronous skipping must remove the old 3D canvas immediately, before
  // the next network task starts. The last tap determines the new title.
  await next.evaluate((button) => {
    for (let i = 0; i < 3; i++) button.click()
    if (document.querySelector('.parade[data-scene], .parade canvas[data-model], .parade-cast > *'))
      throw new Error('A previous cast survived a skip')
  })
  await active(scenes[firstModel + 3].id)
  await expect(parade).toHaveCSS('z-index', '-1')
  await expect(parade.locator('img[data-actor=elf]')).toHaveCount(1)
  await expect(parade.locator('canvas[data-model]')).toHaveCount(0)
  // The cutout follows the background even if the device rotates mid-step.
  await page.setViewportSize({ width: 844, height: 390 })
  await expect(parade).toHaveCSS('mask-image', /blob:/)
  await expect(parade).toHaveCSS('mask-size', '100% 100%')
  const boot = parade.locator('.snow-rim[data-support="hero"]')
  await expect(boot).toBeVisible()
  await expect(boot).toHaveCSS('background-image', 'none')
  await expect(find('.snow-bed canvas')).toBeVisible()
  await active('elf-juggle')
  // Leave the snow lane clear on a short phone, even with both playlist
  // buttons. Check the actual typeface in both languages on the folded HUD.
  for (const [width, height, budget] of [
    [640, 360, 235],
    [568, 320, 192],
    [320, 455, 188],
  ]) {
    await page.setViewportSize({ width, height })
    const errors = await remote.evaluate(
      (el, { catalog, budget }) => {
        const probe = el.cloneNode(true)
        probe.style.visibility = 'hidden'
        el.after(probe)
        const title = probe.querySelector('span > span')
        const row = probe.querySelector('span')
        const box = probe.getBoundingClientRect()
        const faults = []
        if (box.width > budget) faults.push(['lane', box.width])
        const check = (name) => {
          const rect = title.getBoundingClientRect()
          if (
            row.scrollWidth > row.clientWidth + 1 ||
            rect.top < box.top ||
            rect.bottom > box.bottom ||
            row.scrollHeight > box.height
          )
            faults.push([name, row.scrollWidth, row.clientWidth, rect.height, row.scrollHeight])
        }
        for (const scene of catalog)
          for (const label of [scene.ru, scene.en]) {
            probe.querySelector('b').textContent = catalog.length + '/' + catalog.length
            title.textContent = label
            check(label)
          }
        probe.dataset.loading = ''
        const progress = probe.querySelector('b')
        progress.textContent = '99%'
        row.append(progress)
        row.prepend(probe.querySelector('button svg').cloneNode(true))
        for (const label of ['Загрузка модели', 'Loading model']) {
          title.textContent = label
          check(label)
        }
        probe.remove()
        return faults
      },
      { catalog: scenes, budget },
    )
    expect(errors).toEqual([])
  }
  await page.setViewportSize({ width: 320, height: 568 })
  await expect(parade).toHaveCSS('mask-image', /blob:/)
  await expect(boot).toHaveCSS('background-image', 'none')
  await stop.tap()
  await idle()

  await page.setViewportSize({ width: 1280, height: 720 })
  await open()
  await scene('playlist').press('Enter')
  await active(scenes[0].id)
  await find('.market').click()
  await expect(find('.modal-shop')).toBeVisible()
  await idle()
  await page.keyboard.press('Escape')
  await expect(find('.shade')).toHaveCount(0)
  await idle()
  await open()
  await scene('random').press('Enter')
  await active(/.+/)
  expect(scenes.map((s) => s.id)).toContain(await parade.getAttribute('data-scene'))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await idle()
  await open()
  await expect(find('.scene-showcase button[data-scene]:enabled')).toHaveCount(0)
  await expect(find('.scene-paused')).toBeVisible()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(scene('playlist')).toBeEnabled()
  await expect(mode('off')).toHaveAttribute('aria-pressed', 'true')
  // A lost context should keep this flight moving on the same side.
  // Some drivers support WebGL without the loss simulation extension.
  const beforeFlight = requests.length
  await scene('airmail-loop').click()
  await active('airmail-loop')
  await expect(canvas).toHaveAttribute('data-model', 'airmail')
  expect(requests.slice(beforeFlight).some((url) => url.includes('/fallback/'))).toBe(false)
  const loss = await canvas.evaluateHandle((el) =>
    el.getContext('webgl2').getExtension('WEBGL_lose_context'),
  )
  if (await loss.evaluate((extension) => !!extension)) {
    const entrance = await parade.getAttribute('data-side')
    // Keep an explicit stop control while the cold backup sheets download.
    const holding = Promise.withResolvers()
    const waitForSheets = '**/parade/fallback/Homeward/*.webp'
    await page.route(waitForSheets, async (route) => {
      await holding.promise
      await route.fallback()
    })
    try {
      await loss.evaluate((extension) => extension.loseContext())
      await expect(find('.parade-remote[data-loading] [data-stop-scenes]')).toBeVisible()
    } finally {
      holding.resolve()
      await page.unroute(waitForSheets)
    }
    const plane = parade.locator('img[data-actor=airmail]')
    await expect(plane).toHaveAttribute('src', /fallback\/Homeward\//)
    await expect(find('.parade-remote[data-loading]')).toHaveCount(0)
    await expect(canvas).not.toHaveAttribute('data-model')
    const x = await plane.evaluate((el) => el.getBoundingClientRect().x)
    await expect.poll(() => plane.evaluate((el) => el.getBoundingClientRect().x)).not.toBe(x)
    await expect(parade).toHaveAttribute('data-side', entrance)
    await loss.evaluate((extension) => extension.restoreContext())
    await expect.poll(() => canvas.evaluate((el) => el.getContext('webgl2').isContextLost())).toBe(false)
    await page.keyboard.press('Escape')
    await idle()
    await open()
    await scene('airmail-loop').click()
    await active('airmail-loop')
    await expect(canvas).toHaveAttribute('data-model', 'airmail')
  }
  await loss.dispose()
  await page.keyboard.press('Escape')
  await idle()
  await open()
  // A device without a second 3D context can still show a pre-rendered flight.
  await page.evaluate(() => {
    const canvas = document.querySelector('.parade canvas')
    canvas.getContext = () => null
  })
  const before = requests.length
  const friend = await scene('fox-hide')
    .locator('img')
    .evaluate((img) => img.src)
  expect(friend).toMatch(/snowman-wink\.webp/)
  await scene('fox-hide').click()
  await active('fox-hide')
  const snowman = parade.locator('.snowman')
  const coat = snowman.locator('img').first()
  const eyes = snowman.locator('img').last()
  await expect(coat).toHaveJSProperty('naturalWidth', 627)
  await expect(coat).toHaveJSProperty('naturalHeight', 627)
  await expect(eyes).toHaveJSProperty('naturalWidth', 165)
  await expect(eyes).toHaveJSProperty('naturalHeight', 720)
  await expect(eyes).toHaveCSS('object-fit', 'cover')
  await expect(eyes).toHaveCSS('width', '55px')
  await expect(eyes).toHaveCSS('height', '40px')
  await expect(parade.locator('img[data-actor=fox]')).toHaveCount(1)
  await expect(parade.locator('img[data-actor=fox]')).toHaveJSProperty('naturalWidth', 320)
  const snowBase = parade.locator('.snow-rim[data-support="snowman"]')
  await expect(snowBase).toBeVisible()
  expect(Number(await snowBase.evaluate((el) => el.style.zIndex))).toBeGreaterThan(
    Number(await snowman.evaluate((el) => el.style.zIndex)),
  )
  await page.keyboard.press('Escape')
  await idle()
  await open()
  await scene('flamingo-glide').click()
  await active('flamingo-glide')
  const fallback = parade.locator('img[data-actor=flamingo]')
  await expect(fallback).toHaveAttribute('src', /fallback\/Cruise-v3\//)
  await expect(fallback).toHaveCSS('object-fit', 'none')
  await expect
    .poll(() =>
      fallback.evaluate((img) => [
        img.naturalWidth,
        img.naturalHeight,
        img.offsetWidth,
        img.offsetHeight,
      ]),
    )
    .toEqual([840, 736, 210, 184])
  const frame = await fallback.getAttribute('src')
  await expect.poll(() => fallback.getAttribute('src')).not.toBe(frame)
  await page.keyboard.press('Escape')
  await idle()
  await page.setViewportSize({ width: 1100, height: 768 })
  await open()
  await canvas.evaluate((el) => {
    el.getContext = () => {
      throw new DOMException('Context disabled by browser policy', 'SecurityError')
    }
  })
  await scene('georgy-nod').click()
  await active('georgy-nod')
  const rider = parade.locator('img[data-actor=georgy]')
  await expect(rider).toHaveCSS('object-fit', 'none')
  await expect(rider).toHaveAttribute('src', /fallback\/Nod-v2\/\d+\.webp/)
  await expect
    .poll(() =>
      rider.evaluate((img) => [img.naturalWidth, img.naturalHeight, img.offsetWidth, img.offsetHeight]),
    )
    .toEqual([704, 600, 176, 200])
  const startCell = await rider.evaluate((img) => img.style.objectPosition)
  await expect.poll(() => rider.evaluate((img) => img.style.objectPosition)).not.toBe(startCell)
  await page.keyboard.press('Escape')
  await idle()
  await find('.chat-button').click()
  await open()
  await scene('keeper-hello').click()
  await active('keeper-hello')
  // The right-hand stop would be behind chat. The keeper must walk into
  // the other clearing, displaying one trimmed pose at a time from the 4 × 3 sheet.
  await expect(parade).toHaveAttribute('data-side', 'left')
  const keeper = parade.locator('img[data-actor=keeper]')
  await expect(keeper).toHaveCSS('object-fit', 'none')
  await expect(parade.locator('.snow-contact[data-support^="model-"]')).toHaveCount(3)
  await expect(parade.locator('.snow-rim[data-support^="model-"]:visible').first()).toBeVisible()
  await expect
    .poll(() =>
      keeper.evaluate((img) => [img.naturalWidth, img.naturalHeight, img.offsetWidth, img.offsetHeight]),
    )
    .toEqual([576, 576, 144, 192])
  await expect(keeper).toHaveAttribute('src', /fallback\/Greet-v2\/\d+\.webp/)
  const cell = await keeper.evaluate((img) => img.style.objectPosition)
  await expect.poll(() => keeper.evaluate((img) => img.style.objectPosition)).not.toBe(cell)
  await find('.chat-dock .close').click()
  await expect(parade).toHaveAttribute('data-side', 'left')
  await page.keyboard.press('Escape')
  await idle()
  expect(requests.slice(before).some((url) => new URL(url).pathname.endsWith('.glb'))).toBe(false)
  // Keep the gift accessible while pinching in either direction on short screens.
  const view = find('.view')
  const gift = find('.shortcut.hourly')
  for (const [width, height] of [
    [844, 390],
    [667, 375],
    [568, 320],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(find('.camera, .tree-pan, .tinsel-quick')).toHaveCount(0)
    await gift.tap({ trial: true })
    await pinchTree(page)
    await gift.tap({ trial: true })
    await view.press('PageUp')
    await expect(view).toHaveAttribute('data-page', '1')
    await pinchTree(page, false)
    await expect(view.locator('.plant')).toBeInViewport({ ratio: 0.99 })
  }
  expect(issues).toEqual([])
  console.log(
    'Parade passed: catalog, preferences, cat and bauble, WebGL, playlist, interruption and reduced motion',
  )
} finally {
  await browser.close()
  await app.close()
}
