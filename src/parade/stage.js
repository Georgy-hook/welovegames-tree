import { plantedBounds } from '../tree/bounds.js'
import { reserveFigures } from '../tree/figureSeats.js'
import { playFx } from '../music/effects.js'
import { touchToy } from './treeEffects.js'
import { sceneFeedback } from './feedback.js'
import { sceneInput } from './sceneInput.js'
import { sceneReplies } from './replies.js'
import { startWind } from './wind.js'
import { snowBand, passParcels, snowRoute, snowEntrance } from './giftLane.js'
import { companions, corridors, fitCorridors } from './pairing.js'
import { webglOptions } from '../webglOptions.js'
import { playForest, forest } from './forest.js'
import { loadFrames } from './frameLoader.js'
import { loadAct } from './loading.js'
import { framesFor, peekPose, smallPeek, stageSample } from './sceneFrames.js'
import { scenes, snowFriend, snowEyes } from './catalog.js'
import { playCat, cat, pawEntrance, pawVariant } from './cat.js'
import { deliveryEntrance, playSky, sky } from './sky.js'
import { playVisitors, visitors, visitorTrip, keeperFooting } from './visitors.js'
import { cloudSheet } from './cloudFlight.js'
import { doorway, entrance } from './keeperDoor.js'
import { keeperSheet, keeperPoseAt } from './keeperSheets.js'
import { clamp, ease } from './math.js'
import { clearing, dockEntrance, onPath } from './clearing.js'
import { standingSpace } from './visitorStop.js'
import { bearing, snowHistory } from './snowPressure.js'
import { snowTracks } from './snow.js'
import { snowFill } from '../valley/snowFill.js'
import { airPath } from '../valley/air.js'
import { leaveTracks } from '../valley/snowContact.js'
import { canopyShade } from '../fieldLight.js'
import { paradeShadows } from './paradeShadows.js'
import { foxLamp, rimLight, shineSprite } from './visitorLight.js'
import { createSnowSeat, snowPatch } from '../snowSeat.js'

const groups = [
  [forest, playForest],
  [cat, playCat],
  [sky, playSky],
  [visitors, playVisitors],
]
function asset(name, i) {
  if (i != null) return '/parade/' + name + '/' + i + '.webp'
  return name === 'snow-friend' ? snowFriend : '/art/' + name + '.webp'
}
const frameList = (name, n) =>
  Array.from(
    { length: n },
    (_, i) =>
      asset(name, i) +
      (/^fallback\/(Look|Nod|Toast)-v2$/.test(name) ? '?v=4' : name.endsWith('-v2') ? '?v=3' : ''),
  )

function sceneUrls(scene, group) {
  const urls = [scene.actor, ...group[scene.id]].flatMap((name) => {
    if (name === 'snow-friend') return [snowFriend, snowEyes]
    const poses = framesFor(name, scene.id, scene.target)
    if (poses) return poses.map((frame) => asset(name, frame))
    return name === scene.actor ? [] : [asset(name)]
  })
  if (usesSnow(scene)) urls.push('/parade/powder.webp')
  return urls
}

async function sceneImages(scene, group, view, signal, side, progress, interval) {
  const variant = pawVariant(scene, view, side)
  const urls = sceneUrls(variant, group)
  const compact =
    typeof window !== 'undefined' &&
    window.screen &&
    smallPeek(scene.id, window.screen.width, window.screen.height, window.devicePixelRatio) &&
    smallPeek(scene.id, window.innerWidth, window.innerHeight, window.devicePixelRatio)
  const images = await loadFrames(urls, signal, progress, interval, compact ? peekPose : undefined)
  return { variant, frames: new Map(urls.map((url, i) => [url, images[i]])) }
}

function loadCast(layer, view, scene, signal, side, progress, interval) {
  const [group] = groups.find(([entries]) => Object.hasOwn(entries, scene.id))
  return Promise.all([
    sceneImages(scene, group, view, signal, side, progress, interval),
    scene.kind === '3d' ? performer(layer.firstElementChild, scene, signal, progress, interval) : null,
  ])
}

function allowPreparation() {
  const network = navigator.connection
  return !network?.saveData && !['slow-2g', '2g'].includes(network?.effectiveType)
}

// Fetch one representation (3D or frames) for the next playlist entry.
// Never borrow the running guest's clock, footprints or canvas.
export function prepareScene(scene, signal, layer, view, interval) {
  if (signal.aborted || !allowPreparation()) return
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal.addEventListener('abort', cancel, { once: true, signal: controller.signal })
  const prepared = { cancel }
  prepared.ready = loadCast(
    layer,
    view,
    scene,
    controller.signal,
    undefined,
    (portion) => {
      if (Number.isFinite(portion)) prepared.portion = portion
      prepared.progress?.(portion)
    },
    interval,
  ).catch(() => {
    // Release the other half of a failed load before the on-demand retry.
    cancel()
    return null
  })
  return prepared
}

// A 2D-only visit must not import Three.js just to clean up an unused canvas.
let actors
export function releaseCanvas(canvas) {
  actors?.releaseStage(canvas)
}

function canRender(canvas) {
  if (!window.WebGL2RenderingContext) return false
  try {
    return canvas.getContext('webgl2', webglOptions)?.isContextLost() === false
  } catch {
    // A browser policy may throw when creating the context instead of returning null.
    return false
  }
}

