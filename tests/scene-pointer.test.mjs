import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { sceneInput } from '../src/parade/sceneInput.js'

function setup(t, actor = 'fox') {
  const controller = new AbortController()
  const element = () =>
    Object.assign(new EventTarget(), {
      matches: () => false,
      setAttribute() {},
      removeAttribute() {},
    })
  const game = element(),
    view = element(),
    plant = element(),
    snow = element(),
    hud = element()
  const overlays = []
  game.querySelector = () => snow
  game.querySelectorAll = () => overlays
  view.querySelector = () => plant
  view.getBoundingClientRect = () => ({ left: 20, top: 95, width: 360, height: 400 })
  plant.coversScene = () => false
  const camera = (game.fieldCamera = {
    left: 20,
    top: 15,
    x: -235,
    y: -300,
    scale: 3,
    mapWidth: 360,
    mapHeight: 600,
  })
  const layer = { parentElement: game }
  const screen = (x, y) => ({
    clientX: camera.left + camera.x + x * camera.scale,
    clientY: camera.top + camera.y + y * camera.scale,
  })
  const point = screen(120, 180)
  globalThis.window = new EventTarget()
  globalThis.document = Object.assign(element(), {
    elementFromPoint: (x, y) =>
      x >= camera.left &&
      x < camera.left + camera.mapWidth &&
      y >= camera.top &&
      y < camera.top + camera.mapHeight
        ? view
        : null,
  })
  t.after(() => {
    controller.abort()
    delete globalThis.window
    delete globalThis.document
  })
  const input = sceneInput(layer, view, controller.signal)
  let frame = 1
  const body = {
    key: 'runner',
    actor,
    center: 120,
    middle: 180,
    width: 48,
    height: 48,
    order: 1,
    serial: frame,
    opacity: 1,
  }
  const stage = {
    actor,
    game,
    size: 48,
    w: 360,
    h: 400,
    top: 100,
    mapWidth: 360,
    mapHeight: 600,
    signal: controller.signal,
  }
  const answers = []
  const pieces = new Map()
  input.add(stage, {
    visible: () => frame > 0,
    model: actor === 'wind' ? {} : body,
    pieces,
    frame: () => frame,
    answer: (body, point) => answers.push({ body, point }),
  })
  function fire(type, options = {}) {
    const { target = view, ...rest } = options
    const e = Object.assign(new Event(type, { cancelable: true }), {
      ...point,
      pointerId: 7,
      pointerType: 'touch',
      button: 0,
      isPrimary: true,
      detail: 1,
      ...rest,
    })
    Object.defineProperty(e, 'target', { value: target })
    ;(type === 'keydown' ? view : window).dispatchEvent(e)
    return e.defaultPrevented
  }
  function tap(options = {}) {
    fire('pointerdown', options)
    fire('pointerup', options)
  }
  return {
    input,
    answers,
    fire,
    tap,
    point,
    screen,
    stage,
    pieces,
    body,
    game,
    view,
    hud,
    snow,
    plant,
    overlays,
    controller,
    advance: () => frame++,
  }
}

test('Scene input inverts the zoom and page offset once, keeps the moving target, and consumes only its own click', (t) => {
  const { fire, answers, body, point, hud, snow } = setup(t)
  fire('pointerdown', { target: snow })
  body.center += 30
  fire('pointerup')
  assert.equal(answers.length, 1)
  assert.deepEqual(answers[0].point, { x: 120, y: 180, scale: 3 })
  assert.equal(fire('click', { detail: 0 }), false)
  assert.equal(fire('click', { target: hud }), false)
  assert.equal(fire('click', { pointerId: 8 }), false)
  assert.equal(fire('click', point), true)
  assert.equal(fire('click', point), false)
})

test('No reply on pinch, swipe, resize, camera move, interruption or stale frame', (t) => {
  const { fire, answers, game, point, advance } = setup(t)
  for (const cancel of ['wheel', 'pointercancel', 'resize', 'blur', 'pagehide']) {
    fire('pointerdown')
    fire(cancel)
    fire('pointerup')
  }
  fire('pointerdown')
  game.dispatchEvent(new Event('field-camera'))
  fire('pointerup')
  fire('pointerdown')
  fire('pointerdown', { pointerId: 8, isPrimary: false })
  fire('pointerup', { pointerId: 8, isPrimary: false })
  fire('pointerup')
  fire('pointerdown')
  fire('pointerup', { clientX: point.clientX + 7 })
  fire('pointerdown')
  fire('pointermove', { clientX: point.clientX + 9 })
  fire('pointerup')
  fire('pointerdown')
  advance()
  fire('pointerup')
  assert.equal(answers.length, 0)
})

