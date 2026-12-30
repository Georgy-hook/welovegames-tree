import assert from 'node:assert/strict'
import { test } from 'node:test'
import { figureIds, gnomeIds } from '../shared/figurines.mjs'
import {
  cabinetFigures,
  communityFigures,
  figures,
  figureGiftBounds,
  figureHornBounds,
  figureName,
  figureSeats,
  outerPresents,
  reserveFigures,
  resolveDrag,
} from '../src/tree/figureSeats.js'
import { fieldProjection } from '../src/tree/fieldCamera.js'
import { figureRoom } from '../src/tree/figureMotion.js'
import { figurePoint, figureSlide } from '../src/tree/useFigureInput.js'
import { projection } from '../src/tree/cameraMath.js'
import { growthScale } from '../src/tree/stages.js'
import { packages, presentCount, presentLayout } from '../src/tree/presentLayout.js'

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

test('a snow groove follows a moving pedestal but skips snaps across the tree and neighbours', () => {
  for (const [view, map, rail] of fields) {
    const [strip] = figureGiftBounds(view, map, 1, true)
    const seats = figureSeats(view, map, rail, ['lamb', 'welovegames'])
    const [left, right] = seats.sort((a, b) => a.x - b.x)
    const obstacles = [strip, ...seats]
    assert.equal(figureSlide(left, left, obstacles), false)
    assert.equal(figureSlide(left, { ...left, y: left.y - 12 }, obstacles), true)
    assert.equal(figureSlide(left, { ...right, id: left.id }, [strip]), false)
    assert.equal(figureSlide(right, { ...left, id: right.id }, [strip]), false)
  }
  const neighbour = { x: 30, y: 40, width: 10, height: 20, id: 'gnome' }
  const to = { x: 30, y: 50, id: 'lamb' }
  assert.equal(figureSlide({ x: 30, y: 10 }, to, [neighbour]), false)
  assert.equal(figureSlide({ x: 10, y: 10 }, { ...to, x: 50 }, [neighbour]), false)
  assert.equal(figureSlide({ x: 10, y: 30 }, to, [neighbour]), true)
})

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

test('Touch padding of tiny second-row gnomes leaves the gramophone and gifts clear', () => {
  for (const [view, map, rail] of fields)
    for (const cm of [110, 150, 440, 530, 880, 1760]) {
      const scale = growthScale(cm)
      const outerGifts = outerPresents(cm, cm)
      const seats = figureSeats(view, map, rail, figureIds, scale, {}, undefined, { outerGifts })
      const obstacles = [
        ...figureGiftBounds(view, map, scale, outerGifts),
        figureHornBounds(view, map, rail),
      ]
      for (const seat of seats) {
        const room = figureRoom(seat, seats.concat(obstacles), map)
        const [top, right, bottom, left] = room.inset.split(' ').map(parseFloat)
        const hit = {
          x: seat.x + (left - right) / 2,
          y: seat.y - bottom,
          width: seat.width - left - right,
          height: seat.height - top - bottom,
        }
        for (const obstacle of obstacles) separate(hit, obstacle)
      }
    }
})

test('A young community tree has two smaller arcs tucked closer to the trunk', () => {
  const [view, map] = desktop
  const scale = growthScale(170)
  const oldSize = map.height * 0.098
  const oldInset = view.height * 0.965 * 0.227 * scale + view.width * 0.006
  // The full row reserves all five presents. The same collection beside
  // a young personal tree can close the gap until the outer boxes arrive.
  for (const outerGifts of [true, false]) {
    const row = figureSeats(...desktop, communityFigures, scale, {}, undefined, {
      outerGifts,
      world: outerGifts,
    })
    const strip = figureGiftBounds(view, map, scale, outerGifts)[0]
    for (const sign of [-1, 1]) {
      const bank = row.filter((item) => Math.sign(item.x - map.width / 2) === sign)
      assert.equal(bank.length, sign === -1 ? 2 : 3)
      for (const [i, seat] of bank.entries()) {
        const ratio = seat.width / (oldSize * 0.73)
        assert.ok(ratio >= 0.78 && ratio <= 0.85)
        const oldDistance = oldInset + (i + 0.5) * oldSize * 0.765
        const distance = Math.abs(seat.x - map.width / 2)
        if (!outerGifts) assert.ok(distance < oldDistance * 0.85)
        // No more than 6px of unoccupied snow at either end of the gift row.
        const inside = i
          ? Math.abs(bank[i - 1].x - map.width / 2) + bank[i - 1].width / 2
          : strip.width / 2
        const gap = distance - seat.width / 2 - inside
        assert.ok(gap > 0 && gap < 6, 'unoccupied snow: ' + gap)
        if (i) assert.ok(seat.y < bank[i - 1].y)
      }
    }
  }
  // The smallest landscape frame keeps its existing footprint.
  const tiny = frame(480, 280, 56, 135, 81)
  const [gnome] = figureSeats(...tiny, ['gnome'])
  assert.ok(gnome.height >= 135 * 0.158 * 0.75)
})

