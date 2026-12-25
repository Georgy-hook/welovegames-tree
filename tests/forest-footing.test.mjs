import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { scenes } from '../src/parade/catalog.js'
import { forest, playForest } from '../src/parade/forest.js'
import { clearing } from '../src/parade/clearing.js'
import { visitorStop } from '../src/parade/visitorStop.js'

const layouts = [
  [390, 844, 501, 202, 322, 0],
  [844, 390, 215, 72, 168, 62],
  [1366, 768, 496, 126, 372, 89],
  [3840, 2160, 1820, 210, 1370, 110],
]

// Sample in the panorama, before the common camera transform. The sprite
// and its contact patch have independent lane arguments in stage.js.
function walkScenes(hz, visit) {
  for (const [w, height, h, top, treeWidth, rail] of layouts) {
    const field = { w, width: w, height, h, top, treeWidth, rail, portrait: w / height < 2 / 3 }
    const gramophone = rail
      ? { left: w * 0.146, right: w * 0.21, top: height * 0.43, bottom: height * 0.66 }
      : { left: 21, right: 88, top: 385, bottom: 489 }
    const layout = { ...field, ...clearing(field), gramophone, mapHeight: height }
    for (const side of ['left', 'right'])
      for (const scene of scenes.filter((s) => forest[s.id])) {
        const previous = {},
          feet = {}
        const sign = side === 'right' ? -1 : 1
        const screen = (x) => (sign === 1 ? x : w - x)
        const stage = {
          ...scene,
          ...layout,
          ...visitorStop(scene.id, side, layout, layout),
          side,
          cue() {},
          prop() {},
          ground(key, x, y, width, lift, opacity, lane) {
            feet[key] = { x: screen(x), y: y + this.slope(screen(lane)), lift }
          },
          sprite(key, actor, frame, x, y, width, angle, opacity, face, lane) {
            const body = {
              actor,
              frame,
              sign,
              width,
              x: screen(x),
              y: y + this.slope(screen(lane)),
              angle: (sign * angle * Math.PI) / 180,
              face: sign * face,
              foot: feet[key],
            }
            visit(body, previous[key], this)
            previous[key] = body
          },
        }
        for (let i = 0; i < (scene.duration * hz) / 1000; i++) {
          stage.time = (i + 0.5) / hz
          stage.p = (stage.time * 1000) / scene.duration
          playForest(stage)
        }
      }
  }
}

function stance({ actor, frame }) {
  if (actor === 'fox') return frame < 10 ? 'rest' : frame < 14 ? 'left' : 'right'
  if (actor === 'rabbit') return frame === 14 || frame === 15 ? 'front' : 'rear'
  return frame === 3 ? 'left' : 'right'
}

test('loaded boots and paws keep a print through changes of pose, skates glide forward', () => {
  for (const hz of [30, 60]) {
    const checked = new Set()
    walkScenes(hz, (body, previous, stage) => {
      if (body.foot.lift || !previous || previous.foot.lift || previous.face !== body.face) return
      const dx = (body.foot.x - previous.foot.x) / body.width
      const dy = (body.foot.y - previous.foot.y) / body.width
      if (body.actor === 'penguin') {
        assert.ok(dx * body.sign > 0 && Math.abs(dx) * hz < 7, stage.id + ' blade')
      } else {
        if (stance(body) !== stance(previous)) return
        assert.ok(Math.abs(dx) < 1e-8, stage.id + ' foot ' + stage.p + ' ' + dx)
        // The fox transfers its weight from heel to toe on the curved bank.
        if (body.actor !== 'fox' || stance(body) === 'rest')
          assert.ok(Math.abs(dy) < 1e-8, stage.id + ' bank ' + stage.p)
        if (body.actor === 'elf' && body.frame < 4 && previous.frame === body.frame)
          assert.ok(Math.abs(body.x - previous.x) < 1e-8, stage.id + ' sliding sprite')
      }
      checked.add(stage.id)
    })
    assert.deepEqual(checked, new Set(Object.keys(forest)))
  }
})

test('the leaf leaves the planted rabbit at its nose on a sloped bank', () => {
  for (const side of ['left', 'right']) {
    const sample = (p) => {
      const stage = {
        id: 'rabbit-leaf',
        side,
        p,
        w: 1000,
        size: 100,
        stop: 250,
        floor: 400,
        slope: (x) => x * 0.18,
        cue() {},
        sprite() {},
        prop(key, art, x, y, d, angle, opacity, lane) {
          this.leaf = [x, y + this.slope(side === 'left' ? lane : this.w - lane)]
        },
      }
      playForest(stage)
      return stage.leaf
    }
    const [x, y] = sample(0.49 - 1e-8),
      [tx, ty] = sample(0.49)
    assert.ok(Math.hypot(tx - x, ty - y) < 1e-8)
  }
})

// Independently read the bottom contour of the actual plates. A motionless
// shadow on its own cannot prove the loaded boot still overlaps the print.
test('the visible sole touches the snow at each reported contact on either bank', async () => {
  const edges = new Map()
  const samples = []
  walkScenes(30, (body) => {
    if (body.foot.lift) return
    const key = body.actor + '/' + body.frame
    samples.push([key, body])
    edges.set(key, null)
  })
  for (const key of edges.keys()) {
    const url = new URL('../public/parade/' + key + '.webp', import.meta.url)
    const alpha = await sharp(fileURLToPath(url)).extractChannel('alpha').raw().toBuffer()
    const sole = []
    for (let x = 0; x < 320; x++) {
      for (let y = 319; y >= 0; y--) {
        if (alpha[y * 320 + x] < 128) continue
        sole.push([x - 159.5, y - 159])
        break
      }
    }
    edges.set(key, sole)
  }
  for (const [key, { x, y, width, angle, face, foot }] of samples) {
    const sin = Math.sin(angle),
      cos = Math.cos(angle)
    const dx = ((x - foot.x) * 320) / width
    const dy = ((y - foot.y) * 320) / width
    let low = -Infinity,
      gap = Infinity
    for (const [u, v] of edges.get(key)) {
      const h = dy + face * u * sin + v * cos
      low = Math.max(low, h)
      if (h >= -6) gap = Math.min(gap, Math.abs(dx + face * u * cos - v * sin))
    }
    assert.ok(Math.abs(low) < 3, key + ' contact depth ' + low)
    assert.ok(gap < 2, key + ' misses its print by ' + gap)
  }
})