async function performer(canvas, scene, signal, progress, interval) {
  const { actor } = scene
  // Avoid fetching any GLB on devices that cannot display one.
  if (canRender(canvas)) {
    // Losing the context can strand a pending shader compile. Cancel
    // just the model, keeping the props and the scene clock available.
    const live = new AbortController()
    const interrupted = live.signal
    signal.addEventListener('abort', () => live.abort(), { signal: interrupted })
    const lost = new Promise((_, reject) => {
      canvas.addEventListener(
        'webglcontextlost',
        (event) => {
          event.preventDefault()
          live.abort()
          reject(interrupted.reason)
        },
        { signal: interrupted },
      )
    })
    try {
      const hint = !interval && document.getElementById('show-actors')
      if (hint && hint.content.firstChild) document.head.append(hint.content)
      const model = import('./actors.js').then((module) => {
        actors = module
        interrupted.throwIfAborted()
        progress?.()
        return actors.createActor(canvas, actor, interrupted, progress, interval)
      })
      return { ...(await Promise.race([model, lost])), interrupted }
    } catch (error) {
      live.abort()
      signal.throwIfAborted()
      console.warn('Using rendered frames for ' + actor, error)
    }
  }
  return renderedFrames(scene, signal, progress, interval)
}

async function renderedFrames({ id, actor, clip, duration: length }, signal, progress, interval) {
  if (actor === 'flamingo') {
    const images = new Map()
    async function frames(urls, token) {
      const sheets = await loadFrames(urls, token, progress, interval)
      for (const sheet of sheets) images.set(sheet.src, sheet)
      return sheets
    }
    const { flamingoFrames } = await import('./flamingoFrames.js')
    signal.throwIfAborted()
    const player = await flamingoFrames(frames, signal, id === 'flamingo-santa')
    return { ...player, images }
  }
  if (actor === 'keeper') {
    const sheet = keeperSheet(clip)
    const [offsets, contacts, sheets] = await Promise.all([
      import('./keeperFrames.json').then((data) => data.default[clip]),
      import('./keeperContacts.json').then((data) => data.default[clip]),
      loadFrames(frameList('fallback/' + clip + '-v2', sheet.pages), signal, progress, interval),
    ])
    signal.throwIfAborted()
    return {
      sheet,
      frame(seconds) {
        const pose = keeperPoseAt(sheet, offsets, contacts, seconds)
        return { ...pose, src: sheets[pose.page].src, image: sheets[pose.page] }
      },
    }
  }
  if (actor === 'georgy') {
    const sheet = cloudSheet(clip)
    const { pages, cells } = sheet
    // The rider's bank was captured in scene time.
    const urls = frameList('fallback/' + clip + '-v2', pages)
    const sheets = await loadFrames(urls, signal, progress, interval)
    return {
      sheet,
      frame(seconds) {
        const frame = Math.round(clamp((seconds * 1000) / length) * (pages * cells - 1))
        return {
          src: sheets[Math.floor(frame / cells)].src,
          image: sheets[Math.floor(frame / cells)],
          cell: frame % cells,
          dx: 0,
        }
      },
    }
  }
  // Only the propeller plane has a single repeating sequence.
  const frames = await loadFrames(frameList('fallback/' + clip, 6), signal, progress, interval)
  return {
    frame(seconds) {
      const t = Math.max(0, seconds) * 5.48
      const image = frames[Math.floor(t * frames.length) % frames.length]
      return { src: image.src, image }
    },
  }
}

// Coordinates are measured once per layout change. All paths run from
// near to far, so a right-hand entrance mirrors props and timing together.
function measure(game, view, side, id, previous, pair) {
  const box = view.getBoundingClientRect()
  const origin = game.getBoundingClientRect()
  const w = 2 * (box.left + box.width / 2 - origin.left)
  const h = box.height
  const top = box.top - origin.top
  const rail = game.querySelector(':scope > .rail')?.getBoundingClientRect()
  const sideControls = Boolean(rail && rail.bottom > box.top)
  const controls = sideControls ? rail.right - origin.left : 0
  // ResizeObserver also delivers the initial sizes, sometimes after
  // another player has already fed the tree. Refit a route only if its
  // available ground changed. A flight can reduce layout.h independently.
  // Use the fixed snow anchors. Their children move with the camera, so
  // measuring the artwork itself would apply the zoom twice.
  const horn = game.querySelector('.gramophone-place')?.getBoundingClientRect()
  const lights = game.querySelector(':scope > .clearing-lamps')?.getBoundingClientRect()
  const frame = [
    origin.width,
    origin.height,
    w,
    h,
    top,
    box.width,
    controls,
    horn?.left,
    horn?.top,
    horn?.width,
    horn?.height,
    lights?.left,
    lights?.top,
    lights?.width,
    lights?.height,
  ]
  if (
    (previous?.gramophone || previous?.behind) &&
    frame.every((value, i) => value === previous.frame[i])
  )
    return
  // The whole actor layer, masks and prints share the village transform.
  // Compute routes in that layer's coordinates, even after a phone rotation.
  const field = game.fieldCamera
  const plant = field
    ? new DOMRect(
        origin.left + field.treeLeft,
        origin.top + field.treeTop,
        field.treeWidth,
        field.treeWidth / 0.8,
      )
    : plantedBounds(view.querySelector('.plant'))
  const treeWidth = Math.min(plant?.width ?? h * 0.77, box.width)
  const layout = {
    frame,
    mapWidth: origin.width,
    mapHeight: origin.height,
    w,
    h,
    top,
    treeWidth,
    plant: plant && {
      top: plant.top - box.top,
      bottom: plant.bottom - box.top,
      left: plant.left - origin.left,
      right: plant.right - origin.left,
      width: plant.width,
      height: plant.height,
    },
    rail: controls,
    sideControls,
    ...clearing({
      w,
      h,
      top,
      width: origin.width,
      height: origin.height,
      treeWidth,
      rail: controls,
      portrait: matchMedia('(max-aspect-ratio: 2/3)').matches,
    }),
    local(point) {
      const camera = game.fieldCamera
      return onPath(
        { x: point.x - (camera?.left ?? origin.left), y: point.y - (camera?.top ?? origin.top) },
        camera,
        w,
        top,
        side,
      )
    },
  }
  if (!id) return layout
  layout.pathFloor = layout.floor
  layout.pathSize = layout.size
  const remote = game.querySelector(':scope > .parade-remote')
  const badge = remote?.hasAttribute('data-playlist')
    ? remote
    : game.querySelector(':scope > .growth,:scope > .lab-preview')
  const bounds = badge?.getBoundingClientRect()
  if (bounds?.width && (remote || getComputedStyle(badge).visibility === 'visible'))
    layout.growth = {
      left: bounds.left - origin.left,
      top: bounds.top - origin.top,
      right: bounds.right - origin.left,
      bottom: bounds.bottom - origin.top,
    }
  const obstacle = (rect) =>
    rect?.width && rect.height
      ? {
          left: rect.left - origin.left,
          right: rect.right - origin.left,
          top: rect.top - origin.top,
          bottom: rect.bottom - origin.top,
        }
      : undefined
  layout.gramophone = obstacle(horn)
  layout.lamps = obstacle(lights)
  if (id.startsWith('georgy-') || id === 'flamingo-santa') {
    const bank = side === 'right' ? (layout.lamps ?? layout.gramophone) : layout.gramophone
    if (bank) layout.skyRoom = Math.max(1, bank.top - top - Math.min(14, h * 0.028))
  }
  if (sideControls && id.startsWith('keeper-') && side === 'left') {
    const button = game.querySelector(':scope > .rail > :last-child')
    if (button) {
      layout.buttonsBottom = button.getBoundingClientRect().bottom - origin.top
      // The toolbar is fixed in screen space. Leave headroom below its
      // last button on the narrow bank, including the zoom into the base.
      if (layout.gramophone?.bottom + h * 0.07 >= layout.buttonsBottom && w < 1.4 * h)
        layout.buttonClearance = Math.max(0, layout.buttonsBottom + 0.07 * h - layout.gramophone.bottom)
    }
  }
  const walking = !Object.hasOwn(sky, id) && !id.startsWith('georgy-')
  // Reserve every seat for the entire act, even when only one figure
  // is currently displayed on a personal tree.
  layout.figures = view.dataset?.view === 'world' || Boolean(view.dataset?.figurines)
  const delivery = id === 'santa-gift' || id === 'airmail-letter'
  if (walking || (layout.figures && delivery)) {
    // Reserve the snow once, including deliveries, so that a new gift
    // or a pan cannot redirect a runner or a parcel already in flight.
    const seed = Number(view.dataset.treeSeed)
    const world = view.dataset.view === 'world'
    const displayed =
      layout.figures && !world ? game.querySelector(':scope > .figure-field')?.figureSeats : null
    const seats = layout.figures ? reserveFigures(box, origin, rail, world, displayed) : []
    const band = snowBand(box, origin, seats, Number.isFinite(seed) ? seed : undefined)
    if (walking) {
      const dock = game.querySelector(':scope > .chat-dock')?.offsetLeft
      const obstacles = {
        rail: controls,
        treeWidth,
        gramophone: layout.gramophone,
        dock,
        space: standingSpace(id, side, layout),
      }
      return snowRoute(layout, id, side, obstacles, band, pair)
    }
    passParcels(layout, id, side, band)
  }
  return layout
}