test('A coalesced out-and-back swipe cannot become a tap', (t) => {
  const { fire, answers, point } = setup(t)
  fire('pointerdown')
  fire('pointermove', { getCoalescedEvents: () => [{ ...point, clientX: point.clientX + 15 }, point] })
  fire('pointerup')
  assert.equal(answers.length, 0)
})

test('Keep hands off UI, notices, tree ornaments and controls exposed on release', (t) => {
  const { fire, tap, answers, hud, plant, overlays } = setup(t)
  tap({ target: hud })
  fire('pointerdown')
  const original = document.elementFromPoint
  document.elementFromPoint = () => hud
  fire('pointerup')
  document.elementFromPoint = () => plant
  plant.coversScene = () => true
  tap({ target: plant })
  assert.equal(answers.length, 0)
  plant.coversScene = () => false
  tap({ target: plant })
  assert.equal(answers.length, 1)
  document.elementFromPoint = original
  overlays.push({ getBoundingClientRect: () => ({ left: 100, right: 180, top: 220, bottom: 275 }) })
  tap()
  assert.equal(answers.length, 1)
})

test('Lamps receive ordinary taps and touch margins but a guest in front has the direct hit', (t) => {
  const { fire, tap, screen, answers } = setup(t)
  const target = { dataset: { clearingOpen: '' } }
  document.elementFromPoint = () => target
  tap({ target })
  assert.equal(answers.length, 1)
  assert.equal(fire('click', { target }), true)
  const margin = { ...screen(140, 180), target }
  tap(margin)
  assert.equal(answers.length, 1)
  assert.equal(fire('click', margin), false)
})

test('Zoomed wind reaches transparent snow in the tree box but never branches or lights', (t) => {
  const { fire, tap, answers, plant } = setup(t, 'wind')
  document.elementFromPoint = () => plant
  tap({ target: plant })
  assert.ok(fire('keydown', { key: 'Enter' }))
  assert.equal(answers.length, 2)
  plant.coversScene = () => true
  tap({ target: plant })
  assert.equal(fire('keydown', { key: 'Enter' }), false)
  const target = { dataset: { clearingOpen: '' } }
  document.elementFromPoint = () => target
  tap({ target })
  assert.equal(fire('click', { target }), false)
  assert.equal(fire('keydown', { key: 'Enter' }), false)
  assert.equal(answers.length, 2)
})

test('Wind triggered by keyboard finds visible open ground instead of a fixed offscreen coordinate', (t) => {
  const { fire, answers, screen, hud } = setup(t, 'wind')
  assert.ok(fire('keydown', { key: 'Enter' }))
  const { point } = answers[0]
  const { clientX, clientY } = screen(point.x, point.y)
  assert.ok(document.elementFromPoint(clientX, clientY))
  document.elementFromPoint = () => hud
  assert.equal(fire('keydown', { key: ' ' }), false)
  assert.equal(answers.length, 1)
})

test('Touch padding is measured in screen pixels and cannot reach an actor behind the HUD or beyond the map', (t) => {
  const { tap, screen, body, hud, answers } = setup(t)
  const margin = screen(140, 180)
  tap({ ...margin, pointerType: 'mouse' })
  assert.equal(answers.length, 0)
  tap(margin)
  assert.equal(answers.length, 1)
  const original = document.elementFromPoint
  document.elementFromPoint = (x, y) => (x < margin.clientX - 2 ? hud : original(x, y))
  tap(margin)
  assert.equal(answers.length, 1)
  document.elementFromPoint = original
  body.center = 60
  tap(screen(80, 180))
  assert.equal(answers.length, 1)
  body.center = 120
  tap(screen(142, 180))
  assert.equal(answers.length, 1)
})

test('Mouse hover uses the same camera as taps without DOM measurements in the paint loop', (t) => {
  const { fire, answers, view, game, body, input } = setup(t)
  let hover = false
  view.setAttribute = () => {
    hover = true
  }
  view.removeAttribute = () => {
    hover = false
  }
  const overlays = game.querySelectorAll
  game.querySelectorAll = () => assert.fail('layout lookup during hover')
  const mouse = { pointerType: 'mouse', buttons: 0 }
  fire('pointermove', mouse)
  input.refresh(10)
  assert.ok(hover)
  game.dispatchEvent(new Event('field-camera'))
  assert.equal(hover, false)
  game.querySelectorAll = overlays
  fire('pointerdown', { ...mouse, buttons: 1 })
  fire('pointerup', mouse)
  assert.equal(answers[0].body, body)
})

