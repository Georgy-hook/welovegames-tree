import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

// Exercise the real inline startup code before a JS bundle is available.
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')
const startup = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, source]) => source)
const script = startup[0] + '\n' + startup.find((source) => source.includes('window.wlgVillage'))

function fixture(t, saved = 'manual:0', hour = 13) {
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
    Date: class extends Date {
      getHours() {
        return hour
      }
    },
    localStorage: {
      getItem(key) {
        if (saved === 'blocked') throw new Error('Storage disabled')
        return key === 'valley-time' ? saved : key === 'theme' ? 'night' : null
      },
    },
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

test('The first paint follows local time unless the player explicitly set the dial', (t) => {
  for (const [saved, hour, theme] of [
    [null, 13, 'day'],
    ['0', 12, 'day'],
    ['720', 23, 'night'],
    ['auto', 7, 'day'],
    ['auto', 17, 'night'],
    ['manual:719', 1, 'day'],
    ['manual:0', 13, 'night'],
    ['manual:1439', 11, 'night'],
    ['manual:1500', 8, 'day'],
    ['blocked', 10, 'day'],
  ]) {
    const { photos } = fixture(t, saved, hour)
    assert.equal(photos[0].src, '/valley/' + theme + '.webp', String(saved))
    t.mock.timers.reset()
  }
})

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
  assert.equal(styles.get('--village-day-wide'), 'url(/valley/day-wide.webp)')
  rotate()
  assert.equal(show(true), day)
  assert.equal(show(false), night)
  assert.deepEqual(
    photos.map((p) => p.src),
    ['/valley/night.webp', '/valley/day.webp', '/valley/day-wide.webp'],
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
