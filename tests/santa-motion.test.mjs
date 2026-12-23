import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { AnimationMixer, Group, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createFlamingoGaze } from '../src/parade/gaze.js'
import { scenes } from '../src/parade/catalog.js'
import { playSky } from '../src/parade/sky.js'

const phone = { w: 390, h: 484, floor: 325, size: 78, stop: 51, skyRoom: 191 }
const desktop = { w: 1366, h: 529, floor: 458, size: 135, stop: 441, sideControls: true }

function frameAt(id, layout, time) {
  const scene = scenes.find((scene) => scene.id === id)
  const frame = {}
  playSky({
    ...scene,
    ...layout,
    time,
    p: (time * 1000) / scene.duration,
    sprite(key, actor, pose, x, y, width, angle) {
      frame.sleigh = { pose, x, y, width, angle }
    },
    prop(key, art, x, y, width, angle, opacity) {
      frame[art] = { x, y, width, angle, opacity }
    },
    model(x, y, width, seconds, yaw, pitch, roll, opacity, bank, focus) {
      frame.bird = { x, y, width, focus, yaw, pitch, roll }
      // A deliberately moving bill, independent of the fallback sprite.
      frame.bill = { x: 0.39 + 0.04 * Math.sin(time), y: 0.08 + 0.05 * Math.cos(time) }
      return frame.bill
    },
    cue(type, at) {
      frame.cue = (at * scene.duration) / 1000
    },
  })
  return frame
}

function flight(id, layout) {
  const seconds = scenes.find((scene) => scene.id === id).duration / 1000
  return Array.from({ length: Math.floor(30 * seconds) }, (_, i) => frameAt(id, layout, i / 30))
}

test('Santa slows at the opening and watches the present emerge below the runners', () => {
  for (const layout of [phone, desktop, { w: 844, h: 174, floor: 151, size: 44, stop: 154 }]) {
    const frames = flight('santa-gift', layout)
    const release = frames.findIndex(({ gift }) => gift.opacity > 0)
    const clear = frames.findIndex(
      ({ gift, sleigh }) => gift.y > sleigh.y + 0.31 * sleigh.width && gift.opacity > 0,
    )
    assert.ok(clear > release)
    const rider = frames[release].sleigh
    assert.ok(rider.x >= 0.45 * rider.width, 'the rider stays visible even on narrow screens')
    for (let n = release - 3; n <= clear; n++) {
      const pose = frames[n].sleigh.pose
      assert.ok(pose >= 14 && pose <= 17, 'head dips before release and tracks the falling box')
    }
    const step = (i) => frames[i].sleigh.x - frames[i - 1].sleigh.x
    assert.ok(step(release) < step(1) / 2)
    assert.ok(frames.every((_, i) => i === 0 || step(i) > 0))
    assert.ok(frames.at(-1).sleigh.pose < 10)
  }
})

test('Looking up preserves the gait and the scout glances back at each complete wave', () => {
  for (const id of ['santa-bells', 'santa-star', 'flamingo-santa']) {
    const frames = flight(id, phone)
    const gestures = []
    let previous
    for (const { sleigh, bird } of frames) {
      const pose = sleigh.pose
      if (bird) {
        assert.ok(sleigh.y + 0.24 * sleigh.width <= phone.skyRoom)
        assert.ok(bird.y - 0.4 * bird.width > 0)
      }
      if (previous != null) {
        const change = (pose - previous + 16) % 4
        assert.ok(change <= 1, 'the deer must not skip or rewind a step')
      }
      if (pose >= 18) {
        if (previous < 18) gestures.push(new Set())
        gestures.at(-1).add(pose)
      }
      previous = pose
    }
    assert.equal(gestures.length, id === 'flamingo-santa' ? 2 : 1)
    for (const group of gestures) assert.deepEqual([...group], [18, 19, 20, 21])
    if (id === 'flamingo-santa') {
      for (const phase of [0.28, 0.7]) {
        const { bird, sleigh } = frames[Math.round(phase * frames.length)]
        assert.ok(bird.focus.x < 0 && bird.focus.y > 0)
        assert.ok(sleigh.pose >= 18)
      }
    }
  }
})

test('The diving flamingo leads the eyelet, then carries it exactly at the animated bill tip', () => {
  const sample = (t) => frameAt('flamingo-dive', desktop, t)
  const meet = sample(0).cue
  const eyelet = ({ 'heart-toy': heart }) => {
    const angle = (heart.angle * Math.PI) / 180
    return [
      heart.x + 0.41 * heart.width * Math.sin(angle),
      heart.y - 0.41 * heart.width * Math.cos(angle),
    ]
  }
  function aligned([x, y], { x: cx, y: cy, width }, target) {
    assert.ok(Math.hypot(x - cx - width * target.x, y - cy - width * target.y) < 1e-6)
  }
  const { bird } = sample(meet - 0.6)
  aligned(eyelet(sample(meet - 0.48)), bird, bird.focus)
  for (const delay of [0, 0.08, 0.25, 0.5, 1, 2]) {
    const state = sample(meet + delay)
    aligned(eyelet(state), state.bird, state.bill)
  }
})

