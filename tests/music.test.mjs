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
