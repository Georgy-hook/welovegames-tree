import assert from 'node:assert/strict'
import { hardwareRenderer, launchGraphics, softwareRenderer } from './graphics-browser.mjs'
import { defaultLook } from '../shared/baubles.mjs'
import { snowCount } from '../src/snowfall.js'
import { installSceneMeter, fullTreeInterval } from './scene-meter.mjs'

// Playwright can attach after the OffscreenCanvas has its context. Observe
// both creation and real draw receivers, never create a second test context.
export function installFirMeter() {
  const worker = typeof DedicatedWorkerGlobalScope !== 'undefined'
  if (worker && self.name !== 'weloveyolki-fir') return false
  const data = (self.firSample = { draws: [], errors: [] })
  let calls = 0
  let context, submitted
  function count() {
    // Record the first submission, not the later callback that closes the
    // bucket. Worker and page performance.now() have different origins.
    if (calls++ === 0) submitted = performance.timeOrigin + performance.now()
  }
  function sample() {
    if (calls) data.draws.push([submitted, calls])
    calls = 0
  }
  function observe(gl) {
    if (context === gl) return
    if (context) data.errors.push('Tree WebGL context replaced')
    context = gl
    self.firLost = () => gl.isContextLost()
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    data.renderer = debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
    gl.canvas.addEventListener('webglcontextlost', () => data.errors.push('WebGL context lost'))
    // A batched material submits multiple patches through one extension call.
    const multi = gl.getExtension('WEBGL_multi_draw')
    if (multi) {
      for (const key of [
        'multiDrawArraysWEBGL',
        'multiDrawElementsWEBGL',
        'multiDrawArraysInstancedWEBGL',
        'multiDrawElementsInstancedWEBGL',
      ]) {
        const draw = multi[key]
        multi[key] = function (...args) {
          count()
          return draw.apply(this, args)
        }
      }
    }
  }
  function instrument(target) {
    for (const key of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const draw = target[key]
      target[key] = function (...args) {
        if (worker && this !== context) observe(this)
        count()
        return draw.apply(this, args)
      }
    }
  }
  if (worker) {
    const getContext = OffscreenCanvas.prototype.getContext
    OffscreenCanvas.prototype.getContext = function (...args) {
      const gl = getContext.apply(this, args)
      if (gl && args[0] === 'webgl2') observe(gl)
      return gl
    }
    instrument(WebGL2RenderingContext.prototype)
    // Keep the same position in the rAF queue even if the renderer requests
    // its next frame before drawing this one. Ignore empty frames.
    requestAnimationFrame(function frame() {
      sample()
      requestAnimationFrame(frame)
    })
    return true
  }
  window.watchFir = (canvas) => {
    const gl = canvas.getContext('webgl2')
    observe(gl)
    instrument(gl)
    return sample
  }
}

// Start after the initial GLB downloads. Monitor the real tab without polling
// layout or reading pixels back from the GPU during the burst.
function measureWorld({ withGuest, profile }) {
  const view = document.querySelector('.view[data-view="world"]')
  const canvas = view.querySelector('.winter-fir canvas')
  const worker = canvas.hasAttribute('data-worker')
  const sample = worker ? null : window.watchFir(canvas)
  const data = (window.rush = {
    ...window.firSample,
    start: performance.timeOrigin + performance.now(),
    frames: [],
    tasks: null,
  })
  if (withGuest) {
    data.guest = window.keeperSample
    data.guest.burst = performance.now()
    data.guest.coverage = []
  }
  if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
    data.tasks = []
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) data.tasks.push(entry.duration)
    }).observe({ type: 'longtask' })
  }
  if (profile && PerformanceObserver.supportedEntryTypes.includes('long-animation-frame')) {
    data.slow = []
    const elapsed = () => performance.timeOrigin - data.start
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        const scripts = e.scripts
          .toSorted((a, b) => b.duration - a.duration)
          .slice(0, 3)
          .map((s) => [
            s.sourceURL.split('/').pop(),
            s.sourceFunctionName || s.invoker,
            s.sourceCharPosition,
            Math.round(s.duration),
            Math.round(s.forcedStyleAndLayoutDuration),
          ])
        data.slow.push({
          start: Math.round(e.startTime + elapsed()),
          duration: Math.round(e.duration),
          style: e.styleAndLayoutStart
            ? Math.round(e.startTime + e.duration - e.styleAndLayoutStart)
            : 0,
          scripts,
        })
      }
    }).observe({ type: 'long-animation-frame' })
  }
  let previous
  function frame() {
    const now = performance.now()
    if (previous !== undefined) data.frames.push(now - previous)
    previous = now
    sample?.()
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)

  // A copy may wait for its first model, but must never disappear once hung.
  new MutationObserver((records) => {
    if (withGuest && records.some((record) => record.type === 'attributes')) {
      const row = [
        performance.now(),
        view.querySelectorAll('.hanging[data-solid]').length,
        view.querySelectorAll('.hanging[data-solid][data-projected]').length,
      ]
      const last = data.guest.coverage.at(-1)
      if (!last || last[1] !== row[1] || last[2] !== row[2]) data.guest.coverage.push(row)
    }
    for (const record of records) {
      if (record.type === 'attributes') {
        const node = record.target
        if (
          record.attributeName === 'data-solid' &&
          node.dataset.ornament &&
          record.oldValue &&
          !node.dataset.solid
        )
          data.errors.push('Lost 3D model ' + node.dataset.ornament)
      } else {
        for (const node of record.removedNodes)
          if (node.matches?.('[data-ornament]') || node.querySelector?.('[data-ornament]'))
            data.errors.push('Removed shared copy')
      }
    }
  }).observe(view, {
    subtree: true,
    childList: true,
    attributeFilter: withGuest ? ['data-solid', 'data-projected'] : ['data-solid'],
    attributeOldValue: true,
  })
  return { worker, renderer: data.renderer }
}

