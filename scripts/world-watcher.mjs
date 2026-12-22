import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'

// Start after the initial GLB downloads. Monitor the real tab without polling
// layout or reading pixels back from the GPU during the burst.
function measureWorld() {
  const view = document.querySelector('.view[data-view="world"]')
  const canvas = view.querySelector('.winter-fir canvas')
  const gl = canvas.getContext('webgl2')
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  const data = (window.rush = {
    renderer: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
    frames: [],
    tasks: null,
    draws: [],
    errors: [],
  })
  let calls = 0
  for (const key of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
    const draw = gl[key].bind(gl)
    gl[key] = (...args) => {
      calls++
      draw(...args)
    }
  }
  canvas.addEventListener('webglcontextlost', () => data.errors.push('WebGL context lost'))
  if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
    data.tasks = []
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) data.tasks.push(entry.duration)
    }).observe({ type: 'longtask' })
  }
  let previous
  function frame() {
    const now = performance.now()
    if (previous !== undefined) data.frames.push(now - previous)
    previous = now
    if (calls) data.draws.push(calls)
    calls = 0
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)

  // A copy may wait for its first model, but must never disappear once hung.
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes') {
        const node = record.target
        if (node.dataset.ornament && record.oldValue && !node.dataset.solid)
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
    attributeFilter: ['data-solid'],
    attributeOldValue: true,
  })
}

export async function watchWorld(url, cookie, stats) {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.match(cookie, /^wlgtree=[^;\s]+$/)
  const chrome = process.argv.includes('--chrome')
  const phone = process.argv.includes('--phone')
  const browser = await chromium.launch({
    channel: chrome ? 'chrome' : undefined,
    args: chrome ? ['--enable-gpu', '--use-angle=d3d11'] : ['--enable-unsafe-swiftshader'],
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
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === url ? route.continue() : route.abort(),
    )
    await page.routeWebSocket(
      (ws) => new URL(ws).host !== new URL(url).host,
      (ws) => ws.close(),
    )
    const errors = []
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
    await page.evaluate(measureWorld)
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())))
    return {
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
          .evaluateAll((nodes) => nodes.map(({ dataset: d }) => [d.ornament, d.shape, d.solid]))
        assert.deepEqual(
          actual,
          items.map(({ id, shape = 'classic' }) => [String(id), shape, shape]),
        )
        assert.deepEqual([...errors, ...(await page.evaluate(() => window.rush.errors))], [])
        console.log({
          browserContribution: contribution,
          solid: actual.length,
          clientsAndSceneMs: Math.round(performance.now() - started),
        })
      },
      async report() {
        const { renderer, frames, tasks, draws, errors: lost } = await page.evaluate(() => window.rush)
        assert.deepEqual([...errors, ...lost], [])
        assert(frames.length && draws.length, 'No WebGL frames sampled')
        console.log({
          renderer,
          phone,
          rafMs: stats(frames),
          pausesOver100ms: frames.filter((t) => t > 100).length,
          longTasksMs: tasks && stats(tasks),
          drawCallsPerActiveFrame: stats(draws),
        })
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
