import test from 'node:test'
import assert from 'node:assert/strict'
import { artConnection, remoteQueue } from '../src/tree/remoteArt.js'

class Photo extends EventTarget {
  getAttribute(k) {
    return this[k]
  }
  removeAttribute(k) {
    delete this[k]
  }
  finish(type = 'load') {
    this.complete = true
    this.dispatchEvent(new Event(type))
  }
}

test('150 different prints share six lanes with native faces, including failed responses', async () => {
  const queue = remoteQueue(6)
  const pairs = Array.from({ length: 150 }, (_, i) => {
    const images = [new Photo(), new Photo()]
    for (const photo of images) queue.load(photo, 'img/' + i)
    return images
  })
  for (let i = 0; i < 150; i++) {
    await Promise.resolve()
    const pair = pairs[i]
    for (const image of pair) assert.equal(image.src, 'img/' + i)
    if (i + 6 < 150) assert.equal(pairs[i + 6][0].src, undefined)
    pair[0].finish()
    await Promise.resolve()
    if (i + 6 < 150) assert.equal(pairs[i + 6][0].src, undefined)
    pair[1].finish(i % 2 ? 'error' : 'load')
  }
})

test('manual shows retain a lane for art and stop holding capacity exactly once', async () => {
  const queue = remoteQueue(3)
  const hold = queue.reserve()
  const second = queue.reserve()
  const images = Array.from({ length: 4 }, () => new Photo())
  const live = images.map((image, i) => queue.load(image, 'img/' + i))
  await Promise.resolve()
  assert.equal(images[0].src, 'img/0')
  assert.equal(images[1].src, undefined)
  images[0].finish()
  hold()
  hold()
  await Promise.resolve()
  assert.equal(images[1].src, 'img/1')
  assert.equal(images[2].src, undefined)
  second()
  await Promise.resolve()
  assert.equal(images[2].src, 'img/2')
  assert.equal(images[3].src, 'img/3')
  for (const stop of live) stop()
  assert.equal(images[0].src, 'img/0')
  assert.equal(images[3].src, undefined)
})

test('switches discard waiting prints, remove a stale fetch and bypass an unresponsive origin', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const queue = remoteQueue(1)
  const shots = Array.from({ length: 4 }, () => new Photo())
  const [cancel, leave] = shots.map((photo, i) => queue.load(photo, 'img/' + i))
  await Promise.resolve()
  cancel()
  leave()
  await Promise.resolve()
  assert.equal(shots[0].src, undefined)
  assert.equal(shots[1].src, undefined)
  assert.equal(shots[2].src, 'img/2')
  t.mock.timers.tick(12001)
  await Promise.resolve()
  assert.equal(shots[3].src, 'img/3')
  shots[2].finish()
  shots[3].finish()
})

test('manual transfers pace further requests and free all lanes immediately on cancel', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const queue = remoteQueue(6, 2400)
  const release = queue.reserve()
  const shots = Array.from({ length: 10 }, () => new Photo())
  const cancel = shots.map((image, i) => queue.load(image, 'img/' + i))
  await Promise.resolve()
  shots[0].finish()
  t.mock.timers.tick(2399)
  await Promise.resolve()
  assert.equal(shots[1].src, undefined)
  t.mock.timers.tick(1)
  await Promise.resolve()
  assert.equal(shots[1].src, 'img/1')
  release()
  await Promise.resolve()
  assert.equal(shots[6].src, 'img/6')
  assert.equal(shots[7].src, undefined)
  for (const stop of cancel) stop()
  t.mock.timers.tick(12001)
  await Promise.resolve()
  assert.equal(shots[7].src, undefined)
})

test('only mounted failed faces get a fresh attempt, including a late failure after online', () => {
  const network = new EventTarget()
  const link = artConnection(network)
  const first = link.attempt()
  const retry = []
  link.recover(first.revision, () => retry.push('animated'))
  const leave = link.recover(first.revision, () => retry.push('old'))
  leave()
  network.dispatchEvent(new Event('online'))
  assert(!link.current(first.revision))
  link.recover(first.revision, () => retry.push('late'))
  assert.deepEqual(retry, ['animated', 'late'])
  const second = link.attempt()
  assert(link.current(second.revision))
  link.recover(second.revision, () => retry.push('still'))
  assert.deepEqual(retry, ['animated', 'late'])
  network.dispatchEvent(new Event('online'))
  network.dispatchEvent(new Event('online'))
  assert.deepEqual(retry, ['animated', 'late', 'still'])
})

