// Run after npm run build. E.g. node scripts/bench-mobile.mjs --cpu=6 --kbps=720 --latency=210
// --software deliberately uses SwiftShader to find GPU bottlenecks. --prewarm
// throttles only after the town has arrived. --reference tolerates guests
// missing in an older build given with --root=... . No real accounts or data.
// --crowd joins the full tree as the 300th live player. Combine with --taps or --many-emotes.
// --during-load starts while prints are arriving. --playlist=3 plays three acts. --emotes and --many-emotes
// use only local test art and real gameplay rules, never contacting Twitch.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { hardwareRenderer, launchGraphics, softwareRenderer as swift } from './graphics-browser.mjs'
import { installSceneMeter } from './scene-meter.mjs'

const args = process.argv.slice(2)
function option(flag, fallback) {
  const match = args.find((arg) => arg.startsWith('--' + flag + '='))
  return match ? match.slice(flag.length + 3) : fallback
}
const base = resolve(option('root', '.'))
const entry = (path) => import(pathToFileURL(resolve(base, path)).href)
const { createGameServer } = await entry('server/app.mjs')
const { shapes } = await entry('shared/baubles.mjs')
const { scenes } = await entry('src/parade/catalog.js')
const { twitchCatalog } = await entry('server/twitch.mjs')
const { snowCount } = await entry('src/snowfall.js')
const playlist = Number(option('playlist', 0))
assert(Number.isInteger(playlist) && playlist >= 0 && playlist <= scenes.length)
const names = playlist
  ? scenes.slice(0, playlist).map((s) => s.id)
  : option('scenes', 'georgy-toast,keeper-tea,flamingo-dive,airmail-loop,fox-hide').split(',')
const desktop = args.includes('--desktop')
if (desktop) assert(!args.includes('--taps'), 'Touch probes require a touch device')
const cpu = Number(option('cpu', desktop ? 1 : 6))
const kbps = Number(option('kbps', 1200))
const rtt = Number(option('latency', 180))
const width = Number(option('width', desktop ? 1920 : 360)),
  height = Number(option('height', desktop ? 1080 : 800))
const dpr = Number(option('dpr', desktop ? 1 : 2))
const prewarm = args.includes('--prewarm')
const during = args.includes('--during-load')
const reference = args.includes('--reference')
const timeout = Number(option('timeout', reference ? 22000 : 78000))
for (const n of names)
  assert(
    scenes.find((s) => s.id === n),
    n,
  )
for (const v of [cpu, kbps, rtt, width, height, dpr, timeout]) assert(Number.isFinite(v) && v > 0)
const local = resolve(option('build', base))
process.chdir(local)
const extras = await twitchCatalog({ offline: true })
const many = args.includes('--many-emotes')
const recovery = args.includes('--emote-stall') ? 'stall' : args.includes('--emote-recovery')
const emotes =
  many || recovery || args.includes('--emotes') || args.includes('--emote-failure')
    ? await (
        await import('./mobile-emotes.mjs')
      ).localEmotes(extras, args.includes('--emote-failure'), many, recovery)
    : null