function usesSnow({ id, actor }) {
  return (
    (!Object.hasOwn(sky, id) && actor !== 'georgy') || id === 'santa-gift' || id === 'airmail-letter'
  )
}

function fallbackBank(tap) {
  return tap ? 3.55 * tap.side * tap.swing : 0
}

function projection(layer, view, scene, side, player, decoded, play, signal, pair, initial, input) {
  const game = layer.parentElement
  const canvas = layer.firstElementChild
  const cast = document.createElement('div')
  cast.dataset.act = scene.id
  layer.lastElementChild.append(cast)
  const sign = side === 'left' ? 1 : -1
  const aerial = Object.hasOwn(sky, scene.id) || scene.actor === 'georgy'
  const screenX = (x) => (sign === 1 ? x : stage.w - x)
  function offset(x) {
    if (aerial || stage.porch) return 0
    const bend = stage.slope(x)
    if (!front) return bend
    // At arm's length the projected ornament sets the exact horizon.
    // On the way in and out still follow the path past the gramophone.
    const hit = stage.hit
    const distance = Math.abs(x - screenX(hit.rest ?? hit.x)) / hit.size
    const bank = stage.floor + bend - hit.floor
    return (stage.pawFloor ? bank : Math.max(0, bank)) * ease(distance - 0.7)
  }
  const pieces = new Map()
  const supports = new Map()
  const liveModel = { key: 'model', actor: scene.actor, el: canvas, image: canvas, live: true }
  const shadows = paradeShadows(game, scene.id)
  // Sample the projected ground in unzoomed coordinates. Keep silhouettes
  // and sprite lighting in sync. The shader handles the keeper's height,
  // while a flat cel uses a modest average over the full visible body.
  function shade(body, floor, lift) {
    if (body.live || !(body.width > 0)) return
    const torch = !stage.day && body.actor === 'fox' ? foxLamp(scene.id, stage) : 0
    const light = stage.day
      ? undefined
      : game.nightLight?.(body.center, floor - Math.max(lift, 0), body.height, stage.now)
    shineSprite(body, light, torch)
    body.lightFrame = serial
    if (torch) shadows.lantern(body, floor, torch, serial)
    const shelter = canopyShade(game, body.center, floor, body.width) * (1 - ease(lift / body.width))
    const amount = Math.round(shelter * 32)
    body.shelter = shelter
    if ((body.shade ?? 0) === amount) return
    body.shade = amount
    body.el.style.setProperty('--sunlight', 1 - amount * 0.005)
  }

  let serial = 0,
    order = 0,
    front = false
  const stage = {
    ...scene,
    side,
    game,
    layer,
    sprite,
    prop,
    model,
    signal,
    bankAt: offset,
    ground,
    foreground,
    touch: (element, point) => touchToy(element, side, signal, point),
  }
  const door = scene.door && doorway(game, scene.door.name)
  const replies = sceneReplies(stage, cast, playFx)
  stage.tap = replies.tap
  input.add(stage, {
    pieces,
    model: liveModel,
    frame: () => serial,
    visible: () => !!serial && !player?.interrupted?.aborted,
    answer: replies.answer,
  })
  const feedback = sceneFeedback(stage, playFx)
  const fill = snowFill(game)
  let revision = fill.revision
  const history = snowHistory(scene.actor, side, fill)
  const tracks = snowTracks(feedback.impact, history)
  const grounded = usesSnow(scene)
  stage.sound = feedback.once
  stage.cue = feedback.cue
  function foreground(on) {
    // Only the kitten touching an exposed bauble can step in front.
    const next = on && scene.toy === true
    if (front === next) return
    front = next
    layer.toggleAttribute('data-front', front)
    game.toggleAttribute('data-parade-front', front)
  }
  const grouped = layer.hasAttribute('data-companion')
  let previousLayout
  function resize() {
    if (signal.aborted) return
    const previous = grouped || stage.figures || !aerial ? stage : null
    const layout = initial ?? measure(game, view, side, scene.id, previous, pair)
    initial = null
    if (!layout) return
    if (!aerial && scene.actor !== 'wind') layer.toggleAttribute('data-behind', !!layout.behind)
    layout.groundSize = layout.size
    if (aerial) layout.size = layout.airSize
    if (pair && aerial) fitCorridors(layout, scene, pair)
    const changed =
      layout.mapWidth !== stage.mapWidth ||
      layout.mapHeight !== stage.mapHeight ||
      layout.w !== stage.w ||
      layout.h !== stage.h ||
      layout.rail !== stage.rail ||
      layout.treeWidth !== stage.treeWidth ||
      layout.plant?.top !== stage.plant?.top ||
      layout.skyRoom !== stage.skyRoom ||
      layout.gramophone?.left !== stage.gramophone?.left ||
      layout.gramophone?.bottom !== stage.gramophone?.bottom ||
      layout.lamps?.left !== stage.lamps?.left ||
      layout.lamps?.bottom !== stage.lamps?.bottom ||
      layout.growth?.left !== stage.growth?.left ||
      layout.growth?.top !== stage.growth?.top ||
      layout.growth?.right !== stage.growth?.right ||
      layout.growth?.bottom !== stage.growth?.bottom ||
      layout.size !== stage.size ||
      layout.top !== stage.top ||
      layout.stop !== stage.stop ||
      layout.floor !== stage.floor
    if (changed) {
      // A phone rotation can change paths completely. Drop optional clearances
      // and floor functions that still close over the previous snow bank.
      if (previousLayout)
        for (const key of Object.keys(previousLayout)) if (!(key in layout)) delete stage[key]
      previousLayout = layout
      Object.assign(stage, layout)
      stage.trip = visitorTrip(stage)
      tracks.clear()
    }
    layer.style.clipPath = 'inset(0px ' + Math.max(0, game.clientWidth - stage.w) + 'px 0px 0px)'
    // ResizeObserver runs before paint. Project the same instant into the new
    // opening even if the scene clock skips this frame during rotation.
    if (changed && serial && layer.isConnected && !document.hidden) paint()
  }
  function ground(key, x, feetY, width, lift = 0, opacity = 1, originX = x) {
    let support = supports.get(key)
    if (!support) {
      support = {
        seat: createSnowSeat(cast, key),
        owner: key.split('-')[0],
        profile: bearing(key, scene.actor),
      }
      supports.set(key, support)
    }
    // Both feet follow the slope at the actor's centre. Leave the footprint
    // in panorama coordinates, even when the actor turns or lifts a foot.
    const left = screenX(x)
    const y = stage.top + feetY + offset(screenX(originX))
    support.serial = serial
    support.point = {
      profile: support.profile,
      direction: sign,
      x: left,
      y,
      width,
      lift,
      opacity,
      mapWidth: stage.mapWidth,
      mapHeight: stage.mapHeight,
      impact: key === 'cloud' ? 0 : tracks.touch(key, stage.time, left, y, width, lift, opacity),
    }
    history.glide(key, support.point, stage.time)
  }
  function settle() {
    for (const [key, { seat, point, owner, serial: touched }] of supports) {
      if (touched !== serial) {
        seat.hide()
        continue
      }
      // The bank covers the toes of this actor only. Keep the next runner,
      // the snowman and props closer to the camera in front of this bank.
      const body = owner === 'model' && player?.pose ? liveModel : pieces.get(owner)
      if (body && (owner === key || key === 'model-left')) {
        point.bodyX = body.center
        point.bodyWidth = body.width * (owner === 'model' ? 0.34 : body.el.dataset.actor ? 0.54 : 0.68)
        if (body.serial === serial) {
          // Unattached props can physically sink. The head and hands of a
          // walking cel share a pivot with its prop, so cover just its soles.
          if (point.profile?.sink) {
            // Carry the other boxes with the base until they roll free.
            const base = key !== 'parcel0' && key.startsWith('parcel') && supports.get('parcel0')
            const stack = base?.serial === serial ? (base.point.sink || 0) * (1 - point.opacity) : 0
            const dy = (point.sink || 0) + stack
            if (body.sunk !== dy) {
              const translate = dy ? '0 ' + dy + 'px' : ''
              const el = body.track ?? body.el
              el.style.translate = translate
              body.sunk = dy
              if (body.art === 'snowball')
                pieces.get('light:' + key).el.style.translate = '-50% calc(-50% + ' + dy + 'px)'
            }
            body.middle += dy
          }
          // Both boots have their own measured depth on the snow. The
          // full silhouette follows their midpoint through weight shifts.
          const right = key === 'model-left' && supports.get('model-right')
          const floor = right?.serial === serial ? (point.y + right.point.y) / 2 : point.y
          shade(body, floor, right ? 0 : point.lift)
          shadows.place(body, floor, right ? 0 : point.lift, serial, stage)
        }
      }
      point.order = (body?.order || 0) + 1
      seat.update(point)
    }
    if (aerial) {
      // A flying visitor has no supporting foot. Use the same distant
      // snow plane as the cloud and the parcels, including through a bank.
      const projection = (body) => {
        if (body?.serial !== serial) return
        const floor = stage.top + stage.floor
        const lift = floor - body.middle - body.height * 0.38
        shade(body, floor, lift)
        shadows.place(body, floor, lift, serial, stage)
      }
      projection(player?.pose ? liveModel : pieces.get('model'))
      projection(pieces.get('sleigh'))
    }
    shadows.finish(serial)
  }
  function move(body, x, y, width, rotate, opacity, facing, ratio = 1, originX = x) {
    const el = body.track ?? body.el
    const center = screenX(x)
    const left = center - 105
    const top = stage.top + y + offset(screenX(originX)) - 105 * ratio
    const k = width / 210
    el.style.transform =
      'translate3d(' +
      left +
      'px,' +
      top +
      'px,0) rotate(' +
      sign * rotate +
      'deg) scale(' +
      k * facing +
      ',' +
      k +
      ')'
    if (body.opacity !== opacity) el.style.opacity = clamp(opacity)
    order += 2
    body.serial = serial
    body.center = center
    body.middle = top + 105 * ratio
    body.width = width
    body.height = width * ratio
    body.facing = facing
    if (body.actor === 'flamingo') body.wingTime = stage.time
    body.spin = sign * rotate
    if (body.track && body.actor) rimLight(body, stage.day)
    body.opacity = opacity
    if (body.order !== order) el.style.zIndex = order
    body.order = order
  }
  // Both layers come from one Aseprite document. A single pivot keeps
  // the gaze registered to the face when the snowman tips or mirrors.
  function snowman() {
    const el = document.createElement('div')
    el.className = 'snowman'
    for (const url of [snowFriend, snowEyes]) {
      const img = document.createElement('img')
      img.alt = ''
      img.draggable = false
      img.crossOrigin = 'anonymous'
      img.src = decoded.get(url).src
      el.append(img)
    }
    return el
  }
  function place(key, src, actor, x, y, width, rotate, opacity, facing, originX = x) {
    let node = pieces.get(key)
    if (!node && src === snowFriend) {
      node = { el: snowman(), src }
      cast.append(node.el)
      pieces.set(key, node)
    } else if (!node) {
      const el = document.createElement('img')
      el.alt = ''
      el.draggable = false
      el.crossOrigin = 'anonymous'
      if (actor) el.dataset.actor = actor
      // Only transparent margins were trimmed. Preserve the centre, scale
      // and origin of the original 210px projection, including on a mirror.
      if (key === 'model' && player?.sheet) {
        const { width: w, height: h } = player.sheet
        el.style.width = w + 'px'
        el.style.height = h + 'px'
        el.style.left = (210 - w) / 2 + 'px'
        el.style.top = (210 - h) / 2 + 'px'
      }
      // Apply night lighting before the last scale. Filtering an already
      // transformed image blurs eyes, toy prints and small gift ribbons.
      const track = document.createElement('div')
      track.className = 'sprite-track'
      if (actor === 'santa') track.style.height = (210 * 336) / 624 + 'px'
      track.append(el)
      node = { el, track }
      cast.append(track)
      pieces.set(key, node)
    }
    const { el } = node
    if (node.src !== src) {
      node.src = src
      el.src = decoded.get(src)?.src || src
      el.toggleAttribute('data-glow', src.endsWith('/top-gold.webp'))
    }
    node.key = key
    node.actor = actor
    node.image = decoded.get(src)
    node.art = undefined
    if (el.hidden) el.hidden = false
    move(node, x, y, width, rotate, opacity, sign * facing, actor === 'santa' ? 336 / 624 : 1, originX)
    return el
  }
  function sprite(
    key,
    actor,
    frame,
    x,
    y,
    width = stage.size,
    rotate = 0,
    opacity = 1,
    facing = 1,
    originX = x,
  ) {
    place(key, asset(actor, frame), actor, x, y, width, rotate, opacity, facing, originX)
  }
  // A held object follows the ground under its owner, even when the object
  // itself is above a steeper part of the track.
  function prop(key, art, x, y, width, rotate = 0, opacity = 1, originX = x, cell) {
    // Respond around the moving mounting point, keeping the held edge
    // of a bell attached throughout the recoil.
    const tapped = stage.tap(key)
    if (tapped && art !== 'snow-friend') {
      const turn = -tapped.side * tapped.swing
      if (art === 'bell' && scene.id !== 'penguin-bells') {
        const a = (rotate * Math.PI) / 180
        rotate += turn * 22
        const b = (rotate * Math.PI) / 180
        const reach = width * 0.44
        x += reach * (Math.sin(a) - Math.sin(b))
        y += reach * (Math.cos(b) - Math.cos(a))
      } else if (
        art === 'top-gold' ||
        art === 'leaf' ||
        key.startsWith('toss') ||
        key.startsWith('thanks')
      ) {
        rotate += turn * (art === 'top-gold' ? 58 : 21)
      }
    }
    const el = place(
      key,
      asset(art),
      null,
      x,
      y,
      width,
      rotate,
      art === 'snowball' ? opacity * 0.72 : opacity,
      art === 'box' ? sign : 1,
      originX,
    )
    const body = pieces.get(key)
    body.art = art
    if (key === 'letter' || key === 'leaf' || key.startsWith('toss')) {
      // These follow the owner's snow lane but never emit a footprint.
      const floor = stage.top + stage.floor + offset(screenX(originX))
      const lift = floor - body.middle - width * 0.42
      shade(body, floor, lift)
      shadows.place(body, floor, lift, serial, stage)
    }
    if (art === 'snow-friend') el.lastElementChild.style.objectPosition = 'center ' + cell * 20 + '%'
    if (art !== 'snowball') return
    // The snow grains turn with the ball but the village light stays
    // above it. Sample a small patch at its base so that the ball won't
    // reflect a nearby fence or the bushes in the foreground.
    const id = 'light:' + key
    let reflection = pieces.get(id)
    if (!reflection) {
      reflection = snowPatch(cast, 'snow-light', key, 7)
      reflection.el.style.setProperty('--face', sign)
      pieces.set(id, reflection)
    }
    reflection.serial = serial
    const left = screenX(x)
    const top = stage.top + y + offset(screenX(originX))
    reflection.place(
      left,
      top,
      width,
      width,
      opacity * 0.62,
      order,
      left,
      top + width * 0.39,
      stage.mapWidth,
      stage.mapHeight,
    )
    // Match the irregular mask to the rolling sprite, including on the
    // mirrored track. Undo that spin for the light from the sky.
    if (!reflection.el.hidden) {
      reflection.el.style.transform += ' scaleX(' + sign + ') rotate(' + rotate + 'deg)'
      reflection.el.style.setProperty('--spin', -rotate + 'deg')
    }
  }
  const groundOffset = (x) => offset(screenX(x))
  function modelLight(dx) {
    const center = screenX(liveModel.origin + (stage.porch ? 0 : dx) * liveModel.span)
    const floor = aerial || stage.porch ? liveModel.foot : stage.top + stage.floor + offset(center)
    liveModel.shelter = aerial ? 0 : canopyShade(game, center, floor, liveModel.span)
    const incident = stage.day ? undefined : game.nightLight?.(center, floor, liveModel.span, stage.now)
    liveModel.illumination = incident ? Math.max(incident.r, incident.g, incident.b) : 0
    const distance = stage.porch
      ? airPath(stage.top + stage.porch.y, stage.mapHeight) * stage.porch.distant
      : 0
    return { shelter: liveModel.shelter, incident, distance }
  }
  function settleKeeper(anchor, width, x) {
    if (stage.porch) {
      anchor.dx = 0
      return 0
    }
    if (scene.actor === 'keeper' && anchor?.contacts)
      anchor.landingY = keeperFooting(anchor, width, x, stage, groundOffset)
    return anchor?.landingY ?? 0
  }
  function model(x, y, width, seconds, angle = 0, pitch = 0, roll = 0, opacity = 1, bank = 0, focus) {
    if (player.frame) {
      const frame = player.frame(scene.actor === 'georgy' ? stage.time : seconds, roll, focus)
      const landing = settleKeeper(frame, width, x)
      const el = place(
        'model',
        frame.src,
        scene.actor,
        x + (frame.dx ?? 0) * width,
        y + landing + (frame.dy ?? 0) * width,
        width,
        scene.actor === 'georgy'
          ? fallbackBank(stage.tap('model'))
          : (-(frame.roll ?? roll) * 180) / Math.PI,
        opacity,
        1,
      )
      const body = pieces.get('model')
      body.image = frame.image ?? player.images?.get(frame.src)
      body.sheet = player.sheet
      body.cell = frame.cell
      if (frame.cell != null) {
        const { width: w, height: h } = player.sheet
        el.style.objectPosition = -(frame.cell % 4) * w + 'px ' + -Math.floor(frame.cell / 4) * h + 'px'
      }
      return frame.dx == null ? undefined : frame
    }
    const camera = game.fieldCamera
    let projected = 0
    if (camera?.scale > 1 && opacity > 0) {
      const px = camera.x + screenX(x) * camera.scale
      const py = camera.y + (stage.top + y) * camera.scale
      const half = width * camera.scale * 0.5
      if (px > -half && px < stage.w + half && py > -half && py < stage.mapHeight + half)
        projected = half * 2
    }
    liveModel.origin = x
    liveModel.span = width
    liveModel.foot = stage.top + y + width * 0.38
    const anchor = player.pose(
      scene.clip,
      seconds,
      sign,
      angle,
      pitch,
      roll,
      stage.time,
      bank,
      focus,
      projected,
      stage.day,
      modelLight,
    )
    const landing = settleKeeper(anchor, width, x)
    move(liveModel, x + (anchor?.dx ?? 0) * width, y + landing, width, 0, opacity, 1)
    // A reused canvas still holds the previous projection until the first pose.
    if (canvas.dataset.model !== scene.actor) canvas.dataset.model = scene.actor
    liveModel.facing = sign
    // WebGL banks the aircraft inside a stationary canvas.
    if (scene.actor === 'airmail' || scene.actor === 'flamingo')
      liveModel.spin = (-sign * roll * 180) / Math.PI
    return anchor
  }
  function snow(key, texture, x, y, width, opacity, facing) {
    const hollow = texture === 'hollow'
    let patch = pieces.get(key)
    if (!patch) {
      patch = snowPatch(cast, hollow ? 'snow-print' : 'snow-spray', key)
      pieces.set(key, patch)
    }
    patch.serial = serial
    patch.el.toggleAttribute('data-reverse', facing < 0)
    const height = width * (hollow ? 62 / 192 : 91 / 160)
    patch.place(
      x,
      y,
      width,
      height,
      opacity,
      hollow ? 0 : order + 2,
      x,
      y,
      stage.mapWidth,
      stage.mapHeight,
    )
  }
  function paint(now = performance.now()) {
    if (player?.interrupted?.aborted) return
    stage.now = now
    serial++
    order = 0
    stage.day = game.classList.contains('day')
    if (stage.size > 0) {
      // The paw and glass share the camera transform. Sample the live
      // branch on the scene clock for growth, sway and the strike itself.
      if (revision !== fill.revision) {
        tracks.clear()
        revision = fill.revision
      }
      door?.update(stage.time)
      play(stage)
      if (door) {
        const node = player?.pose ? canvas : pieces.get('model')?.track
        if (node) {
          const cut = (stage.porch?.cut ?? 0) * 100
          node.style.clipPath = cut
            ? player?.pose
              ? 'inset(0 ' + cut + '% 0 0)'
              : 'inset(0 0 0 ' + cut + '%)'
            : ''
        }
        layer.toggleAttribute('data-porch', !!stage.porch)
        game.toggleAttribute('data-porch', !!stage.porch)
      }
      if (grounded) {
        const bed = game.snowBed
        if (!bed?.paint(cast, stage, supports, serial, history.marks)) tracks.paint(stage.time, snow)
      }
    } else {
      game.snowBed?.hide(cast)
      if (player?.pose) {
        canvas.style.opacity = '0'
        liveModel.opacity = 0
      }
    }
    settle()
    for (const piece of pieces.values()) {
      if (piece.serial !== serial) {
        if (!piece.el.hidden) piece.el.hidden = true
        if (piece.lit) shineSprite(piece)
      } else if (
        piece.track &&
        piece.lightFrame !== serial &&
        piece.art !== 'top-gold' &&
        !piece.el.hidden
      ) {
        // A held prop has no footprint. Light it at its actual altitude.
        const foot = piece.middle + piece.height * 0.38
        shade(piece, foot, 0)
      }
    }
    input.refresh(stage.time)
    feedback.commit(stage.size > 0 && layer.isConnected && !document.hidden)
  }
  resize()
  // A growing fir is scenery, not a layout change. Keep the same mark,
  // stride, clock and snow prints even if the flight finishes first.
  // Follow real changes of the playfield, such as a phone rotation.
  const observer = new ResizeObserver(resize)
  observer.observe(view)
  observer.observe(game)
  if (door) {
    // The 3D valley reprojects shortly after ResizeObserver handles the
    // actor layer. Rebind the very same step, never restart an entrance.
    game.addEventListener(
      'valley-sources',
      () => {
        if (!stage.trip?.porch || !game.valleyDoors || stage.time >= stage.trip.start) return
        stage.trip = visitorTrip(stage)
        if (serial && !document.hidden) paint()
      },
      { signal },
    )
  }
  const rail = game.querySelector(':scope > .rail')
  if (rail) observer.observe(rail)
  const instrument = game.querySelector('.gramophone-place')
  if (instrument) observer.observe(instrument)
  const lights = game.querySelector(':scope > .clearing-lamps')
  if (lights) observer.observe(lights)
  return {
    get duration() {
      return stage.trip?.duration ?? scene.duration
    },
    sample(elapsed) {
      return stageSample(elapsed, scene.actor, !!player?.pose)
    },
    get interrupted() {
      return player?.interrupted?.aborted
    },
    useFrames(replacement) {
      delete canvas.dataset.model
      player = replacement
    },
    render(ms, now) {
      if (!serial && scene.actor === 'wind') startWind(side, signal, now - ms)
      stage.p = clamp(ms / this.duration)
      stage.time = ms / 1000
      paint(now)
    },
    close() {
      observer.disconnect()
      if (door) {
        door.close()
        canvas.style.removeProperty('clip-path')
        delete layer.dataset.door
        delete layer.dataset.porch
        game.removeAttribute('data-porch')
      }
      shadows.close()
      if (grounded && revision === fill.revision) leaveTracks(game, history.marks)
      game.snowBed?.hide(cast)
      cast.remove()
      foreground(false)
    },
  }
}

