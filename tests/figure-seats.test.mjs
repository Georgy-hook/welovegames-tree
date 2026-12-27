import assert from 'node:assert/strict'
import { test } from 'node:test'
import { figureIds, gnomeIds } from '../shared/figurines.mjs'
import {
  cabinetFigures,
  communityFigures,
  figures,
  figureGiftBounds,
  figureName,
  figureSeats,
  giftClearance,
  projectFigures,
  reserveFigures,
  resolveDrag,
} from '../src/tree/figureSeats.js'
import { fieldProjection } from '../src/tree/fieldCamera.js'
import { projection } from '../src/tree/cameraMath.js'
import { growthScale } from '../src/tree/stages.js'
import { presentCount, presentLayout } from '../src/tree/presentLayout.js'

function frame(width, height, top, h, rail) {
  const map = { left: 47, top: 13, width, height }
  const view = { left: map.left + rail, top: map.top + top, width: width - 2 * rail, height: h }
  const controls = { right: map.left + (rail || width), width: rail || width }
  return [view, map, controls]
}

const desktop = frame(1366, 768, 93, 529, 139)
const phone = frame(390, 844, 219, 484, 0)
const fields = [
  desktop,
  phone,
  frame(320, 568, 178, 270, 0),
  frame(480, 280, 56, 135, 81),
  frame(734, 806, 59, 650, 87),
  frame(844, 390, 56, 245, 81),
  frame(1024, 768, 92, 551, 106),
  frame(3440, 1440, 109, 1168, 154),
]

function separate(a, b) {
  assert.ok(
    Math.abs(a.x - b.x) >= (a.width + b.width) / 2 || a.y <= b.y - b.height || b.y <= a.y - a.height,
    JSON.stringify([a, b]),
  )
}

test('Eight cabinet entries identify fifteen distinct pieces without changing the world roster', () => {
  assert.deepEqual(communityFigures, ['juice', 'tabula', 'welovegames', 'bigrussianmum', 'dmitry_bale'])
  assert.deepEqual(
    cabinetFigures.map((f) => f.id),
    [...communityFigures, 'lamb', 'frog', 'gnome'],
  )
  assert.deepEqual(
    figures.map((f) => f.id),
    figureIds,
  )
  assert.equal(new Set(figures.map((f) => f.name)).size, 15)
  for (const [i, f] of figures.slice(6).entries()) {
    assert.equal(
      figureName(f, (ru) => ru),
      i ? 'Гномик ' + i : 'Лягушка',
    )
    assert.equal(
      figureName(f, (_, en) => en),
      i ? 'Gnome ' + i : 'Frog',
    )
  }
})

test('The frog and eight gnomes fill gaps in either order without moving existing neighbours', () => {
  for (const field of fields)
    for (const scale of [growthScale(110), 1]) {
      const full = figureSeats(...field, figureIds, scale)
      const size = full.find((s) => s.id === 'welovegames').height
      for (const [i, seat] of full.entries()) {
        for (const other of full.slice(0, i)) separate(seat, other)
        if (gnomeIds.includes(seat.id)) assert.ok(Math.abs(seat.height / size - 0.75) < 1e-6)
      }
      for (const order of [figureIds.slice(6), figureIds.slice(6).reverse()]) {
        const ids = figureIds.slice(0, 6)
        for (const id of order) {
          const before = figureSeats(...field, ids, scale)
          ids.push(id)
          const after = figureSeats(...field, ids, scale)
          assert.deepEqual(
            after.filter((s) => s.id !== id),
            before,
          )
          assert.equal(after.length, ids.length)
        }
      }
      const reserved = reserveFigures(...field, false, full)
      for (const seat of full)
        assert.ok(
          reserved.some(
            (s) =>
              s.y - s.height <= seat.y - seat.height &&
              Math.abs(s.x - seat.x) + seat.width / 2 <= s.width / 2,
          ),
        )
    }
})

test('Unedited rows keep the original seats and close empty spaces towards the presents', () => {
  const full = figureSeats(...desktop)
  assert.deepEqual(figureSeats(...desktop, figureIds, 1, {}), full)
  const [lamb] = figureSeats(...desktop, ['lamb'])
  assert.equal(lamb.x, full[0].x)
  assert.equal(lamb.y, full[0].y)
  assert.equal(lamb.width, full[0].width)
  assert.deepEqual(figureSeats(...desktop, []), [])
  assert.deepEqual(figureSeats(null, null, null), [])
  assert.equal(resolveDrag(...desktop, [], 1, {}, 'lamb', { x: 0.1, y: 1 }), undefined)
})