test('the communal row holds its ground even if five parcels arrive in one close-up', () => {
  for (const [view, map, rail] of fields) {
    for (const cm of [110, 150, 170, 350, 440]) {
      const scale = growthScale(cm)
      const row = figureSeats(view, map, rail, communityFigures, scale, {}, undefined, { world: true })
      const [strip] = figureGiftBounds(view, map, scale, true)
      for (const seat of row) separate(seat, strip)
    }
  }
})

test('The parade reserves the inner edge of both banks through the entire growth range', () => {
  for (const field of fields) {
    const band = reserveFigures(...field, true)
    for (const cm of [110, 150, 170, 350, 440, 530, 540, 880, 1760]) {
      const row = figureSeats(...field, communityFigures, growthScale(cm), {}, undefined, {
        outerGifts: false,
        world: true,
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
      const outerGifts = outerPresents(cm, cm)
      const args = [...field, figureIds, scale]
      const before = figureSeats(...args, {}, undefined, { outerGifts })
      const [strip] = figureGiftBounds(view, map, scale, outerGifts)
      for (const seat of before) {
        separate(seat, strip)
        const pose = { x: seat.x / map.width, y: seat.y / map.height, angle: 90 }
        const drop = resolveDrag(...args, {}, seat.id, pose, { outerGifts, seats: before })
        assert.ok(Math.hypot(drop.x - seat.x, drop.y - seat.y) < 1e-6)
        const after = figureSeats(...args, { [seat.id]: pose }, undefined, { outerGifts })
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

test('Automatic and saved seats hold their ground through zoom, pan and parcel changes', () => {
  for (const [view, map, rail] of fields) {
    const ratio = view.width / view.height
    for (const cm of [110, 140, 150, 440, 540, 880, 1760]) {
      const options = { outerGifts: outerPresents(cm, cm) }
      const scale = growthScale(cm)
      const presents = presentLayout(7, presentCount(cm))
      const [strip] = figureGiftBounds(view, map, scale, options.outerGifts)
      for (const poses of [{}, { lamb: { x: 0.3, y: 0.79, angle: 90 }, gnome: { x: 0.51, y: 0.9 } }]) {
        const args = [view, map, rail, figureIds, scale, poses]
        const base = figureSeats(...args, undefined, options)
        for (const [i, seat] of base.entries()) {
          separate(seat, strip)
          for (const other of base.slice(0, i)) separate(seat, other)
        }
        for (const size of [0.85, 1, 1.26, 1.5, 1.68])
          for (const side of [-1, 0, 1])
            for (const page of [0, 0.12, 1]) {
              const camera = projection(ratio, cm, { size, side, page })
              const field = fieldProjection(camera, view, map, rail)
              const { plant, scale: zoom, x, y } = field
              const project = (seat) => ({
                x: x + zoom * seat.x,
                y: y + zoom * seat.y,
                width: zoom * seat.width,
                height: zoom * seat.height,
              })
              // Even an older caller passing the whole lens must not re-seat a piece.
              const seats = figureSeats(...args, undefined, { ...options, ...field, presents })
              assert.deepEqual(seats, base)
              const unit = plant.height / 100
              for (const box of presents) {
                // Check the full accessible control, even outside the camera clip.
                const button = {
                  x: plant.left + plant.width / 2 + box.x * unit,
                  y: plant.top + plant.height - (box.bottom - 0.09 * box.width) * unit,
                  width: box.width * unit,
                  height: (box.top - box.bottom + 0.07 * box.width) * unit,
                }
                for (const seat of seats) separate(project(seat), button)
                const requested = figurePoint(
                  { clientX: map.left + button.x, clientY: map.top + button.y },
                  map,
                  field,
                )
                assert.ok(Math.abs(requested.x * map.width * zoom + x - button.x) < 1e-6)
                assert.ok(Math.abs(requested.y * map.height * zoom + y - button.y) < 1e-6)
                const drag = resolveDrag(...args, 'lamb', requested, { ...options, seats })
                separate(project(drag), button)
                for (const neighbour of seats) if (neighbour.id !== drag.id) separate(neighbour, drag)
              }
            }
      }
    }
  }
})

test('One strip protects every parcel variant through a feed and crown mutations', () => {
  const [view, map] = desktop
  for (const height of [110, 140, 150, 210, 340, 350, 440, 530, 870, 1760]) {
    const scale = growthScale(height)
    const outerGifts = outerPresents(height, height)
    assert.equal(outerPresents(height, height + 10), outerGifts)
    const [strip] = figureGiftBounds(view, map, scale, outerGifts)
    const unit = (projection(view.width / view.height, height).fit * view.height) / 100
    for (let seed = 0; seed < 100; seed++)
      for (const spread of [0.76, 0.9, 1])
        for (const gift of presentLayout(seed, presentCount(height + 10), spread)) {
          const { shape, yaw, width, x } = gift
          const span =
            shape === 'Round' ? 1 : Math.cos(yaw) + packages[shape].depth * Math.abs(Math.sin(yaw))
          assert.ok((Math.abs(x) + (width * Math.max(1, span)) / 2) * unit <= strip.width / 2)
        }
  }
  // With the lens frozen on a small tree, late live updates can add both outer gifts.
  assert.equal(outerPresents(110, 880), true)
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
