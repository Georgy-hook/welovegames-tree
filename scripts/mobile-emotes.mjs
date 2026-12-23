import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { readdir, readFile } from 'node:fs/promises'
import sharp from 'sharp'

// Only the benchmark uses this second loopback origin. No CDN calls, tokens,
// store mutations outside the test or fixture files written into dist.
// Repack the game's existing five icon cells as one browser animation.
async function animation(name) {
  const sheet = sharp('dist/hud/motion/' + name)
  const { width, height } = await sheet.metadata()
  assert.equal(width, height * 5)
  const cells = await Promise.all(
    [0, 1, 2, 3, 4].map((i) =>
      sheet
        .clone()
        .extract({ left: i * height, top: 0, width: height, height })
        .resize(112, 112, { kernel: 'nearest' })
        .png()
        .toBuffer(),
    ),
  )
  const image = await sharp(cells, { join: { animated: true } })
    .webp({ lossless: true, delay: [130, 130, 130, 130, 130] })
    .toBuffer()
  assert.equal((await sharp(image).metadata()).pages, 5)
  return image
}

export async function localEmotes(catalog, fail, many, recovery = false) {
  assert(!recovery || (!fail && !many), 'Use the recovery fixture without other failures')
  let offline = recovery
  const pictures = new Map(),
    hits = new Map()
  const available = (await readdir('dist/hud/still')).filter((s) => s.endsWith('.webp')).sort()
  const entries = catalog.filter((e) => e.price <= 150)
  assert(entries.length && entries.length <= available.length)
  const still = [],
    animated = []
  for (const [i, entry] of entries.entries()) {
    const file = available[i]
    const path = '/static/' + file
    pictures.set(path, await readFile('dist/hud/still/' + file))
    if (entry.animated) {
      animated.push(entry)
      pictures.set('/animated/' + file, await animation(file))
    } else still.push(entry)
  }
  assert(still.length && animated.length)
  const files = createServer((req, res) => {
    const data = pictures.get(req.url)
    hits.set(req.url, (hits.get(req.url) ?? 0) + 1)
    if (offline && dropped.has(req.url)) {
      // Simulate a live TCP connection that supplies no image or error.
      if (recovery === 'stall') return
      return res
        .writeHead(503, { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' })
        .end()
    }
    if (!data || (fail && req.url === missing)) return res.writeHead(404).end()
    if (!fail || req.url !== opaque) res.setHeader('Access-Control-Allow-Origin', '*')
    res.writeHead(200, {
      'Content-Type': 'image/webp',
      'Cache-Control': 'public, max-age=3600',
      'Timing-Allow-Origin': '*',
    })
    res.end(data)
  })
  files.listen(0, '127.0.0.1')
  await once(files, 'listening')
  const origin = 'http://127.0.0.1:' + files.address().port
  for (const [i, entry] of entries.entries()) {
    if (entry.animated) entry.staticImage = origin + '/static/' + available[i]
    entry.image = origin + (entry.animated ? '/animated/' : '/static/') + available[i]
  }
  const opaque = new URL(still[0].image).pathname
  const missing = new URL(animated[0].image).pathname
  const interrupted = [still[0], animated[0]]
  const recoverable = animated[1]
  const dropped = new Set([opaque, missing, new URL(animated[0].staticImage).pathname])
  if (recoverable) dropped.add(new URL(recoverable.image).pathname)
  function select(index) {
    const cycle = index % 5
    return cycle === 4
      ? animated[Math.floor(index / 5) % animated.length]
      : still[(4 * Math.floor(index / 5) + cycle) % still.length]
  }
  // Stress material and texture queues with separate cache keys. These
  // are repeated drawings under 150 URLs, not 150 different commissions.
  const expected = Array.from({ length: 150 }, (_, i) => {
    const entry = select(i)
    if (!many) return entry
    const copy = { ...entry, key: 'twitch_fixture_' + i, image: entry.image + '?v=' + i }
    pictures.set(new URL(copy.image).pathname + '?v=' + i, pictures.get(new URL(entry.image).pathname))
    catalog.push(copy)
    return copy
  })
  if (many) assert(!fail, 'Fault injection uses the repeated emote set only')
  return {
    entries,
    expected,
    async recover(page) {
      const fallback = expected.filter((entry) => interrupted.includes(entry)).length
      const frozen = expected.filter((entry) => entry === recoverable).length
      assert(fallback && frozen)
      await page.waitForFunction(
        ({ fallback, frozen, still }) => {
          const faces = [
            ...document.querySelectorAll('.view[data-view="world"] .hanging img.bauble-face'),
          ]
          return (
            faces.length === 150 &&
            faces.every((face) => face.complete && face.naturalWidth) &&
            faces.filter((face) => face.currentSrc.endsWith('/art/toy1.webp')).length === fallback &&
            faces.filter((face) => face.currentSrc === still).length === frozen
          )
        },
        { fallback, frozen, still: recoverable.staticImage },
        { timeout: recovery === 'stall' ? 60000 : 30000 },
      )
      offline = false
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      console.log('recovery', JSON.stringify({ fallback, frozen, stalled: recovery === 'stall' }))
    },
    active: expected.filter((e) => e.animated && (!fail || e !== animated[0])).length,
    opaque: fail ? expected.filter((e) => e === still[0]).length : 0,
    verify(nodes) {
      assert.equal(nodes.length, expected.length)
      for (const [i, [url, visible, loaded]] of nodes.entries()) {
        const entry = expected[i]
        const projected = !entry.animated && (!fail || entry !== still[0])
        assert.equal(!visible, projected, entry.name + ' projection')
        if (visible) {
          assert(loaded, entry.name + ' image')
          assert.equal(url, fail && entry === animated[0] ? entry.staticImage : entry.image)
        }
      }
    },
    report() {
      const counts = [...hits.values()]
      if (many) {
        assert.equal(hits.size, 150, 'Expected 150 unique cache keys')
        for (const entry of expected) {
          const url = new URL(entry.image)
          assert.equal(hits.get(url.pathname + url.search), 1, 'A print was skipped or fetched twice')
        }
      }
      return {
        unique: hits.size,
        requests: counts.reduce((s, n) => s + n, 0),
        statics: [...hits].filter(([url]) => url.startsWith('/static/')).reduce((n, [k, v]) => n + v, 0),
        copies: expected.length,
        animated: this.active,
        opaque: this.opaque,
      }
    },
    close() {
      files.close()
      files.closeAllConnections()
    },
  }
}

// Separate from frame timing. A valid URL doesn't tell us whether the
// native animated face is actually visible over its glass. Pause CSS and
// WAAPI (including snowfall), then inspect the displayed centres in Chrome.
// Use the stationary ornaments as controls in the very same screenshots.
export async function inspectAnimatedFaces(page, expected) {
  assert(expected > 0)
  await page.waitForTimeout(1700)
  const moving = await page.evaluateHandle(() => {
    const active = document.getAnimations().filter((a) => a.playState === 'running')
    for (const a of active) a.pause()
    return active
  })
  try {
    await page.waitForTimeout(200)
    const samples = await page.locator('.view[data-view="world"] .hanging').evaluateAll((nodes) =>
      nodes.map((button) => {
        const face = button.querySelector('img.bauble-face')
        const animated = face.currentSrc.includes('/animated/')
        const r = (animated ? face : button).getBoundingClientRect()
        const size = animated ? Math.min(r.width, r.height) : r.width * 0.32
        const x = r.left + r.width / 2
        const y = r.top + r.height / 2 + (animated ? 0 : r.height * 0.07)
        return {
          x,
          y,
          size,
          animated,
          shape: button.dataset.shape,
          file: face.currentSrc.split('/').at(-1),
        }
      }),
    )
    assert.equal(samples.length, 150)
    assert.equal(samples.filter((s) => s.animated).length, expected)
    const viewport = page.viewportSize()
    const changed = new Set()
    const poses = samples.map(() => [])
    const peak = new Uint16Array(samples.length)
    // An interval that happens to match a multiple of the WebP's period
    // can repeatedly sample the same pose on throttled devices.
    const spacing = [0, 82, 57, 171, 45, 103, 63, 131, 75, 97, 230, 41]
    for (const [i, delay] of spacing.entries()) {
      if (delay) await page.waitForTimeout(delay)
      const png = await page.screenshot({
        animations: 'allow',
        path: process.argv.includes('--capture') ? 'work/print-' + i + '.png' : undefined,
      })
      const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      const ratio = info.width / viewport.width
      for (const [k, { x, y, size }] of samples.entries()) {
        if (changed.has(k)) continue
        // At fit-to-screen the entire face on a star can be 3.7 CSS px.
        // Include both antialiased edges, especially on hollow emotes.
        const left = Math.floor(ratio * (x - size / 2))
        const top = Math.floor(ratio * (y - size / 2))
        const right = Math.ceil(ratio * (x + size / 2))
        const bottom = Math.ceil(ratio * (y + size / 2))
        const stride = 3 * (right - left)
        assert(
          stride >= 6 &&
            bottom - top >= 2 &&
            left >= 0 &&
            top >= 0 &&
            right <= info.width &&
            bottom <= info.height,
        )
        const crop = Buffer.allocUnsafe((bottom - top) * stride)
        for (let row = top; row < bottom; row++) {
          const start = (row * info.width + left) * 3
          data.copy(crop, (row - top) * stride, start, start + stride)
        }
        // The first sample can be a midpoint. Compare complete poses in
        // pairs instead of accumulating noise across unrelated instants.
        for (const reference of poses[k]) {
          let pixels = 0
          for (let p = 0; p < crop.length; p += 3) {
            if (
              Math.abs(crop[p] - reference[p]) +
                Math.abs(crop[p + 1] - reference[p + 1]) +
                Math.abs(crop[p + 2] - reference[p + 2]) >
              36
            )
              pixels++
          }
          peak[k] = Math.max(peak[k], pixels)
          if (pixels >= 2) {
            changed.add(k)
            break
          }
        }
        poses[k].push(crop)
      }
    }
    const animated = samples.filter((s, k) => s.animated && changed.has(k)).length
    const controls = samples.filter((s, k) => !s.animated && !changed.has(k)).length
    console.log(
      'motion',
      JSON.stringify({ animated, expected, controls, still: samples.length - expected }),
    )
    const problems = samples.flatMap((s, k) =>
      s.animated !== changed.has(k) ? [{ index: k, ...s, peak: peak[k] }] : [],
    )
    if (problems.length) console.log('unmatched', JSON.stringify(problems.slice(0, 8)))
    assert.equal(controls, samples.length - expected, 'A stationary control moved during the probe')
    assert.equal(animated, expected, 'An animated face stayed still')
  } finally {
    await moving.evaluate((active) => {
      for (const a of active) if (a.playState === 'paused') a.play()
    })
    await moving.dispose()
  }
}