test('A tiny bouncing snowball keeps a finger-sized hit zone through phone rotation and zoom', (t) => {
  const { tap, fire, answers, screen, stage, pieces, game, body } = setup(t)
  const ball = { ...body, actor: null, art: 'snowball', key: 'drift', order: 4 }
  pieces.set(ball.key, ball)
  const camera = game.fieldCamera
  body.center = 0
  for (const [w, h, scale] of [
    [320, 568, 1],
    [568, 320, 1],
    [568, 320, 3],
    [320, 568, 4],
  ]) {
    fire('pointerdown', screen(ball.center, ball.middle))
    Object.assign(camera, {
      mapWidth: w,
      mapHeight: h,
      scale,
      x: ((1 - scale) * w) / 2,
      y: ((1 - scale) * h) / 2,
    })
    if (w === stage.w) game.dispatchEvent(new Event('field-camera'))
    const before = answers.length
    fire('pointerup', screen(ball.center, ball.middle))
    if (w !== stage.w) tap(screen(ball.center, ball.middle))
    assert.equal(answers.length, before)
    fire('resize')
    Object.assign(stage, { w, mapWidth: w, mapHeight: h })
    Object.assign(ball, { center: w / 2, middle: h / 2, width: 10 / scale, height: 10 / scale })
    const edge = screen(ball.center + 21 / scale, ball.middle)
    tap({ ...edge, pointerType: 'mouse' })
    tap({ ...edge, target: { dataset: { clearingOpen: '' } } })
    tap(screen(ball.center + 23 / scale, ball.middle))
    assert.equal(answers.length, before)
    tap(edge)
    assert.equal(answers.length, before + 1)
    const last = answers.at(-1)
    assert.equal(last.body, ball)
    assert.ok(Math.abs(last.point.x - ball.center) * scale < 5)
    tap({ ...screen(ball.center, ball.middle), pointerType: 'mouse' })
    assert.equal(answers.length, before + 2)
    const width = ball.width
    ball.width = 3 / scale
    tap(screen(ball.center, ball.middle))
    assert.equal(answers.length, before + 2)
    ball.width = width
  }
})

test('A mirrored running cat takes its paw tap but leaves the lamp clickable through empty pixels', async (t) => {
  const { fire, tap, screen, answers, body, input } = setup(t, 'cat')
  const source = fileURLToPath(new URL('../public/parade/cat/41.webp', import.meta.url))
  const image = { complete: true, naturalWidth: 320, naturalHeight: 320 }
  Object.assign(body, { width: 320 / 3, height: 320 / 3, facing: -1, spin: 90, el: image })
  const target = { dataset: { clearingOpen: '' } }
  document.elementFromPoint = () => target
  let data, projection
  let reads = 0
  const ctx = {
    clearRect() {},
    drawImage(...args) {
      projection = args
    },
    getImageData() {
      reads++
      if (!data) throw new Error('Privacy setting blocked canvas read')
      return { data }
    },
  }
  document.createElement = () => ({ getContext: () => ctx })
  fire('pointermove', { pointerType: 'mouse', buttons: 0 })
  input.refresh(50)
  assert.equal(reads, 0)
  for (const [x, y, hit] of [
    [60, 275, true],
    [73, 86, false],
  ]) {
    data = await sharp(source)
      .extract({ left: x - 3, top: y - 3, width: 7, height: 7 })
      .raw()
      .toBuffer()
    // At -1 facing and a 90 degree turn, (u,v) projects to (-v,-u).
    const point = screen(body.center - (y + 0.5 - 160) / 3, body.middle - (x + 0.5 - 160) / 3)
    const count = answers.length
    tap({ ...point, target, pointerType: 'mouse' })
    assert.equal(answers.length, count + Number(hit))
    assert.equal(projection[0], image)
    assert.ok(Math.abs(projection[1] - (3 - x)) < 1e-8)
    assert.ok(Math.abs(projection[2] - (3 - y)) < 1e-8)
  }
  assert.equal(reads, 2)
  data = null
  tap({ target })
  tap({ target })
  assert.equal(reads, 3)
  assert.equal(answers.length, 3)
})

test('A direct hit beats a prop touch margin, even when the prop has the higher draw order', (t) => {
  const { tap, answers, screen, pieces, body } = setup(t)
  Object.assign(body, { width: 14, height: 14 })
  const ball = {
    ...body,
    key: 'drift',
    actor: null,
    art: 'snowball',
    width: 4,
    height: 4,
    center: body.center + 6,
    order: 6,
  }
  pieces.set(ball.key, ball)
  tap(screen(body.center, body.middle))
  assert.equal(answers.at(-1).body, body)
  tap(screen(ball.center, ball.middle))
  assert.equal(answers.at(-1).body, ball)
})