test('On a short phone the flights clear the horn and the deliveries use the open strip', () => {
  const stage = {
    side: 'left',
    w: 320,
    h: 258,
    top: 190,
    floor: 205,
    treeWidth: 173,
    size: 65,
    stop: 55,
    skyRoom: 78,
    gramophone: { top: 276, right: 72 },
  }
  for (const id of [
    'santa-gift',
    'santa-star',
    'santa-bells',
    'airmail-letter',
    'airmail-loop',
    'flamingo-glide',
    'flamingo-dive',
    'flamingo-santa',
  ]) {
    for (const { sleigh, bird, gift, mail } of flight(id, stage)) {
      const { y, width } = sleigh ?? bird
      assert.ok(y + width * (sleigh ? 0.24 : 0.4) < stage.gramophone.top - stage.top, id)
      const packageOnScreen = gift ?? mail
      if (packageOnScreen?.opacity) {
        assert.ok(packageOnScreen.x - 0.5 * packageOnScreen.width >= stage.gramophone.right, id)
      }
    }
  }
})

test('Santa releases the box from view once it falls behind the sack', () => {
  for (const side of ['left', 'right']) {
    const frames = flight('santa-gift', { side, w: 844, h: 174, floor: 151, size: 44, stop: 154 })
    const behind = frames.filter(
      ({ gift, sleigh }) => gift.opacity > 0 && gift.y < 110 && sleigh.x - gift.x > 0.72 * sleigh.width,
    )
    assert.ok(behind.length > 0)
    assert.ok(behind.every(({ sleigh }) => sleigh.pose < 10))
  }
})

test('On a tall phone a tight gap beside the crown still leaves a clear delivery route', () => {
  const stage = {
    ...phone,
    side: 'left',
    top: 219,
    treeWidth: 322,
    groundSize: 67,
    gramophone: { top: 423, bottom: 489, left: 22, right: 88 },
  }
  for (const id of ['santa-gift', 'airmail-letter']) {
    let crossed = false
    for (const { gift, mail } of flight(id, stage)) {
      const item = gift ?? mail
      if (
        !item?.opacity ||
        item.y + stage.top < stage.gramophone.top ||
        item.y + stage.top > stage.gramophone.bottom
      )
        continue
      crossed = true
      assert.ok(item.x > item.width * 0.42)
      assert.ok(
        item.x + item.width * 0.5 < stage.gramophone.left ||
          item.x - item.width * 0.5 > stage.gramophone.right,
      )
    }
    assert.ok(crossed)
  }
})

test('The mail plane points along its path on both steep and shallow flights', () => {
  for (const layout of [phone, desktop]) {
    const frames = flight('airmail-letter', layout)
    for (let i = 1; i < frames.length - 1; i++) {
      const before = frames[i - 1].bird
      const after = frames[i + 1].bird
      const slope = Math.atan2(before.y - after.y, after.x - before.x)
      assert.ok(Math.abs(frames[i].bird.roll - slope) < 0.0001)
    }
  }
})

test('The mirrored scout turns its bill back to the waving rider and then straightens', async () => {
  const bytes = await readFile(new URL('../public/parade/flamingo.glb', import.meta.url))
  const { scene: body, animations } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  const view = new Group().add(body)
  const stage = new Group().add(view)
  const aim = createFlamingoGaze(body, 3.69)
  const head = body.getObjectByName('Aviator')
  const mixer = new AnimationMixer(body)
  const cruise = mixer.clipAction(animations.find((a) => a.name === 'Cruise')).play()
  for (const layout of [phone, desktop, { ...phone, skyRoom: 78 }, { ...phone, skyRoom: 130 }]) {
    for (const sign of [-1, 1]) {
      let last
      const replies = new Set()
      for (let i = 0; i < 288; i++) {
        const { yaw, pitch, roll, focus } = frameAt('flamingo-santa', layout, i / 30).bird
        stage.scale.x = 1
        cruise.time = (i / 30) % cruise.getClip().duration
        mixer.update(0)
        view.rotation.set(pitch, yaw - 0.045, roll, 'ZXY')
        aim(focus)
        stage.scale.x = sign
        head.updateWorldMatrix(true, false)
        const bill = new Vector3(1, 0, 0).transformDirection(head.matrixWorld)
        if (last) assert.ok(last.angleTo(bill) < 0.15, 'smooth turn ' + i + ' ' + layout.w)
        last = bill
        if (focus.lookBack > 0.99) {
          assert.ok(sign * bill.x < -0.3 && bill.y < 0, 'looks back and down')
          replies.add(i < 144)
        }
        if (i === 144 || i === 264) assert.ok(sign * bill.x > 0.8, 'leads again')
      }
      assert.equal(replies.size, 2)
    }
  }
})

test('The gift clears the pitched runner from the same point after a skipped release frame', () => {
  for (const layout of [phone, desktop, { w: 844, h: 174, floor: 151, size: 44, stop: 154 }]) {
    const read = (time) => frameAt('santa-gift', layout, time)
    const drop = (scenes.find((s) => s.id === 'santa-gift').duration / 1000) * 0.165
    const release = read(0).cue - drop
    const { sleigh, gift } = read(release)
    const angle = (sleigh.angle * Math.PI) / 180
    const dx = gift.x - sleigh.x
    const dy = gift.y + 0.44 * gift.width - sleigh.y
    assert.ok(
      Math.abs((dy * Math.cos(angle) - dx * Math.sin(angle)) / sleigh.width - 138.5 / 585) < 1e-6,
    )
    for (const fps of [15, 30, 60, 120]) {
      const t = release + 2 / fps
      const first = read(t)
      read(release - 1 / fps)
      assert.deepEqual(read(t), first)
      assert.ok(first.gift.opacity > 0)
    }
  }
})