const app = createGameServer({ dbPath: ':memory:', extras, twitch: () => false })
let browser
const clients = []
const crowded = args.includes('--crowd')
try {
  const { store } = app
  const players = Array.from({ length: 300 }, () => store.login().result)
  for (const p of players) {
    store.act(p.id, { type: 'feed' })
    store.act(p.id, { type: 'feed' })
  }
  for (const [i, p] of players.slice(0, 150).entries()) {
    const key = emotes?.expected[i].key ?? 'toy' + (1 + (i % 6))
    const item = store.act(p.id, { type: 'buy', key }).result
    store.act(p.id, { type: 'place', id: item.id, x: 0.5, y: 0.55, shape: shapes[i % shapes.length] })
    store.act(p.id, { type: 'share', id: item.id })
  }
  const world = store.world()
  assert.equal(world.items.length, 150)
  assert.equal(new Set(world.items.map((i) => i.authorId)).size, 150)
  assert.equal(new Set(world.items.map((i) => i.shape)).size, 7)
  const expected = world.items.map((i) => [i.id, i.shape])
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  const url = 'http://127.0.0.1:' + app.server.address().port
  if (crowded) {
    const { joinSpectators } = await import('./spectators.mjs')
    await joinSpectators(
      url,
      players.filter((p) => p !== players[290]),
      clients,
    )
  }
  browser = await launchGraphics({
    channel: swift ? undefined : 'chrome',
    args: ['--mute-audio', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  const page = await browser.newPage({
    locale: 'ru-RU',
    viewport: { width, height },
    deviceScaleFactor: dpr,
    hasTouch: !desktop,
    isMobile: !desktop,
    reducedMotion: 'no-preference',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(Math.max(timeout, 120000))
  const issues = []
  const meters = new Map()
  const { installFirMeter } = await import('./world-watcher.mjs')
  page.on('worker', (worker) => {
    meters.set(
      worker,
      worker.evaluate(installFirMeter).catch(() => false),
    )
    worker.on('close', () => meters.delete(worker))
  })
  let received = false
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).host !== new URL(url).host) return
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string' && payload.startsWith('42["state",')) received = true
    })
    socket.on('close', () => issues.push('WebSocket disconnected'))
  })
  page.on('pageerror', (e) => issues.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'warning' && /scene|frames|model/i.test(m.text()))
      console.log('warning', m.text().slice(0, 180))
  })
  await page.context().addCookies([{ url, name: 'wlgtree', value: players[290].token }])
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  let wire = 0
  cdp.on('Network.loadingFinished', ({ encodedDataLength }) => {
    wire += encodedDataLength
  })
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })
  const network = (speed) =>
    cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: speed ? rtt : 0,
      downloadThroughput: speed ? speed * 125 : -1,
      uploadThroughput: speed ? speed * 60 : -1,
      connectionType: 'cellular3g',
    })
  const meter = desktop ? await (await import('./desktop-meter.mjs')).desktopMeter(browser) : null
  const activate = (locator) => (desktop ? locator.click() : locator.tap())
  if (!desktop) await network(prewarm ? 0 : kbps)
  await page.addInitScript(installSceneMeter)
  const printed = emotes ? emotes.expected.filter((e) => !e.animated).length - emotes.opaque : 150
  await page.addInitScript(probe, printed)
  console.log(
    'profile',
    JSON.stringify({
      browser: browser.version(),
      args,
      cpu,
      kbps: desktop ? null : kbps,
      rtt: desktop ? null : rtt,
      width,
      height,
      dpr,
      swift,
      prewarm,
      world: world.height,
    }),
  )
  await page.goto(url + '/?stream=1', { waitUntil: 'domcontentloaded' })
  const view = page.locator('.view[data-view="world"]')
  const verify = async () => {
    assert.deepEqual(
      await view
        .locator('.hanging')
        .evaluateAll((ns) => ns.map((n) => [n.dataset.ornament, n.dataset.solid])),
      expected,
    )
    assert.equal(await page.locator('.falling-snow img').count(), snowCount(1, width, height))
    assert.equal(await view.locator('.hanging[data-projected]').count(), printed)
    if (emotes) assert.equal(await view.locator('.hanging[data-waiting-print]').count(), 0)
    if (emotes)
      emotes.verify(
        await view.locator('.hanging').evaluateAll((nodes) =>
          nodes.map((node) => {
            const face = node.querySelector('img.bauble-face')
            return [
              face.currentSrc,
              !!face.getClientRects().length,
              face.complete && face.naturalWidth > 0,
            ]
          }),
        ),
      )
    assert.equal(await view.locator('.winter-star[data-solid="community"]').count(), 1)
    assert(received, 'No state received from the game socket')
    assert.equal(await page.locator('.offline').count(), 0)
    assert.deepEqual(issues, [])
  }
  await page.waitForFunction(
    () =>
      document.querySelectorAll('.view[data-view="world"] .hanging[data-solid]').length === 150 &&
      !document.querySelector('.offline'),
  )
  if (recovery) await emotes.recover(page)
  const finished = async () => {
    await page.waitForFunction(
      () =>
        window.mobileReady.motifs &&
        window.mobileReady.online &&
        window.mobileReady.star &&
        window.mobileReady.presents &&
        window.mobileReady.snow,
    )
    await page.waitForLoadState('networkidle')
  }
  if (during) await page.waitForFunction(() => window.mobileReady.online && window.mobileReady.snow)
  else await finished()
  const setup = await page.evaluate(() => {
    const c = document.querySelector('.winter-fir canvas')
    const threaded = c.hasAttribute('data-worker')
    const gl = threaded ? null : c.getContext('webgl2')
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    const cold = ['navigation', 'resource']
      .flatMap((type) => performance.getEntriesByType(type))
      .filter((file) => file.transferSize)
    return {
      threaded,
      readyMs: Math.max(...Object.values(window.mobileReady)),
      phases: window.mobileReady,
      tree: [c.width, c.height],
      coldKB: Math.round(cold.reduce((sum, f) => sum + f.encodedBodySize, 0) / 1000),
      requests: cold.length,
      firstPaintMs: Math.round(
        performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0,
      ),
      snow: document.querySelectorAll('.falling-snow img').length,
      renderer: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
    }
  })
  let fir
  if (setup.threaded) {
    for (const [worker, installed] of meters)
      if (await installed) {
        assert(!fir, 'Multiple active trees')
        fir = worker
      }
    assert(fir, 'No running tree worker')
    setup.renderer = await fir.evaluate(() => self.firSample.renderer)
  }
  if (!swift) assert(hardwareRenderer(setup.renderer), 'Unverified tree renderer: ' + setup.renderer)
  console.log(during ? 'partial' : 'full', JSON.stringify({ ...setup, httpKB: Math.round(wire / 1000) }))
  if (!during) await verify()
  if (prewarm && !desktop) await network(kbps)
  // Worker timestamps have their own time origin. Use the same half-open
  // measurement window as the main-thread scene meter.
  const origin = await page.evaluate(() => performance.timeOrigin)
  async function frames(a, b) {
    return fir.evaluate(
      ([from, to]) => self.firSample.draws.filter(([ms]) => ms >= from && ms < to).length,
      [origin + a, origin + b],
    )
  }
  const marks = []
  const start = () => page.evaluate(() => performance.now())
  if (!during) {
    if (desktop) await page.waitForTimeout(1500)
    const idleStart = await start()
    // Opening the Windows counter provider for the first time may take
    // several seconds. Keep enough of the idle window for two readings.
    if (meter) await meter('idle', args.includes('--gpu-counters') ? 8300 : 5000)
    else await page.waitForTimeout(3000)
    const idleEnd = await start()
    const idle = await page.evaluate(([a, b]) => window.readMobile(a, b), [idleStart, idleEnd])
    if (fir) idle.tree = await frames(idleStart, idleEnd)
    console.log('idle', JSON.stringify(idle))
  }
  for (const id of names) {
    const scene = scenes.find((s) => s.id === id)
    let clicked,
      index = marks.length
    if (!playlist || !index) {
      await activate(page.locator('.top .square'))
      await activate(page.locator('[data-parade]'))
      const play = page.locator('button[data-scene="' + (playlist ? 'playlist' : id) + '"]')
      await play.scrollIntoViewIfNeeded()
      index = await page.evaluate(() => window.guestLog.length)
      await activate(play)
      clicked = await page.evaluate(() => window.lastClick)
    } else {
      clicked = await page.evaluate((i) => window.guestLog[i - 1].end, index)
    }
    let started = true
    try {
      await page.waitForFunction((i) => window.guestLog.length > i, index, { timeout })
    } catch (e) {
      if (e.name !== 'TimeoutError') throw e
      started = false
    }
    if (!started) {
      console.log('skipped', id, Math.round((await start()) - clicked))
      if (!reference) throw new Error('Guest never arrived: ' + id)
      await page.keyboard.press('Escape')
      continue
    }
    if (meter) {
      const sample = await meter(id, Math.min(8000, scene.duration * 0.65))
      assert(
        await page.evaluate((i) => !window.guestLog[i].end, index),
        'Guest ended during CPU sample ' + sample.phase,
      )
    }
    await page.waitForFunction((i) => window.guestLog[i].end, index, { timeout: scene.duration + 32000 })
    const row = await page.evaluate(
      ([i, clicked]) => {
        const { id, at, end, actor, snow, endingSnow, flakes, entryPrints, exitPrints } =
          window.guestLog[i]
        const files = performance
          .getEntriesByType('resource')
          .filter((f) => f.startTime >= clicked && f.responseEnd <= end && f.transferSize)
        return {
          id,
          actor,
          snow,
          endingSnow,
          flakes,
          entryPrints,
          exitPrints,
          waitMs: Math.round(at - clicked),
          duration: Math.round(end - at),
          netKB: Math.round(files.reduce((sum, f) => sum + f.encodedBodySize, 0) / 1000),
          load: window.readMobile(clicked, at),
          active: window.readMobile(at, end),
        }
      },
      [index, clicked],
    )
    if (fir) {
      const [at, end] = await page.evaluate(
        (i) => [window.guestLog[i].at, window.guestLog[i].end],
        index,
      )
      row.load.tree = await frames(clicked, at)
      row.active.tree = await frames(at, end)
    }
    console.log('result', JSON.stringify(row))
    assert.equal(row.id, id)
    if (scene.kind === '3d') assert.equal(row.actor, scene.actor)
    const expectedSnow = snowCount(1, width, height)
    // A flake may be between flights for one tick.
    assert(Math.min(row.snow, row.endingSnow) >= expectedSnow - 1, 'Snowfall stopped during ' + id)
    assert(
      row.flakes.moving > 0 && !row.flakes.stopped && row.flakes.minimum > 0,
      'No ongoing snow movement in ' + id,
    )
    if (scene.kind === '3d') {
      assert(row.active.actorFrames >= scene.duration / 1000, 'No sustained live draw calls')
      assert(row.active.actorMax < 2000, 'Actor stopped drawing in ' + id)
    }
    if (row.duration < scene.duration - (scene.id === 'cat-paw' ? 1500 : 500)) {
      if (!reference) throw new Error('Clipped ' + id)
      console.log('clipped', id, row.duration, scene.duration)
    }
    marks.push(row)
    if (!during) await verify()
  }
  if (playlist) {
    await page.keyboard.press('Escape')
    const summary = await page.evaluate(() => {
      const actors = performance
        .getEntriesByType('resource')
        .filter((f) => /\/parade\/.*\.glb/.test(f.name))
      return {
        elapsedMs: Math.round(window.guestLog.at(-1).end - window.lastClick),
        files: actors.map((f) => ({
          name: new URL(f.name).pathname,
          startedUnder: window.guestLog.find((r) => r.at <= f.startTime && f.startTime < r.end)?.id,
          kb: Math.round(f.transferSize / 1000),
        })),
      }
    })
    console.log('playlist', JSON.stringify(summary))
    if (!reference) assert.equal(summary.files.length, new Set(summary.files.map((f) => f.name)).size)
  }
  if (during) {
    await finished()
    console.log('settled', JSON.stringify(await page.evaluate(() => window.mobileReady)))
    await verify()
  }
  if (emotes) {
    const summary = emotes.report()
    console.log('emotes', JSON.stringify(summary))
    if (many && !reference) assert.equal(summary.requests, 150, 'Duplicate remote image request')
    if (args.includes('--verify-animations')) {
      const { inspectAnimatedFaces } = await import('./mobile-emotes.mjs')
      await inspectAnimatedFaces(page, summary.animated)
    }
  }
  if (args.includes('--taps')) {
    const { inspectTaps } = await import('./mobile-taps.mjs')
    await inspectTaps(page, url, world, players)
    await verify()
  }
  if (crowded) assert.equal(clients.filter((c) => c.connected).length, 299)
  if (fir) {
    const { renderer, lost, errors } = await fir.evaluate(() => ({
      ...self.firSample,
      lost: self.firLost(),
    }))
    assert.equal(renderer, setup.renderer)
    assert.equal(lost, false)
    assert.deepEqual(errors, [])
  }
  const problems = await page.evaluate(() => window.mobileIssues)
  assert.deepEqual(problems, [])
  assert.deepEqual(issues, [])
  if (!reference) assert.equal(marks.length, names.length)
  console.log('complete', marks.length, names.length)
} finally {
  await browser?.close()
  for (const client of clients) client.disconnect()
  emotes?.close()
  await app.close()
}

