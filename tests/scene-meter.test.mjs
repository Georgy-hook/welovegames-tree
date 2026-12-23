import test from 'node:test'
import assert from 'node:assert/strict'
import { fullTreeInterval, installSceneMeter } from '../scripts/scene-meter.mjs'

test('blocking time only includes the part after 50 ms inside the sampled window', (t) => {
  const original = globalThis.window
  t.after(() => {
    if (original === undefined) delete globalThis.window
    else globalThis.window = original
  })
  globalThis.window = {}
  installSceneMeter()
  const tasks = [
    [10, 70],
    [80, 25],
    [150, 80],
    [250, 160],
    [540, 120],
  ]
  assert.equal(window.blockedTime(tasks, 50, 350), 20 + 30 + 50)
  assert.equal(window.blockedTime(tasks, 200, 300), 30)
  assert.equal(window.blockedTime(tasks, 330, 350), 20)
  assert.equal(window.blockedTime(tasks, 0, 50), 0)
})

test('guest timing covers only intervals with every ornament and print in place', () => {
  const guest = {
    started: 1000,
    ended: 7000,
    coverage: [
      [1100, 10, 0],
      [1500, 150, 40],
      [2000, 150, 150],
      [4000, 150, 149],
      [5000, 150, 150],
      [7600, 0, 0],
    ],
    poses: [1200, 1550, 2000, 2777, 3999, 4000, 4333, 5300, 7000],
  }
  assert.deepEqual(fullTreeInterval(guest, 150), {
    firstSolidMs: 500,
    firstPrintedMs: 1000,
    completeMs: 4000,
    fullTreeHz: 1,
    solidAtEnd: 150,
    printedAtEnd: 150,
  })
  guest.ended = 1900
  assert.deepEqual(fullTreeInterval(guest, 150), {
    firstSolidMs: 500,
    firstPrintedMs: 1000,
    completeMs: 0,
    fullTreeHz: null,
    solidAtEnd: 150,
    printedAtEnd: 40,
  })
})
