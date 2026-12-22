import { playForest, forest } from './forest.js'
import { loadFrames } from './frameLoader.js'
import { framesFor } from './sceneFrames.js'
import { snowFriend } from './catalog.js'
import { playCat, cat, pawEntrance, pawVariant } from './cat.js'
import { playSky, sky } from './sky.js'
import { playVisitors, visitors } from './visitors.js'
import { cloudSheet } from './cloudFlight.js'
import { keeperSheet, keeperPoseAt } from './keeperSheets.js'
import { treeCue } from './treeEffects.js'
import { clamp, ease } from './math.js'
import { clearing, dockEntrance } from './clearing.js'
import { visitorStop } from './visitorStop.js'
import { snowTracks } from './snow.js'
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
const frameList = (name, n) => Array.from({ length: n }, (_, i) => asset(name, i))

function sceneUrls(scene, group) {
  const urls = [scene.actor, ...group[scene.id]].flatMap((name) => {
    const poses = framesFor(name, scene.id, scene.target)
    if (poses) return poses.map((frame) => asset(name, frame))
    return name === scene.actor ? [] : [asset(name)]
  })
  if (
    (group !== sky && scene.actor !== 'georgy') ||
    scene.id === 'santa-gift' ||
    scene.id === 'airmail-letter'
  )
    urls.push('/parade/powder.webp')
  return urls
}

async function sceneImages(scene, group, view, signal, side) {
  const variant = pawVariant(scene, view, side)
  return { variant, frames: await loadFrames(sceneUrls(variant, group), signal) }
}

function loadCast(layer, view, scene, signal, side) {
  const [group] = groups.find(([entries]) => Object.hasOwn(entries, scene.id))
  return Promise.all([
    sceneImages(scene, group, view, signal, side),
    scene.kind === '3d' ? performer(layer.firstElementChild, scene, signal) : null,
  ])
}

// Only the next act of an explicit playlist, after the previous renderer
// has stopped. Prepare a single representation (3D or frames). No clock,
// pose, footprints or tree interactions run during this pause.
export function prepareScene(scene, signal, layer, view) {
  const network = navigator.connection
  if (signal.aborted || network?.saveData || ['slow-2g', '2g', '3g'].includes(network?.effectiveType))
    return
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal.addEventListener('abort', cancel, { once: true, signal: controller.signal })
  const ready = loadCast(layer, view, scene, controller.signal).catch(() => {
    // Release the other half of a failed load before the on-demand retry.
    cancel()
    return null
  })
  return { ready, cancel }
}

// A 2D-only visit must not import Three.js just to clean up an unused canvas.
let actors
export function releaseCanvas(canvas) {
  actors?.releaseStage(canvas)
}

function canRender(canvas) {
  if (!window.WebGL2RenderingContext) return false
  try {
    return (
      canvas
        .getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' })
        ?.isContextLost() === false
    )
  } catch {
    // A browser policy may throw when creating the context instead of returning null.
    return false
  }
}

async function performer(canvas, scene, signal) {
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
      const model = import('./actors.js').then((module) => {
        actors = module
        return actors.createActor(canvas, actor, interrupted)
      })
      return { ...(await Promise.race([model, lost])), interrupted }
    } catch (error) {
      live.abort()
      signal.throwIfAborted()
      console.warn('Using rendered frames for ' + actor, error)
    }
  }
  return renderedFrames(scene, signal)
}

async function renderedFrames({ actor, clip, duration: length }, signal) {
  if (actor === 'flamingo') {
    const { flamingoFrames } = await import('./flamingoFrames.js')
    signal.throwIfAborted()
    return flamingoFrames(loadFrames, signal)
  }
  if (actor === 'keeper') {
    const sheet = keeperSheet(clip)
    const [offsets, contacts, sheets] = await Promise.all([
      import('./keeperFrames.json').then((data) => data.default[clip]),
      import('./keeperContacts.json').then((data) => data.default[clip]),
      loadFrames(frameList('fallback/' + clip + '-v2', sheet.pages), signal),
    ])
    signal.throwIfAborted()
    return {
      sheet,
      frame(seconds) {
        const pose = keeperPoseAt(sheet, offsets, contacts, seconds)
        return { ...pose, src: sheets[pose.page].src }
      },
    }
  }
  if (actor === 'georgy') {
    const sheet = cloudSheet(clip)
    const { pages, cells } = sheet
    // The rider's bank was captured in scene time.
    const urls = frameList('fallback/' + clip + '-v2', pages)
    const sheets = await loadFrames(urls, signal)
    return {
      sheet,
      frame(seconds) {
        const frame = Math.round(clamp((seconds * 1000) / length) * (pages * cells - 1))
        return {
          src: sheets[Math.floor(frame / cells)].src,
          cell: frame % cells,
          dx: 0,
        }
      },
    }
  }
  // Only the propeller plane has a single repeating sequence.
  const frames = await loadFrames(frameList('fallback/' + clip, 6), signal)
  return {
    frame(seconds) {
      const t = Math.max(0, seconds) * 5.48
      return {
        src: frames[Math.floor(t * frames.length) % frames.length].src,
      }
    },
  }
}