// Keep the actual guest rate separate from the page refresh rate. The game's
// 3D guests pose at 30 Hz; snow and UI can keep compositing at display refresh.
function probe(printed) {
  if (window.top !== window) return
  performance.setResourceTimingBufferSize(2000)
  localStorage.setItem('paradeMode', 'off')
  localStorage.setItem('snow-cover', '100')
  localStorage.setItem('motion', 'on')
  const rows = (window.guestLog = [])
  const issues = (window.mobileIssues = [])
  const tasks = [],
    frames = [],
    guests = [],
    trees = []
  const ready = (window.mobileReady = {})
  let nextPoll = 0
  function markReady(now) {
    // Limit expensive checks to the cold start. A CSS button appearing is not a
    // finished bauble. Wait for the mesh and the print, separately.
    if (now < nextPoll || (ready.motifs && ready.online && ready.star && ready.presents && ready.snow))
      return
    nextPoll = now + 100
    const world = document.querySelector('.view[data-view="world"]')
    if (!world) return
    const check = (name, has) => {
      if (has) ready[name] ??= Math.round(now)
    }
    check('view', true)
    check('online', !document.querySelector('.offline'))
    check('balls', world.querySelectorAll('.hanging[data-solid]').length === 150)
    check(
      'motifs',
      world.querySelectorAll('.hanging[data-projected]').length === printed &&
        (printed === 150 ||
          [...world.querySelectorAll('.hanging:not([data-projected]) img.bauble-face')].every(
            (node) => node.complete && node.naturalWidth,
          )),
    )
    check('star', !!world.querySelector('.winter-star[data-solid="community"]'))
    check('presents', !!world.querySelector('.winter-fir[data-presents="solid"]'))
    const flakes = document.querySelectorAll('.falling-snow img')
    check('snow', flakes.length && [...flakes].every((node) => node.complete && node.naturalWidth))
  }
  window.addEventListener('click', () => (window.lastClick = performance.now()), true)
  window.addEventListener('webglcontextlost', () => issues.push('WebGL lost'), true)
  if (PerformanceObserver.supportedEntryTypes.includes('longtask'))
    new PerformanceObserver((list) => {
      for (const t of list.getEntries()) tasks.push([t.startTime, t.duration])
    }).observe({ type: 'longtask', buffered: true })
  const gl = WebGL2RenderingContext.prototype
  const clear = gl.clear
  let actor, tree
  gl.clear = function (...args) {
    if (this.canvas === tree) trees.push(performance.now())
    return clear.apply(this, args)
  }
  function tick() {
    const now = performance.now()
    frames.push(now)
    markReady(now)
    if (!actor) {
      const layer = document.querySelector('.parade')
      if (layer) {
        actor = layer.querySelector('canvas')
        let stopSnow
        window.observePoses(actor, guests)
        tree = document.querySelector('.winter-fir canvas')
        new MutationObserver(() => {
          const at = performance.now()
          if (layer.dataset.scene) {
            stopSnow = window.watchFlakes()
            rows.push({
              id: layer.dataset.scene,
              at,
              actor: actor.dataset.model,
              snow: window.snowInMotion(),
              entryPrints: document.querySelectorAll('.hanging[data-projected]').length,
            })
          } else if (rows.length) {
            rows.at(-1).end = at
            rows.at(-1).flakes = stopSnow()
            rows.at(-1).endingSnow = window.snowInMotion()
            rows.at(-1).exitPrints = document.querySelectorAll('.hanging[data-projected]').length
          }
        }).observe(layer, { attributes: true, attributeFilter: ['data-scene'] })
        const world = document.querySelector('.view[data-view="world"]')
        if (world)
          new MutationObserver((records) => {
            for (const r of records) {
              if (r.target.dataset.ornament && r.oldValue && !r.target.dataset.solid)
                issues.push('Lost ornament')
              for (const n of r.removedNodes)
                if (n.matches?.('.hanging') || n.querySelector?.('.hanging'))
                  issues.push('Removed ornament')
            }
          }).observe(world, {
            subtree: true,
            attributes: true,
            attributeFilter: ['data-solid'],
            attributeOldValue: true,
            childList: true,
          })
      }
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  window.readMobile = (a, b) => {
    const during = (data) => data.filter((t) => t >= a && t < b)
    const points = (arr) => [a, ...during(arr), b]
    const intervals = (arr) => arr.slice(1).map((v, i) => v - arr[i])
    const framesInRange = intervals(points(frames)).sort((x, y) => x - y)
    const actorFrames = during(guests)
    const gaps = actorFrames.length ? intervals([a, ...actorFrames, b]).sort((x, y) => x - y) : []
    const activeTasks = tasks.filter(([s, d]) => s < b && s + d > a)
    const round = (n) => Math.round(n * 10) / 10
    const percentile = (arr, p) => (arr.length ? round(arr[Math.ceil(arr.length * p) - 1]) : 0)
    return {
      fps: round((1000 * (framesInRange.length - 1)) / (b - a)),
      p95: percentile(framesInRange, 0.95),
      max: percentile(framesInRange, 1),
      over50: framesInRange.filter((t) => t > 50).length,
      over100: framesInRange.filter((t) => t > 100).length,
      longTasks: activeTasks.length,
      blockedMs: window.blockedTime(activeTasks, a, b),
      tree: during(trees).length,
      actorFps: round((1000 * actorFrames.length) / (b - a)),
      actorP95: percentile(gaps, 0.95),
      actorMax: percentile(gaps, 1),
      actorOver100: gaps.filter((t) => t > 100).length,
      actorFrames: actorFrames.length,
      firstPose: actorFrames.length ? round(actorFrames[0] - a) : 0,
    }
  }
}