test('The automatic outer seat clears the gramophone even in a 480×280 window', () => {
  const field = frame(480, 280, 56, 135, 81)
  const { horn } = fieldProjection(projection(318 / 135, 1760), ...field)
  for (const seat of figureSeats(...field))
    separate(seat, { x: horn.x, y: horn.y + horn.size / 2, width: horn.size, height: horn.size })
})

test('A young community tree has two smaller arcs tucked closer to the trunk', () => {
  const [view, map] = desktop
  const scale = growthScale(170)
  const oldSize = map.height * 0.098
  const oldInset = view.height * 0.965 * 0.227 * scale + view.width * 0.006
  const row = figureSeats(...desktop, communityFigures, scale, {}, undefined, { reserve: null })
  for (const sign of [-1, 1]) {
    const bank = row.filter((item) => Math.sign(item.x - map.width / 2) === sign)
    assert.equal(bank.length, sign === -1 ? 2 : 3)
    for (const [i, seat] of bank.entries()) {
      const ratio = seat.width / (oldSize * 0.73)
      assert.ok(ratio >= 0.78 && ratio <= 0.85)
      const oldDistance = oldInset + (i + 0.5) * oldSize * 0.765
      assert.ok(Math.abs(seat.x - map.width / 2) < oldDistance * 0.85)
      if (i) assert.ok(seat.y < bank[i - 1].y)
    }
  }
  // The smallest landscape frame keeps its existing footprint.
  const tiny = frame(480, 280, 56, 135, 81)
  const [gnome] = figureSeats(...tiny, ['gnome'])
  assert.ok(gnome.height >= 135 * 0.158 * 0.75)
})

test('The parade reserves the inner edge of both banks through the entire growth range', () => {
  for (const field of fields) {
    const band = reserveFigures(...field, true)
    for (const cm of [110, 150, 170, 350, 440, 530, 540, 880, 1760]) {
      const row = figureSeats(...field, communityFigures, growthScale(cm), {}, undefined, {
        reserve: null,
      })
      for (const seat of row)
        assert.ok(
          band.some(
            (s) =>
              Math.abs(s.x - seat.x) + seat.width / 2 <= s.width / 2 + 1e-6 &&
              s.y - s.height <= seat.y - seat.height + 1e-6,
          ),
          [field[1].width, cm, seat.id].join('/'),
        )
    }
  }
})

test('Turning a piece in a crowded automatic row preserves all neighbours and the nearest drop', () => {
  for (const field of fields) {
    const [view, map] = field
    for (const cm of [110, 170, 440, 870, 1760]) {
      const scale = growthScale(cm)
      const reserve = giftClearance(7, cm, cm)
      const args = [...field, figureIds, scale]
      const before = figureSeats(...args, {}, undefined, { reserve })
      const [strip] = figureGiftBounds(view, map, scale, reserve)
      for (const seat of before) {
        separate(seat, strip)
        const pose = { x: seat.x / map.width, y: seat.y / map.height, angle: 90 }
        const drop = resolveDrag(...args, {}, seat.id, pose, { reserve, seats: before })
        assert.ok(Math.hypot(drop.x - seat.x, drop.y - seat.y) < 1e-6)
        const after = figureSeats(...args, { [seat.id]: pose }, undefined, { reserve })
        for (const [i, item] of after.entries())
          assert.ok(
            Math.hypot(item.x - before[i].x, item.y - before[i].y) < 1e-6,
            [map.width, cm, seat.id, item.id].join('/'),
          )
      }
    }
  }
})

test('The automatic second row leaves a running lane below the gramophone on tablets', () => {
  for (const field of [
    frame(960, 640, 76, 443, 96),
    frame(1024, 690, 76, 490, 96),
    frame(1024, 768, 92, 551, 106),
  ]) {
    const [view] = field
    const { horn } = fieldProjection(projection(view.width / view.height, 1760), ...field)
    // Include a running elf's hat in the usable passage below the cabinet.
    const lane = {
      x: horn.x,
      y: horn.y + horn.size / 2 + 40,
      width: horn.size + 72,
      height: horn.size + 40,
    }
    for (const seat of figureSeats(...field)) separate(seat, lane)
  }
})