// Coordinates are measured once per layout change. All paths run from
// near to far, so a right-hand entrance mirrors props and timing together.
function measure(game, view, side, id) {
  const box = view.getBoundingClientRect()
  const origin = game.getBoundingClientRect()
  const w = 2 * (box.left + box.width / 2 - origin.left)
  const h = box.height
  const top = box.top - origin.top
  const rail = game.querySelector(':scope > .rail')?.getBoundingClientRect()
  const sideControls = Boolean(rail && rail.bottom > box.top)
  const plant = view.querySelector('.plant')?.getBoundingClientRect()
  const treeWidth = Math.min(plant?.width ?? h * 0.77, box.width)
  const controls = sideControls ? rail.right - origin.left : 0
  const layout = {
    mapWidth: origin.width,
    mapHeight: origin.height,
    w,
    h,
    top,
    treeWidth,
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
      const x = point.x - origin.left
      return { x: side === 'left' ? x : w - x, y: point.y - box.top }
    },
  }
  if (!id) return layout
  const horn = game.querySelector('.gramophone-place')?.getBoundingClientRect()
  if (horn?.width) {
    layout.gramophone = {
      left: horn.left - origin.left,
      right: horn.right - origin.left,
      top: horn.top - origin.top,
      bottom: horn.bottom - origin.top,
    }
    if ((side === 'left' && id.startsWith('georgy-')) || id === 'flamingo-santa')
      layout.skyRoom = Math.max(h * 0.28, horn.top - box.top - Math.min(14, h * 0.028))
  }
  if (!Object.hasOwn(sky, id) && !id.startsWith('georgy-')) {
    Object.assign(
      layout,
      visitorStop(id, side, layout, {
        rail: controls,
        treeWidth,
        gramophone: layout.gramophone,
        dock: game.querySelector(':scope > .chat-dock')?.offsetLeft,
      }),
    )
  }
  return layout
}

