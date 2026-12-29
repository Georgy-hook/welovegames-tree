import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catchRun } from '../server/catch.mjs'
import { catchLead, catchWindow, catchPreview } from '../shared/catch.mjs'
import {
  catchCameos,
  catchFlavor,
  catchGuide,
  catchPopupDuration,
  catchPresent,
  catchRunway,
  catchShortcut,
  createCatchArrows,
  fallingGift,
  landedGift,
} from '../src/games/catchGifts.js'

test('a single finger can switch sled arrows, leave the pad and yield to a second thumb or keyboard', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const steps = []
  let lit, strike
  const pad = createCatchArrows(
    (step) => steps.push(step),
    (dir) => {
      lit = dir
    },
    (dir) => {
      strike = dir
    },
  )
  pad.down(1, -1)
  pad.slide(1, null)
  assert.equal(lit, null)
  t.mock.timers.tick(250)
  pad.slide(1, -1)
  pad.slide(1, 1)
  assert.deepEqual(steps, [-1, 1])
  assert.equal(lit, 1)
  t.mock.timers.tick(136)
  assert.deepEqual(steps, [-1, 1, 1])
  pad.down(2, -1)
  pad.slide(1, 1)
  pad.up(1)
  assert.equal(lit, -1)
  pad.down('ArrowRight', 1)
  pad.up(2)
  assert.equal(lit, 1)
  t.mock.timers.tick(136)
  pad.reset()
  t.mock.timers.tick(300)
  assert.deepEqual(steps, [-1, 1, 1, -1, 1, 1])
  assert.equal(lit, null)
  assert.equal(strike, null)
  pad.tap(-1)
  assert.equal(strike, -1)
  t.mock.timers.tick(68)
  assert.equal(strike, null)
  pad.down(5, 1)
  pad.up(5)
  assert.equal(strike, 1)
  assert.equal(lit, null)
  t.mock.timers.tick(300)
  assert.equal(strike, null)
  assert.deepEqual(steps.slice(6), [-1, 1])
})

test('a guest sprite failure affects only its own slots, leaving the emote order intact', async () => {
  const requests = []
  const ready = async ([path]) => {
    requests.push(path)
    if (path.endsWith('pizza.webp')) throw Error('missing pizza')
  }
  const controller = new AbortController()
  const art = { ready, url: (src) => 'blob:' + src }
  const available = await catchCameos(art, controller.signal, 1000)
  assert.deepEqual(
    requests.sort(),
    ['dodo', 'gg', 'pizza'].map((name) => '/arcade/party/' + name + '.webp'),
  )
  const parade = [{ name: 'wlgOne' }, { name: 'wlgTwo' }]
  const item = (number) => catchPresent(number - 1, available, parade, 'fallback')
  assert.equal(item(0), null)
  assert.equal(item(1), parade[0])
  assert.equal(item(6), parade[1])
  assert.equal(catchFlavor(item(6)), undefined)
  parade[1] = { name: 'pizza', box: 'open-box', src: 'emote' }
  assert.equal(catchFlavor(item(6)), 'twitch')
  assert.equal(catchFlavor(item(9)), 'gg')
  assert.equal(catchFlavor(item(15)), 'dodo')
  assert.equal(catchFlavor(item(0)), undefined)
  assert.equal(item(9).src, 'blob:/arcade/party/gg.webp')
  assert.equal(item(10), parade[1])
  assert.equal(item(15).cameo, 'dodo')
  assert.deepEqual(catchPresent(5, available, [], 'fallback'), { name: 'gift', src: 'fallback' })
  assert.deepEqual(await catchCameos(art, controller.signal, 0), {})
  controller.abort()
  assert.deepEqual(await catchCameos(art, controller.signal, 1000), {})
  assert.equal(requests.length, 3)
})

test('a stalled cameo download respects the timer and preserves already decoded guests', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const controller = new AbortController()
  const art = {
    ready: async ([path], signal) => {
      if (!path.endsWith('dodo.webp')) return
      await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
    },
    url: (src) => src,
  }
  const loading = catchCameos(art, controller.signal, 250)
  await Promise.resolve()
  t.mock.timers.tick(250)
  assert.deepEqual(Object.keys(await loading).sort(), ['gg', 'pizza'])
  const next = catchCameos(art, controller.signal, 250)
  await Promise.resolve()
  controller.abort()
  assert.deepEqual(await next, {})
})

test('number row and numpad choose the same five lanes without stealing navigation or punctuation', () => {
  for (let lane = 0; lane < 5; lane++) {
    const key = String(lane + 1)
    assert.equal(catchShortcut({ key, code: 'Digit' + key }), lane)
    assert.equal(catchShortcut({ key, code: 'Numpad' + key }), lane)
    assert.equal(catchShortcut({ key: '&', code: 'Digit' + key }), lane)
    assert.equal(catchShortcut({ key, code: 'Digit' + key, shiftKey: true }), -1)
  }
  for (const e of [
    { key: 'End', code: 'Numpad1' },
    { key: '0' },
    { key: '6', code: 'Digit6' },
    { key: 'F1', code: 'F1' },
    { key: 'ArrowRight' },
    {},
  ])
    assert.equal(catchShortcut(e), -1)
})

