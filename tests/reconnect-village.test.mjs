import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

// Exercise the real inline startup code before a JS bundle is available.
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')
const startup = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, source]) => source)
const script = startup[0] + '\n' + startup.find((source) => source.includes('window.wlgVillage'))

function fixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const narrow = Object.assign(new EventTarget(), { matches: true })
  const window = new EventTarget()
  const styles = new Map()
  const photos = []
  class Image {
    decode() {
      const request = Promise.withResolvers()
      photos.push({ ...request, src: this.src })
      return request.promise
    }
  }
  runInNewContext(script, {
    document: {
      prerendering: true, // Defer the session, as on a prerendered navigation.
      documentElement: { style: { setProperty: styles.set.bind(styles) } },
      querySelector: () => ({ classList: { add() {} } }),
    },
    localStorage: { getItem: (key) => (key === 'theme' ? 'night' : null) },
    window,
    Image,
    matchMedia: () => narrow,
    navigator: { onLine: true },
    setTimeout,
    clearTimeout,
  })
  return {
    show: window.wlgVillage,
    styles,
    photos,
    online: () => window.dispatchEvent(new Event('online')),
    rotate() {
      narrow.matches = !narrow.matches
      narrow.dispatchEvent(new Event('change'))
    },
  }
}

test('React, rotation and theme switches reuse each pending or decoded panorama', async (t) => {
  const { show, photos, styles, rotate } = fixture(t)
  const night = show(false)
  const day = show(true)
  rotate()
  const wide = show(true)
  assert.equal(styles.size, 0)
  photos[0].resolve()
  photos[1].resolve()
  await Promise.all([night, day])
  assert.equal(styles.has('--village-day-wide'), false)
  photos[2].resolve()
  await wide
  assert.equal(styles.get('--village-day-wide'), 'url(/hud/day-wide.webp)')
  rotate()
  assert.equal(show(true), day)
  assert.equal(show(false), night)
  assert.deepEqual(
    photos.map((p) => p.src),
    ['/hud/night.webp', '/hud/day.webp', '/hud/day-wide.webp'],
  )
})

test('a failed panorama retries once, then recovers on reconnect without refreshing another theme', async (t) => {
  const { show, photos, styles, online } = fixture(t)
  photos[0].reject()
  assert.equal(await show(false), false)
  t.mock.timers.tick(2500)
  photos[1].reject()
  assert.equal(await show(false), false)
  t.mock.timers.tick(10000)
  assert.equal(photos.length, 2)
  assert.equal(styles.size, 0)
  online()
  photos[2].resolve()
  assert.equal(await show(false), true)
  const day = show(true)
  photos[3].reject()
  await day
  await show(false)
  t.mock.timers.tick(2500)
  online()
  assert.equal(photos.length, 4)
  assert.equal(styles.size, 1)
})