test('A full automatic collection stays on its snow marks throughout a centred zoom', () => {
  for (const [view, map, rail] of fields) {
    for (const cm of [140, 150, 440, 880, 1760]) {
      const scale = growthScale(cm)
      const reserve = giftClearance(7, cm, cm)
      const base = figureSeats(view, map, rail, figureIds, scale, {}, undefined, { reserve })
      for (const [i, seat] of base.entries()) {
        for (const other of base.slice(0, i)) separate(seat, other)
      }
      for (const size of [0.85, 1, 1.26, 1.5, 1.68]) {
        const camera = projection(view.width / view.height, cm, { size })
        const field = { ...fieldProjection(camera, view, map, rail), presents: reserve }
        assert.deepEqual(
          projectFigures(view, map, rail, base, scale, field),
          base,
          [map.width, cm, size].join('/'),
        )
      }
    }
  }
})

test('A zoom avoids only visible parcels and restores the original snow seats after a pan', () => {
  let corrected = 0
  for (const [view, map, rail] of fields) {
    const ratio = view.width / view.height
    for (const cm of [110, 150, 540, 1760]) {
      const poses = { lamb: { x: 0.3, y: 0.79, angle: 90 } }
      const args = [view, map, rail, figureIds, growthScale(cm), poses]
      const base = figureSeats(...args)
      const presents = presentLayout(7, presentCount(cm))
      for (const side of [-1, 0, 1])
        for (const page of [0, 0.12, 1]) {
          const camera = projection(ratio, cm, { size: 1.68, side, page })
          const field = { ...fieldProjection(camera, view, map, rail), presents }
          const { plant, scale, x, y } = field
          const project = (seat) => ({
            x: x + scale * seat.x,
            y: y + scale * seat.y,
            width: seat.width * scale,
            height: seat.height * scale,
          })
          const seats = figureSeats(...args, undefined, field)
          if (page === 1 || !presents.length) assert.deepEqual(seats, base)
          if (seats.some((s, i) => s.x !== base[i].x || s.y !== base[i].y)) corrected++
          // Project button dimensions independently in screen coordinates,
          // including the clipping performed by the view in detail mode.
          const unit = plant.height / 100
          for (const box of presents) {
            const cx = plant.left + plant.width / 2 + box.x * unit
            const bottom = plant.top + plant.height - (box.bottom - 0.09 * box.width) * unit
            const left = Math.max(cx - (box.width * unit) / 2, view.left - map.left)
            const right = Math.min(cx + (box.width * unit) / 2, view.left - map.left + view.width)
            const low = Math.min(bottom, view.top - map.top + view.height)
            const high = Math.max(
              bottom - (box.top - box.bottom + 0.07 * box.width) * unit,
              view.top - map.top,
            )
            if (left >= right || high >= low) continue
            const button = { x: (left + right) / 2, y: low, width: right - left, height: low - high }
            for (const seat of seats) separate(project(seat), button)
            const requested = {
              x: (button.x - x) / scale / map.width,
              y: (low - y) / scale / map.height,
            }
            const drag = resolveDrag(...args, 'lamb', requested, field)
            separate(project(drag), button)
            for (const neighbour of seats) if (neighbour.id !== drag.id) separate(neighbour, drag)
          }
          assert.deepEqual(figureSeats(...args), base)
        }
    }
  }
  assert.ok(corrected > 0)
})

test('A new present and a crown mutation never displace the lamb under a stationary lens', () => {
  for (const [view, map, rail] of fields) {
    for (const height of [140, 210, 340, 530, 870]) {
      const current = giftClearance(72, height, height)
      const next = giftClearance(72, height, height + 10)
      assert.deepEqual(next, current)
      for (const spread of [0.76, 0.9, 1]) {
        for (const [i, gift] of presentLayout(72, presentCount(height + 10), spread).entries()) {
          const slot = current[i]
          assert.ok(Math.abs(gift.x - slot.x) + gift.width / 2 <= slot.width / 2 + 1e-6)
          assert.ok(gift.top <= slot.top)
        }
      }
      const camera = projection(view.width / view.height, height, { size: 1.68, page: 0 })
      const field = fieldProjection(camera, view, map, rail)
      const seats = (presents) =>
        figureSeats(view, map, rail, ['lamb'], growthScale(height), {}, undefined, {
          ...field,
          presents,
        })
      assert.deepEqual(seats(current), seats(next))
    }
  }
})