test('the lane guide never grants an unconfirmed shield, bonus, or loss on a late wave', () => {
  const cue = { kind: 'gift', lane: 3, snow: [2] }
  const g = { earned: 2, caught: 3, streak: 3, risk: true }
  assert.deepEqual(catchGuide(g, { cue, shield: 0, index: 0 }, 2, 20), {
    inReach: false,
    danger: true,
    risk: true,
    bonus: true,
  })
  assert.deepEqual(catchGuide(g, { cue, shield: 0, index: 1 }, 2, 20), {
    inReach: false,
    danger: true,
    risk: false,
    bonus: false,
  })
  assert.deepEqual(catchGuide(g, { cue, shield: 1, index: 1 }, 2, 20), {
    inReach: true,
    danger: false,
    risk: false,
    bonus: false,
  })
  assert.deepEqual(catchGuide(g, { cue, shield: 0, index: 0 }, 3, 1), {
    inReach: true,
    danger: false,
    risk: false,
    bonus: false,
  })
  assert.deepEqual(catchGuide(g, { cue: undefined, shield: 0, index: 2 }, 2, 20), {
    inReach: false,
    danger: false,
    risk: false,
    bonus: false,
  })
})

test('the shield route stops at the first gap, skipped row, unearned pickup or end of cover', () => {
  const rows = [1, 3, 2].map((lane) => ({ lane, kind: 'gift' }))
  const preview = { index: 0, shield: 3 }
  assert.equal(catchRunway(rows, preview, 2), 3)
  assert.equal(catchRunway(rows, preview, 0), 1)
  assert.equal(catchRunway(rows, preview, 3), 0)
  assert.equal(catchRunway(rows, { index: 1, shield: 2 }, 3), 2)
  assert.equal(catchRunway(rows, { index: 1, shield: 1 }, 3), 1)
  assert.equal(catchRunway(rows, { index: 1, shield: 0 }, 3), 0)
  assert.equal(catchRunway(rows, { index: 2, shield: 3 }, 3), 1)
  rows[1].kind = 'shield'
  assert.equal(catchRunway(rows, preview, 2), 1)
})

test('feedback clears before contact even with delayed acknowledgements or no motion', () => {
  assert.equal(catchPopupDuration(Infinity), 470)
  assert.equal(catchPopupDuration(Infinity, 400), 400)
  assert.equal(catchPopupDuration(Infinity, 140), 0)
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

for (const medal of [false, true]) {
  test('guest gifts survive shifts and bonus pickups and finish on GG, medal=' + medal, (t) => {
    const { g, land } = round(t, medal)
    const guests = Object.fromEntries(
      ['pizza', 'gg', 'dodo'].map((name) => [name, { name, cameo: name }]),
    )
    const parade = ['wlgOne', 'wlgTwo', 'duck', 'wlgThree', 'wlgFour', 'deer'].map((name) => ({ name }))
    const pick = (n) => catchPresent(n, guests, parade, 'plain')
    const seen = new Map()
    const cameos = []
    let remote = 0
    while (g.rows.length) {
      g.rows.forEach((row, i) => {
        const item = pick(fallingGift(g, i))
        if (row.kind === 'shield') assert.equal(item, null)
        if (seen.has(row.at)) assert.equal(item, seen.get(row.at))
        else seen.set(row.at, item)
      })
      const current = g.rows[0]
      const item = seen.get(current.at)
      if (item?.cameo) cameos.push([g.wave, catchFlavor(item)])
      if (item?.name.startsWith('wlg')) remote++
      const miss = g.wave === 0 || g.wave === 9
      land(miss ? (current.lane + 2) % 5 : current.lane)
      assert.equal(pick(landedGift(g)), miss ? null : item)
    }
    assert.deepEqual(cameos, [
      [6, 'pizza'],
      [9, 'gg'],
      [15, 'dodo'],
      [22, 'pizza'],
      [28, 'gg'],
      [35, 'dodo'],
      [42, 'pizza'],
      [47, 'gg'],
    ])
    assert.ok(remote >= 28)
    assert.equal(g.caught, 42)
    assert.equal(pick(landedGift(g)).cameo, 'gg')
  })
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

for (const medal of [false, true]) {
  test('visible lanes, bonuses and penalties match every server ruling, medal=' + medal, (t) => {
    const { g, land } = round(t, medal)
    const limit = 7
    let adjacent = 0,
      snow = 0,
      bonus = 0,
      capped = 0
    while (g.rows.length) {
      const cue = g.rows[0]
      const preview = { cue, shield: g.shield, index: 0 }
      const lane = g.shield
        ? cue.lane === 4
          ? 3
          : cue.lane + 1
        : g.wave === 11 || g.wave === 23
          ? cue.snow[0]
          : cue.lane
      const guide = catchGuide(g, preview, lane, limit)
      const before = Math.min(limit, g.earned)
      const base = Number(g.caught % 2 === 0)
      land(lane)
      const delta = Math.min(limit, g.earned) - before
      assert.equal(guide.inReach, ['gift', 'bonus', 'shield'].includes(g.event))
      assert.equal(guide.danger, g.event === 'snow')
      if (guide.danger) {
        snow++
        assert.equal(guide.risk, delta < 0)
      }
      if (guide.inReach && cue.kind === 'gift') {
        assert.equal(guide.bonus, delta > base)
        if (lane !== cue.lane) adjacent++
        if (guide.bonus) bonus++
        if (g.event === 'bonus' && !guide.bonus) capped++
      }
    }
    assert.equal(snow, 2)
    assert.equal(adjacent, 12)
    assert.ok(bonus > 0)
    assert.ok(capped > 0)
  })
}

test('a missing row or a missed shield never selects an emote', () => {
  const g = { rows: [{ kind: 'shield' }, { kind: 'gift' }], giftsLeft: 39, event: 'miss' }
  for (const index of [-1, 0, 0.5, '1', 2, undefined]) assert.equal(fallingGift(g, index), -1)
  assert.equal(fallingGift(g, 1), 5)
  assert.equal(landedGift(g), -1)
})