test('A silent origin releases the GL print and the native image, even for retries of the same URL', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const queue = remoteQueue(1)
  const [native, gl, cancelled, backup, next] = Array.from({ length: 5 }, () => new Photo())
  const expired = []
  const leave = queue.load(native, 'hung', () => {
    expired.push('native')
    queue.load(backup, 'hung', () => expired.push('retry'))
  })
  queue.load(gl, 'hung', () => expired.push('gl'))
  const unsubscribe = queue.load(cancelled, 'hung', () => expired.push('gone'))
  await Promise.resolve()
  unsubscribe()
  t.mock.timers.tick(11999)
  assert.deepEqual(expired, [])
  t.mock.timers.tick(1)
  await Promise.resolve()
  assert.deepEqual(expired, ['native', 'gl'])
  assert.equal(native.src, undefined)
  assert.equal(gl.src, undefined)
  assert.equal(backup.src, 'hung')
  leave()
  native.finish('error')
  queue.load(next, 'next')
  await Promise.resolve()
  assert.equal(next.src, undefined)
  backup.finish()
  await Promise.resolve()
  assert.equal(next.src, 'next')
  next.finish()
  t.mock.timers.tick(20000)
  assert.deepEqual(expired, ['native', 'gl'])
})

test('A print decoded before delivery of the load event needs no timeout fallback', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const image = new Photo()
  remoteQueue(1).load(image, 'loaded', () => assert.fail('Good image was replaced'))
  await Promise.resolve()
  image.complete = true
  t.mock.timers.tick(12001)
  assert.equal(image.src, 'loaded')
  image.finish()
})

test('a responsive queue gives a large animated face time to finish without a second request', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const queue = remoteQueue(2)
  const [big, small, next, tail] = Array.from({ length: 4 }, () => new Photo())
  const expired = []
  const url = '/animated/home.webp?v=14'
  queue.load(big, url, () => expired.push('large'))
  queue.load(small, 'small')
  queue.load(next, 'next')
  queue.load(tail, 'tail')
  await Promise.resolve()
  small.finish()
  await Promise.resolve()
  next.finish()
  await Promise.resolve()
  tail.finish()
  t.mock.timers.tick(13000)
  assert.equal(big.src, url)
  big.finish()
  t.mock.timers.tick(26000)
  assert.deepEqual(expired, [])
})

test('an image with a partially decoded body can use one extra interval, then releases the next slot', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const queue = remoteQueue(1)
  const slow = new Photo(),
    next = new Photo()
  let expired = 0
  queue.load(slow, 'slow', () => expired++)
  queue.load(next, 'next')
  await Promise.resolve()
  slow.naturalWidth = 112
  t.mock.timers.tick(12000)
  assert.equal(expired, 0)
  t.mock.timers.tick(11999)
  await Promise.resolve()
  assert.equal(expired, 0)
  assert.equal(next.src, undefined)
  t.mock.timers.tick(1)
  await Promise.resolve()
  assert.equal(expired, 1)
  assert.equal(next.src, 'next')
  next.finish()
})

test('cancelled faces cannot hold an extended slot and a wholly silent queue still expires at 12 s', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const queue = remoteQueue(1)
  const slow = new Photo(),
    stuck = new Photo(),
    ready = new Photo()
  const expired = []
  const leave = queue.load(slow, '/animated/slow', () => expired.push('slow'))
  queue.load(stuck, '/animated/stuck', () => expired.push('stuck'))
  queue.load(ready, 'ready')
  await Promise.resolve()
  slow.naturalWidth = 28
  t.mock.timers.tick(12001)
  leave()
  await Promise.resolve()
  assert.equal(stuck.src, '/animated/stuck')
  t.mock.timers.tick(12000)
  await Promise.resolve()
  assert.deepEqual(expired, ['stuck'])
  assert.equal(ready.src, 'ready')
  ready.finish()
})
