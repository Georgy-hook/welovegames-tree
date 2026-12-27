import assert from 'node:assert/strict'
import { test } from 'node:test'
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
    elementFromPoint: (x, y) => (x >= 20 && x < 380 && y >= 15 && y < 615 ? view : null),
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
    size: 48,
    w: 360,
    h: 400,
    top: 100,
    mapWidth: 360,
    mapHeight: 600,
    signal: controller.signal,
  }
  const answers = []
  input.add(stage, {
    visible: () => frame > 0,
    model: actor === 'wind' ? {} : body,
    pieces: new Map(),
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