test('Conflicting poses resolve deterministically on snow at every growth stage and after rotation', () => {
  for (const [view, map, rail] of fields) {
    const portrait = map.width * 3 <= map.height * 2
    const bush = portrait ? 0 : map.width / 2 - 482 * Math.max(map.width / 1672, map.height / 941)
    const floor = view.top - map.top + view.height
    for (const cm of [110, 150, 440, 880, 1760]) {
      const { horn, plant } = fieldProjection(projection(view.width / view.height, cm), view, map, rail)
      const cabinet = { x: horn.x, y: horn.y + horn.size / 2, width: horn.size, height: horn.size }
      const args = [view, map, rail, figureIds, growthScale(cm)]
      for (const [x, y] of [
        [0, 0],
        [1, 1],
        [0.5, 0.92],
        [0.27, 0.65],
        [0.76, 0.82],
      ]) {
        const poses = Object.fromEntries(figureIds.map((id, i) => [id, { x, y, angle: i * 55 }]))
        const seats = figureSeats(...args, poses)
        assert.equal(seats.length, figureIds.length)
        assert.deepEqual(
          figureSeats(view, map, rail, [...figureIds].reverse(), growthScale(cm), poses),
          seats,
        )
        for (const pose of Object.values(poses)) pose.angle = (pose.angle + 163) % 360
        assert.deepEqual(figureSeats(...args, poses), seats)
        for (const [i, seat] of seats.entries()) {
          assert.ok(seat.x - seat.width / 2 >= Math.max(0, bush) - 1e-6)
          assert.ok(seat.x + seat.width / 2 <= map.width - Math.max(0, bush) + 1e-6)
          assert.ok(seat.y <= floor && seat.y >= floor - 0.25 * view.height)
          separate(seat, cabinet)
          for (const other of seats.slice(0, i)) separate(seat, other)
          for (const gift of presentLayout(7, 5)) {
            const unit = plant.height / 100
            // Same footprint as the five accessible present controls.
            const centre = plant.left + plant.width / 2 + gift.x * unit
            assert.ok(Math.abs(seat.x - centre) >= (seat.width + gift.width * unit) / 2)
          }
        }
      }
    }
  }
})

test('An exact drag stays put and the nearest free point beside a neighbour moves only the lifted figure', () => {
  const args = [...desktop, ['juice', 'tabula'], 1]
  const map = desktop[1]
  const first = { x: 0.7, y: 0.74, angle: 45 }
  const poses = { tabula: first }
  const [fixed] = figureSeats(...args, poses)
  assert.equal(fixed.x, first.x * map.width)
  assert.equal(fixed.y, first.y * map.height)
  const target = { ...first, x: first.x + 0.01 }
  const next = resolveDrag(...args, poses, 'juice', target)
  separate(fixed, next)
  assert.equal(next.y, fixed.y)
  assert.ok(next.x > fixed.x && next.x - fixed.x < next.width + 4)
  const drag = figureSeats(...args, { ...poses, juice: target }, 'juice')
  assert.deepEqual(drag, [fixed, next])
  const saved = { ...poses, juice: { x: next.x / map.width, y: next.y / map.height, angle: 359 } }
  const seats = figureSeats(...args, saved)
  separate(...seats)
  figureSeats(...phone, args[3], 1, saved)
  assert.deepEqual(figureSeats(...args, saved), seats)
  const snapshot = reserveFigures(...desktop, false, seats)
  const original = structuredClone(snapshot)
  seats[0].y = 0
  assert.deepEqual(snapshot, original)
  assert.ok(snapshot.some((s) => s.id === fixed.id && s.x === fixed.x && s.y === fixed.y))
})

test('Saving a long series of edge-to-edge drops cannot displace a neighbouring figure', () => {
  for (const field of fields) {
    const args = [...field, figureIds, 1]
    const { width, height } = field[1]
    const poses = {}
    for (let i = 0; i < 72; i++) {
      const id = figureIds[i % figureIds.length]
      const before = figureSeats(...args, poses)
      const requested = { x: ((i * 13) % 29) / 28, y: ((i * 11) % 31) / 30 }
      const target = resolveDrag(...args, poses, id, requested)
      poses[id] = { x: target.x / width, y: target.y / height, angle: i }
      const after = figureSeats(...args, poses)
      for (const [j, seat] of after.entries()) {
        const expected = seat.id === id ? target : before[j]
        assert.ok(Math.hypot(expected.x - seat.x, expected.y - seat.y) < 1e-6)
      }
    }
  }
})
