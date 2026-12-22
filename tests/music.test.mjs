import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shuffleQueue } from '../src/music/shuffle.js'
import { tracks } from '../src/music/tracks.js'

test('Each shuffled round plays all ten songs once, including at a biased boundary', () => {
  const songs = Object.freeze([...tracks])
  const ids = songs.map((song) => song.id)
  assert.equal(new Set(ids).size, 10)
  assert.equal(songs.length, 10)
  for (const bias of [0, 0.1, 0.54, 0.99]) {
    const take = shuffleQueue(songs, () => bias)
    let last
    for (let round = 0; round < 20; round++) {
      const order = Array.from({ length: songs.length }, () => take())
      assert.notEqual(order[0], last)
      assert.deepEqual(new Set(order), new Set(songs))
      last = order.at(-1)
    }
  }
})

test('Boundary repair works even when consecutive shuffles would repeat a song', () => {
  const random = [0, 0.9, 0.9]
  const take = shuffleQueue(['a', 'b'], () => random.shift())
  assert.deepEqual([take(), take(), take(), take()], ['a', 'b', 'a', 'b'])
  assert.deepEqual(random, [])
})

test('A mid-round outage visits every remaining source at most once until recovery', () => {
  const take = shuffleQueue(tracks, () => 0)
  for (let i = 0; i < 6; i++) take()
  const failed = new Set()
  for (let i = 0; i < tracks.length; i++) {
    const song = take(failed)
    assert.ok(song && !failed.has(song))
    failed.add(song)
  }
  assert.equal(take(failed), null)
  failed.clear()
  assert.ok(tracks.includes(take(failed)))
})

test('An empty or single-song catalog never requires reshuffle retries', () => {
  assert.equal(shuffleQueue([])(), null)
  const take = shuffleQueue(['a'])
  assert.equal(take(), 'a')
  assert.equal(take(), 'a')
  assert.equal(take(new Set(['a'])), null)
})

test('Manual playback preserves the order of every unselected song', () => {
  const shuffled = shuffleQueue(tracks, () => 0.41)
  const [a, b, c, d, ...rest] = tracks.map(() => shuffled())
  const take = shuffleQueue(tracks, () => 0.41)
  assert.equal(take.select(c), c)
  assert.equal(take(), a)
  assert.equal(take.select(d), d)
  assert.equal(take.select(a), a)
  assert.equal(take.select(c), c)
  assert.equal(take(), b)
  assert.deepEqual(
    rest.map(() => take()),
    rest,
  )
})

test('Choosing the last remaining song repairs the seam and keeps the new round complete', () => {
  const draws = [0, 0.9, 0.9]
  const take = shuffleQueue(['a', 'b'], () => draws.shift())
  assert.equal(take(), 'a')
  assert.equal(take.select('b'), 'b')
  assert.deepEqual([take(), take()], ['a', 'b'])
})

test('An invalid selection cannot consume a song or change the current round', () => {
  const take = shuffleQueue(tracks, () => 0)
  assert.equal(take.select({ ...tracks[0] }), null)
  assert.equal(take(), tracks[0])
  assert.equal(take.select(undefined), null)
  assert.equal(take(), tracks[tracks.length - 1])
})