export async function watchWorld(url, cookie, stats) {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.match(cookie, /^wlgtree=[^;\s]+$/)
  const chrome = process.argv.includes('--chrome')
  const withGuest = process.argv.includes('--busy-phone')
  const phone = withGuest || process.argv.includes('--phone')
  const browser = await launchGraphics({
    channel: chrome ? 'chrome' : undefined,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  })
  try {
    const page = await browser.newPage({
      locale: 'en-US',
      serviceWorkers: 'block',
      reducedMotion: 'no-preference',
      viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 768 },
      isMobile: phone,
      hasTouch: phone,
      deviceScaleFactor: phone ? 2 : 1,
    })
    await page.context().addCookies([{ url, name: 'wlgtree', value: cookie.slice('wlgtree='.length) }])
    if (withGuest) {
      // Retain Chrome's real cache. A Playwright route would disable it.
      page.setDefaultTimeout(90000)
      const session = await page.context().newCDPSession(page)
      await session.send('Network.enable')
      await session.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 210,
        downloadThroughput: 90000,
        uploadThroughput: 45000,
        connectionType: 'cellular3g',
      })
      await session.send('Emulation.setCPUThrottlingRate', { rate: 6 })
      await page.addInitScript(installSceneMeter)
      await page.addInitScript(() => {
        localStorage.setItem('motion', 'on')
        localStorage.setItem('paradeMode', 'off')
        localStorage.setItem('snow-cover', '100')
      })
    } else {
      await page.route('**/*', (route) =>
        new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
      )
    }
    // Avoid Playwright's injected WebSocket shim when measuring native
    // input. It relays even local packets via the busy load generator.
    // The test server disables Twitch and DNS is restricted to loopback.
    if (!process.argv.includes('--native-socket')) {
      await page.routeWebSocket(
        (ws) => new URL(ws).host !== new URL(url).host,
        (ws) => ws.close(),
      )
    }
    const errors = []
    const meters = new Map()
    await page.addInitScript(installFirMeter)
    page.on('worker', (worker) => {
      // A short-lived unrelated worker may close before evaluation.
      meters.set(
        worker,
        worker.evaluate(installFirMeter).catch(() => false),
      )
      worker.on('close', () => meters.delete(worker))
    })
    page.on('pageerror', (err) => errors.push(err.message))
    let connected = false
    page.on('websocket', (socket) => {
      socket.on('framereceived', ({ payload }) => {
        if (typeof payload === 'string' && payload.startsWith('42["state",')) connected = true
      })
      socket.on('close', () => errors.push('WebSocket disconnected'))
    })
    await page.goto(url + '/?stream=1', { waitUntil: 'domcontentloaded' })
    const world = page.locator('.view[data-view="world"]')
    // The test server is offline. Keep the local game chat visible on desktop.
    if (!phone) await page.locator('.chat-dock .switch button').first().click()
    await world.locator('.winter-star[data-solid="community"]').waitFor()
    await world.locator('.winter-fir:not([data-waiting]) canvas').waitFor()
    await page.locator('.offline').waitFor({ state: 'hidden' })
    // Let the 1.1 s opening animation finish before players add the first toys.
    await page.waitForTimeout(1500)
    if (!phone) {
      const gift = await page.locator('.hourly').boundingBox()
      const dock = await page.locator('.chat-dock').boundingBox()
      assert(dock.y - gift.y - gift.height > 12, 'Chat frame covers the gift label')
    }
    assert(connected, 'Missing initial Socket.IO state')
    if (withGuest) {
      await page.waitForLoadState('networkidle')
      await page.locator('.top .square').tap()
      await page.locator('[data-parade]').tap()
      // Attach before the button is pressed. Waiting for a visible canvas
      // here would omit the entrance on a busy, throttled main thread.
      await page.evaluate(() => {
        const layer = document.querySelector('.parade')
        const guest = (window.keeperSample = { poses: [] })
        let stopSnow
        window.observePoses(layer.querySelector('canvas'), guest.poses)
        const observer = new MutationObserver(() => {
          if (layer.dataset.scene === 'keeper-tea' && !guest.started) {
            guest.started = performance.now()
            guest.snow = window.snowInMotion()
            stopSnow = window.watchFlakes()
          } else if (guest.started && !layer.dataset.scene) {
            guest.ended = performance.now()
            guest.flakes = stopSnow()
            guest.snow = Math.min(guest.snow, window.snowInMotion())
            observer.disconnect()
          }
        })
        observer.observe(layer, { attributes: true, attributeFilter: ['data-scene'] })
      })
      await page.locator('button[data-scene="keeper-tea"]').tap()
      // Wait for the first real draw. A locator's increasing retry interval can
      // otherwise let the actor move for half a second before clients arrive.
      await page.waitForFunction(() => {
        const { started, poses } = window.keeperSample
        return started != null && poses.at(-1) >= started
      })
      await page.locator('.parade[data-scene="keeper-tea"] canvas[data-model="keeper"]').waitFor()
      assert.equal(await page.locator('.falling-snow img').count(), snowCount(1, 390, 844))
    }
    const initial = await page.evaluate(measureWorld, {
      withGuest,
      profile: process.argv.includes('--profile-frames'),
    })
    let fir
    if (initial.worker) {
      for (const [worker, installed] of meters) {
        if (await installed) {
          assert(!fir, 'Multiple active fir workers')
          fir = worker
        }
      }
      assert(fir, 'No instrumented fir worker for the transferred canvas')
      initial.renderer = await fir.evaluate(() => self.firSample.renderer)
    }
    if (!softwareRenderer)
      assert(hardwareRenderer(initial.renderer), 'Unverified tree renderer: ' + initial.renderer)
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())))
    const gestures = process.argv.includes('--gestures')
      ? await (await import('./world-gestures.mjs')).watchGestures(page, fir, stats)
      : null
    let expected
    return {
      gestures,
      async check({ height, contribution, items }, started) {
        await page.waitForFunction(
          ({ height, contribution, count }) => {
            const view = document.querySelector('.view[data-view="world"]')
            const parts = document.querySelector('.growth')?.getAttribute('aria-label')?.split(' · ')
            if (!parts || !parts[3]?.endsWith(' ' + contribution)) return false
            const size = parseFloat(parts[2].replace(',', '.'))
            if (size !== (height >= 1000 ? height / 100 : height)) return false
            return view?.querySelectorAll('.hanging[data-solid]').length === count
          },
          { height, contribution, count: items.length },
          { timeout: 15000 },
        )
        const actual = await world
          .locator('.hanging')
          .evaluateAll((nodes) =>
            nodes.map(({ dataset: d }) => [d.ornament, d.shape, d.solid, d.finish]),
          )
        assert.deepEqual(
          actual,
          items.map((item) => {
            const { shape, finish } = defaultLook(item)
            return [String(item.id), shape, shape, finish]
          }),
        )
        assert.deepEqual([...errors, ...(await page.evaluate(() => window.rush.errors))], [])
        expected = actual
        console.log({
          browserContribution: contribution,
          solid: actual.length,
          clientsAndSceneMs: Math.round(performance.now() - started),
        })
      },
      async report() {
        // The guest can keep playing after the last burst. Its own metrics
        // cover that tail, but the fir submission counts stop here.
        const end = await page.evaluate(() => {
          window.rush.burstCount = window.rush.frames.length
          return performance.timeOrigin + performance.now()
        })
        if (withGuest) {
          await page.waitForFunction(() => window.rush.guest.ended, undefined, { timeout: 35000 })
          const prints = world.locator('.hanging[data-solid][data-projected]')
          assert(expected?.length)
          await prints.nth(expected.length - 1).waitFor()
          assert.deepEqual(
            await prints.evaluateAll((nodes) =>
              nodes.map(({ dataset: d }) => [d.ornament, d.shape, d.solid, d.finish]),
            ),
            expected,
          )
        }
        const rush = await page.evaluate(() => {
          const canvas = document.querySelector('.view[data-view="world"] .winter-fir canvas')
          return {
            ...window.rush,
            worker: canvas.hasAttribute('data-worker'),
            lost: window.firLost?.(),
          }
        })
        assert.equal(rush.worker, initial.worker, 'Tree renderer switched during the burst')
        if (fir) {
          const sample = await fir.evaluate(() => ({ ...self.firSample, lost: self.firLost() }))
          assert.equal(sample.renderer, initial.renderer, 'Worker renderer changed during the burst')
          rush.renderer = sample.renderer
          rush.errors.push(...sample.errors)
          rush.lost = sample.lost
          rush.draws = sample.draws
        }
        assert.equal(rush.lost, false, 'WebGL context lost')
        const draws = rush.draws
          .filter(([time]) => time >= rush.start && time <= end)
          .map(([, calls]) => calls)
        if (rush.slow)
          console.log(
            'Longest frames',
            JSON.stringify(rush.slow.sort((a, b) => b.duration - a.duration).slice(0, 10)),
          )
        const { renderer, frames, tasks, errors: lost, guest } = rush
        assert.deepEqual([...errors, ...lost], [])
        assert(frames.length && draws.length, 'No WebGL frames sampled')
        if (withGuest) {
          const burst = frames.slice(0, rush.burstCount)
          const elapsed = guest.ended - guest.started
          console.log({
            duration: Math.round(elapsed),
            rushStart: Math.round(guest.burst - guest.started),
          })
          assert(guest.burst < guest.ended, 'The rush missed the guest')
          const poses = guest.poses.filter((t) => t >= guest.started && t <= guest.ended)
          const times = [guest.started, ...poses, guest.ended]
          const gaps = times.slice(1).map((t, i) => t - times[i])
          console.log({
            profile: '390x844 DPR 2, 6x CPU, 720 kbit/s, 210 ms',
            browser: browser.version(),
            ...fullTreeInterval(guest, expected.length),
            burstRafMs: stats(burst),
            burstPausesOver100ms: burst.filter((t) => t > 100).length,
            flakes: guest.flakes,
            snow: guest.snow,
            guestHz: +((1000 * poses.length) / (guest.ended - guest.started)).toFixed(2),
            guestFrameMs: stats(gaps),
            pausesOver100ms: gaps.filter((t) => t > 100).length,
            printed: await world.locator('.hanging[data-projected]').count(),
          })
        }
        console.log({
          renderer,
          phone,
          rafMs: stats(frames),
          pausesOver100ms: frames.filter((t) => t > 100).length,
          longTasksMs: tasks && stats(tasks),
          drawCallsPerActiveFrame: stats(draws),
        })
        if (withGuest) {
          const samples = [
            guest.started,
            ...guest.poses.filter((t) => t >= guest.started && t <= guest.ended),
            guest.ended,
          ]
          assert(
            guest.ended - guest.started >= 15600,
            'The keeper left before the last half-second of the scene',
          )
          assert(
            samples.length >= 17 && samples.slice(1).every((t, i) => t - samples[i] < 2000),
            'The keeper stopped drawing',
          )
          assert(guest.snow >= snowCount(1, 390, 844) - 1)
          assert(
            guest.flakes.moving > 0 && !guest.flakes.stopped && guest.flakes.minimum > 0,
            'Snow stopped during rush',
          )
          const full = fullTreeInterval(guest, expected.length)
          assert(full.completeMs > 1000, 'The guest and all prints did not overlap for a full second')
          assert.equal(full.printedAtEnd, expected.length)
          assert.equal(full.solidAtEnd, expected.length)
        }
        await gestures?.report()
        if (process.argv.includes('--capture')) {
          await page.screenshot({ path: 'work/world-qa/' + (phone ? 'phone' : 'desktop') + '.png' })
        }
      },
      close: () => browser.close(),
    }
  } catch (error) {
    await browser.close()
    throw error
  }
}
