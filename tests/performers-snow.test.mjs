import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { playForest } from '../src/parade/forest.js'
import { clearing } from '../src/parade/clearing.js'
import { visitorStop } from '../src/parade/visitorStop.js'

function capture(id, p, extra = {}) {
  const shot = { feet: {} }
  playForest({
    w: 1370,
    size: 146,
    stop: 295,
    treeWidth: 461,
    side: 'left',
    floor: 500,
    id,
    p,
    ...extra,
    cue() {},
    ground(key, x, y, width, lift, opacity, lane) {
      shot.feet[key] = { x, y, width, lift, opacity, lane }
    },
    sprite(key, actor, frame, x, y, width, angle, opacity, face, lane) {
      shot[key] = { actor, frame, x, y, width, angle, lane }
    },
    prop(key, asset, x, y, width, angle, opacity, lane) {
      shot[key] = { asset, x, y, width, angle, lane }
    },
  })
  return shot
}

// Sample source alpha rather than the fitting table. CSS object-fit: contain
// centres both square actor cels and non-square props in the same square.
async function edge(asset) {
  const path = fileURLToPath(new URL('../public/' + asset + '.webp', import.meta.url))
  const {
    data,
    info: { width, height },
  } = await sharp(path).extractChannel('alpha').raw().toBuffer({ resolveWithObject: true })
  const points = []
  for (let x = 0; x < width; x++)
    for (let y = height - 1; y >= 0; y--) {
      if (data[y * width + x] < 128) continue
      points.push([x + 0.5 - width / 2, y + 1 - height / 2])
      break
    }
  return (actor, foot) => {
    const scale = Math.max(width, height) / actor.width
    const a = (actor.angle * Math.PI) / 180
    const c = Math.cos(a),
      s = Math.sin(a)
    const dx = (actor.x - foot.x) * scale,
      dy = (actor.y - foot.y + foot.lift) * scale
    let depth = -Infinity,
      gap = Infinity
    for (const [x, y] of points) {
      const offset = dx + c * x - s * y
      const bottom = dy + s * x + c * y
      depth = Math.max(depth, bottom)
      if (Math.abs(offset) < 2) gap = Math.min(gap, Math.abs(bottom))
    }
    return { depth, gap }
  }
}

test('A tap on a slalom bell tips the visible rim without moving its loaded patch or sampling a different slope', async () => {
  const measure = await edge('art/bell')
  let bounced = false,
    rocked = false
  for (let i = 0; i < 320; i++) {
    const p = (i + 0.5) / 320
    const { feet, bell0 } = capture('penguin-bells', p)
    const support = feet.bell0
    if (!support.opacity) continue
    bounced ||= support.lift > 0
    for (const side of [-1, 1]) {
      const tap = (key) => (key === 'bell0' ? { side, swing: 1, pulse: 1 } : undefined)
      const shot = capture('penguin-bells', p, { tap })
      const f = shot.feet.bell0
      const marker = shot.bell0
      const { depth, gap } = measure(marker, f)
      rocked ||= Math.abs(marker.angle - bell0.angle) > 20
      assert.equal(marker.lane, f.lane)
      assert.equal(f.lane, bell0.lane)
      assert.equal(f.lift, support.lift)
      assert.equal(f.x, support.x)
      assert.ok(Math.abs(depth) < 1 && gap < 5, 'rim misses snow at ' + marker.angle)
    }
  }
  assert.ok(bounced && rocked)
})

test('Each loaded skate and boot overlaps its own contact during a click, even at full bank', async () => {
  const edges = new Map()
  for (const id of [
    'elf-gifts',
    'elf-juggle',
    'elf-mail',
    'penguin-bells',
    'penguin-avalanche',
    'penguin-race',
  ]) {
    const key = id.startsWith('elf') ? 'hero' : 'skater'
    for (const side of [-1, 1])
      for (let i = 0; i < 400; i++) {
        const tap = (k) => (k === key ? { side, pulse: 1, swing: 1 } : undefined)
        const shot = capture(id, (i + 0.5) / 400, { tap })
        const body = shot[key],
          foot = shot.feet[key]
        const path = 'parade/' + body.actor + '/' + body.frame
        if (!edges.has(path)) edges.set(path, await edge(path))
        const { depth, gap } = edges.get(path)(body, foot)
        assert.ok(Math.abs(depth) < 1.6, path + ' depth ' + depth)
        if (!foot.lift) assert.ok(gap < 4, path + ' contact ' + gap)
      }
  }
})

test('Both feet of the elf leave the snow between planted strides, without pulling the parcel lane backwards', () => {
  let lane = -Infinity,
    previous,
    cuts = 0
  const centers = [
    [160, 150],
    [163, 139],
    [161, 146],
    [167, 140],
  ]
  for (let i = 0; i < 3000; i++) {
    const { hero, feet } = capture('elf-gifts', i / 3000)
    assert.ok(feet.hero.lane >= lane - 1e-8)
    lane = feet.hero.lane
    if (hero.frame >= 4) {
      previous = null
      continue
    }
    const [u, v] = centers[hero.frame]
    const angle = (hero.angle * Math.PI) / 180
    const height =
      (hero.y * 320) / hero.width + (v - 160) * Math.cos(angle) + (u - 160) * Math.sin(angle)
    if (hero.frame === 0 || hero.frame === 2) assert.ok(feet.hero.lift > 0.05 * hero.width)
    if (previous && previous.frame !== hero.frame) {
      cuts++
      assert.ok(Math.abs(height - previous.height) < 6.5)
    }
    previous = { height, frame: hero.frame }
  }
  assert.ok(cuts > 24)
})

test('The airborne skater follows the chord between the two banks and lands just once above the rolling snow', () => {
  const id = 'penguin-avalanche'
  const field = {
    w: 1366,
    width: 1366,
    height: 768,
    h: 496,
    top: 126,
    treeWidth: 372,
    rail: 89,
    portrait: false,
  }
  const map = {
    ...field,
    ...clearing(field),
    mapHeight: 768,
    gramophone: { left: 199, right: 287, top: 330, bottom: 507 },
  }
  const settings = { ...map, ...visitorStop(id, 'right', map, map), side: 'right' }
  const floor = (u) => settings.slope(settings.w - u)
  let jumps = 0,
    landings = 0,
    flying = false,
    first,
    last
  const samples = []
  for (let i = 0; i <= 2000; i++) {
    const shot = capture(id, i / 2000, settings)
    const foot = shot.feet.skater
    if (flying !== !!foot.lift) {
      flying = !!foot.lift
      if (flying) {
        jumps++
        first = foot.lane
      } else {
        landings++
        last = foot.lane
      }
    }
    if (flying && shot.skater.frame === 8) samples.push(foot)
    assert.equal(shot.feet.drift.lift, 0)
    assert.equal(shot.drift.x, shot.feet.drift.lane)
  }
  assert.equal(jumps, 1)
  assert.equal(landings, 1)
  assert.ok(Math.abs(floor(last) - floor(first)) > 0.55 * settings.size)
  // Constant acceleration between key poses despite a curved snow lane.
  assert.ok(samples.length > 25)
  const ordinate = (f) => floor(f.lane) - f.lift
  const step = Math.floor(samples.length / 4)
  const curvature = (i) =>
    ordinate(samples[i]) - 2 * ordinate(samples[i + step]) + ordinate(samples[i + 2 * step])
  const gravity = curvature(0)
  assert.ok(gravity > 0)
  for (let i = 1; i < samples.length - 2 * step; i++) assert.ok(Math.abs(curvature(i) - gravity) < 1e-6)
})