const active = new WeakMap()

export async function runScene(
  layer,
  view,
  scene,
  side,
  signal,
  prepared,
  requestedAt = performance.now(),
  {
    keepAlive,
    following,
    onReady,
    onProgress,
    onPause,
    onResume,
    count = 1,
    duo,
    doorway: fromHouse,
  } = {},
) {
  signal.throwIfAborted()
  active.get(layer)?.()
  const canvas = layer.firstElementChild
  const primary = new AbortController()
  const interactions = new AbortController()
  const guests = duo ? [duo] : companions(scene, allowPreparation() ? count : 1)
  if (duo && count === 3 && duo.actor !== 'wind') guests.push(scenes.find((s) => s.actor === 'wind'))
  const cast = [scene, ...guests].map((guest, index) => ({
    scene: guest,
    side: index === 1 ? (side === 'left' ? 'right' : 'left') : side,
    controller: index ? new AbortController() : primary,
  }))
  // Load in parallel with the cels. A slow or unavailable pressure mesh
  // never holds the first frame hostage.
  if (cast.some(({ scene: s }) => usesSnow(s))) layer.parentElement.snowBed?.warm()
  let companionTimer
  const stop = () => {
    if (active.get(layer) !== stop) return
    clearTimeout(companionTimer)
    active.delete(layer)
    interactions.abort()
    for (const guest of cast) guest.controller.abort()
    layer.style.removeProperty('clip-path')
    layer.lastElementChild.replaceChildren()
    delete layer.dataset.scene
    delete layer.dataset.door
    delete layer.dataset.side
    delete layer.dataset.behind
    delete layer.dataset.touched
    delete layer.dataset.companion
    delete layer.dataset.wind
    delete canvas.dataset.model
  }
  active.set(layer, stop)
  signal.addEventListener('abort', stop, { once: true })
  async function resources(progress) {
    const warm = await prepared
    primary.signal.throwIfAborted()
    if (warm) {
      primary.signal.addEventListener('abort', warm.cancel, { once: true })
      warm.progress = progress
      if (warm.portion != null) progress(warm.portion)
      const cast = await warm.ready
      primary.signal.throwIfAborted()
      // The WebGL context can disappear after compilation, before the
      // entrance. Re-evaluate the live canvas and pick its fallback.
      if (cast && !cast[1]?.interrupted?.aborted) return cast
      warm.cancel()
    }
    return loadCast(layer, view, scene, primary.signal, side, progress)
  }
  try {
    // Ask for the first 3D context at a cut, never in the middle of
    // a sprite's run. No imports for a canvas without WebGL2.
    if (
      !actors &&
      scene.kind === '2d' &&
      following?.kind === '3d' &&
      allowPreparation() &&
      canRender(canvas)
    )
      import('./actors.js')
        .then((module) => {
          actors = module
        })
        .catch(() => {})

    // Do not announce a complete download while a requested partner is
    // still fetching its frames. Autoplay may drop a slow optional guest.
    const portions = duo && onProgress ? cast.map(() => 0) : null
    function loaded(index, fraction) {
      if (!portions) return
      portions[index] = Math.max(portions[index], fraction)
      onProgress(portions.reduce((a, b) => a + b, 0) / portions.length)
    }
    const ready = await Promise.all(
      cast.map(async (guest, index) => {
        const current = guest.controller.signal
        const prepare = index
          ? (progress) => loadCast(layer, view, guest.scene, current, guest.side, progress)
          : resources
        try {
          const [{ variant, frames }, player] = await loadAct(
            current,
            prepare,
            keepAlive,
            portions ? (fraction) => loaded(index, fraction) : index ? undefined : onProgress,
          )
          loaded(index, 1)
          guest.ready = true
          // A slow optional model must not hold back a ready visitor. Only
          // requested groups wait until every member is ready.
          if (!index && !duo && cast.length > 1) {
            companionTimer = setTimeout(() => {
              for (const extra of cast) if (!extra.ready) extra.controller.abort()
            }, 1200)
          }
          return { ...guest, scene: variant, frames, player }
        } catch (error) {
          if (!index || duo) throw error
          guest.controller.abort()
        }
      }),
    )
    clearTimeout(companionTimer)
    primary.signal.throwIfAborted()
    const actorsReady = ready.filter(Boolean)
    const pair = corridors(actorsReady.map((guest) => guest.scene))
    const dock = layer.parentElement.querySelector(':scope > .chat-dock')
    const home = fromHouse && entrance(layer.parentElement, scene, actorsReady.length, dock)
    if (home) {
      actorsReady[0].side = home.side
      actorsReady[0].scene = { ...actorsReady[0].scene, door: home }
      layer.dataset.door = home.name
    }
    if (dock) {
      const layout = measure(layer.parentElement, view, side)
      for (const guest of actorsReady)
        if (guest.scene.actor !== 'wind')
          guest.side = dockEntrance(guest.scene.id, guest.side, layout, dock.offsetLeft)
    } else {
      for (const guest of actorsReady) {
        if (guest.scene.door) continue
        const { id } = guest.scene
        const delivery = id === 'santa-gift' || id === 'airmail-letter'
        if (!delivery && (Object.hasOwn(sky, id) || id.startsWith('georgy-'))) continue
        const layout = measure(layer.parentElement, view, guest.side, id, null, pair)
        const entrance = delivery
          ? deliveryEntrance(id, guest.side, layout)
          : snowEntrance(layout, id, guest.side)
        if (entrance === guest.side) guest.initial = layout
        else guest.side = entrance
      }
    }
    layer.dataset.side = ready[0].side
    layer.dataset.scene = scene.id
    if (actorsReady.length > 1)
      layer.dataset.companion = actorsReady
        .slice(1)
        .map((guest) => guest.scene.id)
        .join(' ')
    const input = sceneInput(layer, view, interactions.signal)
    onReady?.()
    await Promise.all(
      actorsReady.map((guest) =>
        playAct(layer, view, guest, pair, requestedAt, { keepAlive, onPause, onResume, input }),
      ),
    )
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
}

// Each projection owns its cancellation signal and footprints. Never cut
// off a slow departure just because a shorter companion already left.
async function playAct(
  layer,
  view,
  { scene, side, controller: local, player, frames, initial },
  pair,
  requestedAt,
  { keepAlive, onPause, onResume, input },
) {
  const [, play] = groups.find(([entries]) => Object.hasOwn(entries, scene.id))
  const canvas = layer.firstElementChild
  const projectionFrame = projection(
    layer,
    view,
    scene,
    side,
    player,
    frames,
    play,
    local.signal,
    pair,
    initial,
    input,
  )
  keepAlive?.(projectionFrame.duration)
  if (scene.actor === 'wind') layer.dataset.wind = side
  local.signal.addEventListener(
    'abort',
    () => {
      projectionFrame.close()
      if (scene.kind === '3d') delete canvas.dataset.model
      if (scene.actor === 'wind') delete layer.dataset.wind
    },
    { once: true },
  )
  try {
    await new Promise((resolve, reject) => {
      let start,
        previous = -1,
        raf
      function draw(now) {
        // The camera is already returning while the module and poses load.
        // Overlap only the blank interval. Never skip a visible entrance frame.
        start ??=
          scene.id === 'cat-paw'
            ? Math.min(now, Math.max(requestedAt, now - scene.duration * pawEntrance))
            : now
        const elapsed = now - start
        if (elapsed >= projectionFrame.duration) return resolve()
        if (projectionFrame.interrupted) {
          // Pause at this instant while the sheets decode. Keep the
          // entrance, cue and footprints. Retry WebGL on the next act.
          onPause?.()
          loadAct(
            local.signal,
            (progress) => renderedFrames(scene, local.signal, progress),
            keepAlive,
          ).then((replacement) => {
            if (local.signal.aborted) return
            projectionFrame.useFrames(replacement)
            onResume?.()
            start += performance.now() - now
            previous = -1
            raf = requestAnimationFrame(draw)
          }, reject)
          return
        }
        const frame = projectionFrame.sample(elapsed)
        if (frame !== previous) {
          previous = frame
          try {
            projectionFrame.render(elapsed, now)
          } catch (error) {
            reject(error)
            return
          }
        }
        raf = requestAnimationFrame(draw)
      }
      local.signal.addEventListener(
        'abort',
        () => {
          cancelAnimationFrame(raf)
          resolve()
        },
        { once: true },
      )
      raf = requestAnimationFrame(draw)
    })
  } finally {
    local.abort()
  }
}
