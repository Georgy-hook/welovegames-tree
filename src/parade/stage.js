import { playForest, forest } from './forest.js'
import { snowFriend } from './catalog.js'
import { playCat, cat } from './cat.js'
import { playSky, sky } from './sky.js'
import { playVisitors, visitors } from './visitors.js'
import { cloudSheets } from './cloudFlight.js'
import { treeCue } from './treeEffects.js'
import { clamp, mix } from './math.js'
import { clearing, dockEntrance } from './clearing.js'
import { visitorStop } from './visitorStop.js'
import { snowTracks } from './snow.js'
import { createSnowSeat, snowPatch } from '../snowSeat.js'

const counts = { cat: 12, santa: 6, rabbit: 4, elf: 4, penguin: 4, fox: 4 }
const takes = {
  Cruise: [8, 16 / 19],
  Homeward: [6, 1 / 5.48],
}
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

async function loadFrames(urls, signal) {
  return Promise.all(
    urls.map(async (url) => {
      const image = new Image()
      image.decoding = 'async'
      image.src = url
      await image.decode()
      signal.throwIfAborted()
      return image
    }),
  )
}

async function performer(canvas, { actor, clip, duration: length }, signal) {
  // Avoid fetching any GLB on devices that cannot display one.
  if (
    'WebGL2RenderingContext' in window &&
    canvas
      .getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' })
      ?.isContextLost() === false
  ) {
    try {
      const { createActor } = await import('./actors.js')
      signal.throwIfAborted()
      return await createActor(canvas, actor, signal)
    } catch (error) {
      signal.throwIfAborted()
      console.warn('Using rendered frames for ' + actor, error)
    }
  }
  if (actor === 'keeper' || actor === 'georgy') {
    const [offsets, contacts] =
      actor === 'keeper'
        ? await Promise.all([
            import('./keeperFrames.json').then((data) => data.default[clip]),
            import('./keeperContacts.json').then((data) => data.default[clip]),
          ])
        : []
    const pages = offsets ? offsets.length / 8 : cloudSheets[clip]
    signal.throwIfAborted()
    // Both visitors use 4 × 2 WebP sheets. Only the walk needs a separate
    // horizontal track. The rider's bank was captured in scene time.
    const urls = frameList('fallback/' + clip, pages).map(
      (url) => url + (offsets ? '?sheet=2' : '?sheet=3'),
    )
    const sheets = await loadFrames(urls, signal)
    return {
      frame(seconds) {
        const t = clamp((seconds * 1000) / length) * (pages * 8 - 1)
        const i = Math.floor(t)
        const frame = Math.round(t)
        return {
          src: sheets[Math.floor(frame / 8)].src,
          cell: frame % 8,
          contacts: contacts?.[frame],
          dx: offsets ? mix(offsets[i], offsets[i + 1] ?? offsets[i], t - i) : 0,
        }
      },
    }
  }
  const [count, duration] = takes[clip]
  const frames = await loadFrames(frameList('fallback/' + clip, count), signal)
  return {
    frame(seconds) {
      const t = Math.max(0, seconds) / duration
      return {
        src: frames[Math.floor(t * count) % count].src,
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
  if (side === 'left' && id?.startsWith('georgy-')) {
    const horn = game.querySelector('.gramophone-place')?.getBoundingClientRect()
    if (horn?.width) layout.skyRoom = Math.max(h * 0.28, horn.top - box.top - Math.min(14, h * 0.028))
  } else if (id?.startsWith('keeper-') || id?.startsWith('fox-')) {
    const box = game.querySelector('.gramophone-place')?.getBoundingClientRect()
    Object.assign(
      layout,
      visitorStop(id, side, layout, {
        rail: controls,
        treeWidth,
        gramophone: box && {
          left: box.left - origin.left,
          right: box.right - origin.left,
          top: box.top - origin.top,
          bottom: box.bottom - origin.top,
        },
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
  const offset = (x) => (aerial || front ? 0 : stage.slope(x))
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
      layout.size !== stage.size ||
      layout.top !== stage.top ||
      layout.stop !== stage.stop ||
      layout.floor !== stage.floor
    Object.assign(stage, layout)
    if (changed) tracks.clear()
    layer.style.clipPath = 'inset(0px ' + Math.max(0, game.clientWidth - stage.w) + 'px 0px 0px)'
    // ResizeObserver runs before paint. Project the same instant into the new
    // opening even if the 30 Hz clock skips this frame during rotation.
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
  function move(body, x, y, width, rotate, opacity, facing, ratio = 1) {
    const { el } = body
    const center = screenX(x)
    const left = center - 105
    const top = stage.top + y + offset(center) - 105 * ratio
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
  function place(key, src, actor, x, y, width, rotate, opacity, facing) {
    let node = pieces.get(key)
    if (!node) {
      const el = document.createElement('img')
      el.alt = ''
      el.draggable = false
      if (actor) el.dataset.actor = actor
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
    move(node, x, y, width, rotate, opacity, sign * facing, actor === 'santa' ? 336 / 624 : 1)
    return el
  }
  function sprite(key, actor, frame, x, y, width = stage.size, rotate = 0, opacity = 1, facing = 1) {
    place(key, asset(actor, frame), actor, x, y, width, rotate, opacity, facing)
  }
  function prop(key, art, x, y, width, rotate = 0, opacity = 1) {
    place(key, asset(art), null, x, y, width, rotate, opacity, art === 'box' ? sign : 1)
    if (art !== 'packed-snow') return
    // The snow grains turn with the ball but the village light stays
    // above it. Sample a small patch at its base so that the ball won't
    // reflect a nearby fence or the bushes in the foreground.
    const id = 'light:' + key
    let reflection = pieces.get(id)
    if (!reflection) {
      reflection = snowPatch(cast, 'snow-light', key, 7)
      pieces.set(id, reflection)
    }
    reflection.serial = serial
    const left = screenX(x)
    const top = stage.top + y + offset(left)
    reflection.place(
      left,
      top,
      width,
      width,
      opacity * 0.55,
      order,
      left,
      top + width * 0.39,
      stage.mapWidth,
      stage.mapHeight,
    )
  }
  function model(x, y, width, seconds, angle = 0, pitch = 0, roll = 0, opacity = 1, bank = 0) {
    if (player.frame) {
      const frame = player.frame(scene.actor === 'georgy' ? stage.time : seconds)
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
      if (frame.cell != null)
        el.style.objectPosition =
          -(frame.cell % 4) * 210 + 'px ' + -Math.floor(frame.cell / 4) * 210 + 'px'
      return frame.dx == null ? undefined : frame
    }
    const anchor = player.pose(scene.clip, seconds, sign, angle, pitch, roll, stage.time, bank)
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
  if (instrument && (scene.actor === 'keeper' || scene.actor === 'fox' || scene.actor === 'georgy'))
    observer.observe(instrument)
  return {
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

export async function runScene(layer, view, scene, side, signal) {
  signal.throwIfAborted()
  active.get(layer)?.()
  const canvas = layer.firstElementChild
  const [group, play] = groups.find(([entries]) => Object.hasOwn(entries, scene.id))
  const urls = [scene.actor, ...group[scene.id]].flatMap((name) =>
    counts[name] ? frameList(name, counts[name]) : name === scene.actor ? [] : [asset(name)],
  )
  if (
    (group !== sky && scene.actor !== 'georgy') ||
    scene.id === 'santa-gift' ||
    scene.id === 'airmail-letter'
  )
    urls.push('/parade/powder.webp')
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
  const timeout = setTimeout(stop, 15000)
  try {
    const ready = Promise.all([
      loadFrames(urls, local.signal),
      scene.kind === '3d' ? performer(canvas, scene, local.signal) : null,
    ])
    // Image decoding and driver shader compilation are not abortable.
    // Free the playlist immediately even if the driver never resolves.
    const cancelled = new Promise((_, reject) => {
      local.signal.addEventListener('abort', () => reject(local.signal.reason), { once: true })
    })
    const [frames, player] = await Promise.race([ready, cancelled])
    local.signal.throwIfAborted()
    clearTimeout(timeout)
    // Pick an entrance once. A docked chat can occupy the right-hand mark,
    // but toggling it mid-walk must never flip a visitor or move the tree.
    const dock = layer.parentElement.querySelector(':scope > .chat-dock')
    if (dock)
      side = dockEntrance(scene.id, side, measure(layer.parentElement, view, side), dock.offsetLeft)
    if (player?.pose) canvas.dataset.model = scene.actor
    projectionFrame = projection(layer, view, scene, side, player, frames, play, local.signal)
    layer.dataset.side = side
    layer.dataset.scene = scene.id
    await new Promise((resolve, reject) => {
      let start,
        previous = -Infinity,
        raf
      function draw(now) {
        start ??= now
        const elapsed = now - start
        if (elapsed >= scene.duration) return resolve()
        if (now - previous >= 1000 / 30 - 1.5) {
          previous = now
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
