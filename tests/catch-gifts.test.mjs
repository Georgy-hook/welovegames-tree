import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catchRun } from '../server/catch.mjs'
import { catchLead, catchWindow, catchPreview } from '../shared/catch.mjs'
import { catchPopupDuration, fallingGift, landedGift } from '../src/games/catchGifts.js'

test('feedback clears before contact even with delayed acknowledgements or no motion', () => {
  assert.equal(catchPopupDuration(Infinity), 470)
  assert.equal(catchPopupDuration(900), 470)
  // Late course, 200 ms RTT plus the rendering frame and catch window.
  const approach = 602 - 200 - 16 - 90
  assert.equal(catchPopupDuration(approach), 176)
  for (const ms of [260, 100, 0, -50]) assert.equal(catchPopupDuration(ms), 0)
})

function round(t, medal) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  const game = { medal }
  const start = Date.now() + 3000
  catchRun(game, { send() {}, finish() {} })
  const g = game.state
  function land(lane) {
    if (lane != null) game.move(lane, g.ack + 1)
    t.mock.timers.tick(start + g.rows[0].at - Date.now())
  }
  return { g, land, start }
}

for (const rtt of [800, 1000]) {
  test('late acknowledgements preserve the third protected lane at RTT ' + rtt, (t) => {
    const { g, land, start } = round(t, true)
    while (g.wave < 42) land(g.rows[0].lane)
    assert.equal(g.event, 'shield')
    const lead = catchLead({ latency: rtt / 2 })
    const preview = (now) => catchPreview(g, start, lead, now)
    const [first, second, third] = g.rows
    const [a, b, c] = g.rows.map((row) => start + row.at - lead + catchWindow)
    assert.deepEqual(preview(a - 1), { index: 0, cue: first, shield: 3, expires: a })
    assert.deepEqual(preview(a), { index: 1, cue: second, shield: 2, expires: b })
    const reply = start + first.at + rtt / 2
    assert.ok(b < reply && reply < c)
    const before = preview(reply - 1)
    assert.deepEqual(before, { index: 2, cue: third, shield: 1, expires: c })
    const gift = fallingGift(g, before.index)
    land(first.lane)
    const after = preview(reply)
    assert.deepEqual(after, { ...before, index: 1 })
    assert.equal(fallingGift(g, after.index), gift)
    assert.deepEqual(preview(c), {
      index: 2,
      cue: g.rows[2],
      shield: 0,
      expires: start + g.rows[2].at - lead + catchWindow,
    })
    assert.equal(g.shield, 2)
  })
}

test('a late timer skips a shield without granting it and clears the final preview', (t) => {
  const { g, land, start } = round(t, false)
  while (g.wave < 40) land(g.rows[0].lane)
  const lead = catchLead({ latency: 400 })
  const [gift, shield, next] = g.rows
  assert.equal(shield.kind, 'shield')
  const view = catchPreview(g, start, lead, start + shield.at)
  assert.equal(view.cue, next)
  assert.equal(view.shield, 0)
  assert.equal(fallingGift(g, view.index), fallingGift(g, 0) + 1)
  land(gift.lane)
  while (g.wave < 45) land(g.rows[0].lane)
  assert.equal(g.giftsLeft, 3)
  const end = start + g.rows.at(-1).at - lead + catchWindow
  const empty = { index: 3, cue: undefined, shield: 0, expires: Infinity }
  assert.deepEqual(catchPreview(g, start, lead, end), empty)
  while (g.rows.length) {
    land(g.rows[0].lane)
    assert.deepEqual(catchPreview(g, start, lead, end + 1), { ...empty, index: g.rows.length })
  }
})

test('all 44 gifts keep their number across preview positions, four shields and the coin cap', (t) => {
  const { g, land } = round(t, true)
  const seen = new Map()
  let gifts = 0
  let shields = 0
  assert.equal(landedGift(g), -1)
  while (g.rows.length) {
    for (const [i, row] of g.rows.entries()) {
      const number = fallingGift(g, i)
      if (seen.has(row.at)) assert.equal(number, seen.get(row.at))
      else seen.set(row.at, number)
    }
    const row = g.rows[0]
    const flying = fallingGift(g, 0)
    land(row.lane)
    if (row.kind === 'shield') {
      assert.equal(flying, -1)
      assert.equal(g.event, 'shield')
      assert.equal(landedGift(g), -1)
      shields++
    } else {
      assert.equal(flying, gifts++)
      assert.equal(landedGift(g), flying)
    }
  }
  assert.equal(seen.size, 48)
  assert.equal(shields, 4)
  assert.equal(gifts, 44)
  assert.equal(g.event, 'bonus')
  assert.equal(g.delta, 0)
  assert.equal(landedGift(g), 43)
  assert.equal(fallingGift(g, 0), -1)
})

test('misses and snow consume numbers, while a wider catch uses the gift, not the sled lane', (t) => {
  const { g, land } = round(t, false)
  land()
  assert.equal(g.event, 'miss')
  assert.equal(landedGift(g), -1)
  land(g.rows[0].lane)
  assert.equal(landedGift(g), 1)
  assert.equal(g.risk, true)
  land(g.rows[0].snow[0])
  assert.equal(g.event, 'snow')
  assert.equal(landedGift(g), -1)
  assert.equal(fallingGift(g, 0), 3)
  land(g.rows[0].lane)
  assert.equal(landedGift(g), 3)
  land(g.rows[0].lane)
  assert.equal(fallingGift(g, 0), -1)
  assert.equal(fallingGift(g, 1), 5)
  land(g.rows[0].lane)
  assert.equal(g.shield, 3)
  assert.equal(landedGift(g), -1)
  assert.equal(fallingGift(g, 0), 5)
  const { lane } = g.rows[0]
  land(lane === 4 ? 3 : lane + 1)
  assert.notEqual(g.landed, lane)
  assert.equal(landedGift(g), 5)
  assert.equal(g.caught, 4)
})

test('a missing row or a missed shield never selects an emote', () => {
  const g = { rows: [{ kind: 'shield' }, { kind: 'gift' }], giftsLeft: 39, event: 'miss' }
  for (const index of [-1, 0, 0.5, '1', 2, undefined]) assert.equal(fallingGift(g, index), -1)
  assert.equal(fallingGift(g, 1), 5)
  assert.equal(landedGift(g), -1)
})