function projection(layer, view, scene, side, player, frames, play, signal) {
  const game = layer.parentElement
  const canvas = layer.firstElementChild
  const cast = layer.lastElementChild
  const sign = side === 'left' ? 1 : -1
  const aerial = Object.hasOwn(sky, scene.id) || scene.actor === 'georgy'
  const screenX = (x) => (sign === 1 ? x : stage.w - x)
  function offset(x) {
    if (aerial) return 0
    const bend = stage.slope(x)
    if (!front) return bend
    // At arm's length the projected ornament sets the exact horizon.
    // On the way in and out still follow the path past the gramophone.
    const hit = stage.hit
    const distance = Math.abs(x - screenX(hit.x)) / hit.size
    return Math.max(0, stage.floor + bend - hit.floor) * ease(distance - 0.6)
  }
  const pieces = new Map()
  const supports = new Map()
  const liveModel = { el: canvas }
  const tracks = snowTracks()
  const decoded = new Map(frames.map((img) => [img.getAttribute('src'), img]))
  let serial = 0,
    order = 0,
    fired = false,
    front = false
  const stage = {
    ...scene,
    side,
    game,
    layer,
    sprite,
    prop,
    model,
    cue,
    signal,
    ground,
    foreground,
  }
  function foreground(on) {
    // Only the kitten touching an exposed bauble can step in front.
    front = on && scene.toy === true
    layer.toggleAttribute('data-front', front)
  }
  function resize() {
    if (signal.aborted) return
    const layout = measure(game, view, side, scene.id)
    layout.groundSize = layout.size
    if (aerial) layout.size = layout.airSize
    const changed =
      layout.mapWidth !== stage.mapWidth ||
      layout.mapHeight !== stage.mapHeight ||
      layout.w !== stage.w ||
      layout.h !== stage.h ||
      layout.rail !== stage.rail ||
      layout.treeWidth !== stage.treeWidth ||
      layout.skyRoom !== stage.skyRoom ||
      layout.gramophone?.left !== stage.gramophone?.left ||
      layout.gramophone?.bottom !== stage.gramophone?.bottom ||
      layout.size !== stage.size ||
      layout.top !== stage.top ||
      layout.stop !== stage.stop ||
      layout.floor !== stage.floor
    Object.assign(stage, layout)
    if (changed) tracks.clear()
    layer.style.clipPath = 'inset(0px ' + Math.max(0, game.clientWidth - stage.w) + 'px 0px 0px)'
    // ResizeObserver runs before paint. Project the same instant into the new
    // opening even if the scene clock skips this frame during rotation.
    if (changed && serial && layer.isConnected && !document.hidden) paint()
  }
  function ground(key, x, feetY, width, lift = 0, opacity = 1, originX = x) {
    let support = supports.get(key)
    if (!support) {
      support = { seat: createSnowSeat(cast, key), owner: key.split('-')[0] }
      supports.set(key, support)
    }
    // Both feet follow the slope at the actor's centre. Leave the footprint
    // in panorama coordinates, even when the actor turns or lifts a foot.
    const left = screenX(x)
    const y = stage.top + feetY + offset(screenX(originX))
    support.serial = serial
    support.point = {
      x: left,
      y,
      width,
      lift,
      opacity,
      mapWidth: stage.mapWidth,
      mapHeight: stage.mapHeight,
      impact: key === 'cloud' ? 0 : tracks.touch(key, stage.time, left, y, width, lift, opacity),
    }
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
      }
      point.order = (body?.order || 0) + 1
      seat.update(point)
    }
  }
  function move(body, x, y, width, rotate, opacity, facing, ratio = 1, originX = x) {
    const { el } = body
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
    el.style.opacity = clamp(opacity)
    order += 2
    body.center = center
    body.width = width
    body.order = order
    el.style.zIndex = order
  }
  function place(key, src, actor, x, y, width, rotate, opacity, facing, originX = x) {
    let node = pieces.get(key)
    if (!node) {
      const el = document.createElement('img')
      el.alt = ''
      el.draggable = false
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
      cast.append(el)
      node = { el }
      pieces.set(key, node)
    }
    const { el } = node
    if (node.src !== src) {
      node.src = src
      el.src = decoded.get(src)?.src || src
      el.toggleAttribute('data-glow', src.endsWith('/top-gold.webp'))
    }
    node.serial = serial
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
    if (art === 'snow-friend') el.style.objectPosition = 'center ' + cell * 20 + '%'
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
  function model(x, y, width, seconds, angle = 0, pitch = 0, roll = 0, opacity = 1, bank = 0, focus) {
    if (player.frame) {
      const frame = player.frame(scene.actor === 'georgy' ? stage.time : seconds, roll, focus)
      const el = place(
        'model',
        frame.src,
        scene.actor,
        x + (frame.dx ?? 0) * width,
        y,
        width,
        scene.actor === 'georgy' ? 0 : (-roll * 180) / Math.PI,
        opacity,
        1,
      )
      if (frame.cell != null) {
        const { width: w, height: h } = player.sheet
        el.style.objectPosition = -(frame.cell % 4) * w + 'px ' + -Math.floor(frame.cell / 4) * h + 'px'
      }
      return frame.dx == null ? undefined : frame
    }
    const anchor = player.pose(scene.clip, seconds, sign, angle, pitch, roll, stage.time, bank, focus)
    move(liveModel, x + (anchor?.dx ?? 0) * width, y, width, 0, opacity, 1)
    return anchor
  }
  function cue(type, at) {
    if (fired || stage.p < at) return
    fired = true
    treeCue(game, type, side, signal, scene.id)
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
  function paint() {
    if (player?.interrupted?.aborted) return
    serial++
    order = 0
    if (stage.size > 0) {
      play(stage)
      tracks.paint(stage.time, snow)
    } else if (player?.pose) canvas.style.opacity = '0'
    settle()
    for (const piece of pieces.values()) {
      if (piece.serial !== serial && !piece.el.hidden) piece.el.hidden = true
    }
  }
  resize()
  const observer = new ResizeObserver(resize)
  observer.observe(view)
  observer.observe(game)
  const plant = view.querySelector('.plant')
  if (plant) observer.observe(plant)
  const instrument = game.querySelector('.gramophone-place')
  if (instrument) observer.observe(instrument)
  return {
    get interrupted() {
      return player?.interrupted?.aborted
    },
    useFrames(replacement) {
      delete canvas.dataset.model
      player = replacement
    },
    render(ms) {
      stage.p = clamp(ms / scene.duration)
      stage.time = ms / 1000
      paint()
    },
    close() {
      observer.disconnect()
      cast.replaceChildren()
      layer.removeAttribute('data-front')
      layer.style.removeProperty('clip-path')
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
) {
  signal.throwIfAborted()
  active.get(layer)?.()
  const canvas = layer.firstElementChild
  const [, play] = groups.find(([entries]) => Object.hasOwn(entries, scene.id))
  const local = new AbortController()
  let projectionFrame
  const stop = () => {
    if (local.signal.aborted) return
    local.abort()
    if (active.get(layer) !== stop) return
    active.delete(layer)
    projectionFrame?.close()
    delete layer.dataset.scene
    delete layer.dataset.side
    delete layer.dataset.touched
    delete canvas.dataset.model
  }
  active.set(layer, stop)
  signal.addEventListener('abort', stop, { once: true })
  async function resources() {
    const warm = await prepared
    local.signal.throwIfAborted()
    if (warm) {
      local.signal.addEventListener('abort', warm.cancel, { once: true })
      const cast = await warm.ready
      local.signal.throwIfAborted()
      // The WebGL context can disappear after compilation, before the
      // entrance. Re-evaluate the live canvas and pick its fallback.
      if (cast && !cast[1]?.interrupted?.aborted) return cast
      warm.cancel()
    }
    return loadCast(layer, view, scene, local.signal, side)
  }
  const timeout = setTimeout(stop, 15000)
  try {
    const ready = resources()
    // Image decoding and driver shader compilation are not abortable.
    // Free the playlist immediately even if the driver never resolves.
    const cancelled = new Promise((_, reject) => {
      local.signal.addEventListener('abort', () => reject(local.signal.reason), { once: true })
    })
    const [{ variant, frames }, player] = await Promise.race([ready, cancelled])
    local.signal.throwIfAborted()
    clearTimeout(timeout)
    // Pick an entrance once. A docked chat can occupy the right-hand mark,
    // but toggling it mid-walk must never flip a visitor or move the tree.
    const dock = layer.parentElement.querySelector(':scope > .chat-dock')
    if (dock)
      side = dockEntrance(scene.id, side, measure(layer.parentElement, view, side), dock.offsetLeft)
    if (player?.pose) canvas.dataset.model = scene.actor
    projectionFrame = projection(layer, view, variant, side, player, frames, play, local.signal)
    layer.dataset.side = side
    layer.dataset.scene = scene.id
    await new Promise((resolve, reject) => {
      // Sample by elapsed time, not the last painted timestamp. A 75 Hz
      // display should not turn a 30 Hz walk into 25 uneven steps.
      const rate = scene.kind === '2d' ? 60 : 30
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
        if (elapsed >= scene.duration) return resolve()
        if (projectionFrame.interrupted) {
          // Pause at this instant while the sheets decode. Keep the
          // entrance, cue and footprints. Retry WebGL on the next act.
          const deadline = setTimeout(stop, 15000)
          renderedFrames(scene, local.signal)
            .then((replacement) => {
              if (local.signal.aborted) return
              projectionFrame.useFrames(replacement)
              start += performance.now() - now
              previous = -1
              raf = requestAnimationFrame(draw)
            }, reject)
            .finally(() => clearTimeout(deadline))
          return
        }
        const frame = Math.floor(((elapsed + 1) * rate) / 1000)
        if (frame !== previous) {
          previous = frame
          try {
            projectionFrame.render(elapsed)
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
    clearTimeout(timeout)
    signal.removeEventListener('abort', stop)
    stop()
  }
}
