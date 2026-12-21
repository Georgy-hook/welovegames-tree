import { playForest, forest } from './forest.js'
import { playCat, cat } from './cat.js'
import { playSky, sky } from './sky.js'
import { playVisitors, visitors } from './visitors.js'
import { treeCue } from './treeEffects.js'
import { clamp } from './math.js'

const counts = { cat: 12, santa: 6, rabbit: 4, elf: 4, penguin: 4, fox: 4 }
const takes = {
  Cruise: [8, 16 / 19],
  Homeward: [6, 1 / 5.48],
  Greet: [12, 13.6],
  Tea: [12, 16.1],
  Window: [10, 11.8],
  Toast: [25, 4],
  Look: [14, 2.12],
  Nod: [10, 1.2],
}
const groups = [
  [forest, playForest],
  [cat, playCat],
  [sky, playSky],
  [visitors, playVisitors],
]
const asset = (name, i) => (i == null ? '/art/' + name + '.webp' : '/parade/' + name + '/' + i + '.webp')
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

async function performer(canvas, { actor, clip }, signal) {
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
  const [count, duration] = takes[clip]
  const loop = clip === 'Cruise' || clip === 'Homeward'
  const frames = await loadFrames(frameList('fallback/' + clip, count), signal)
  return {
    frame(seconds) {
      const t = Math.max(0, seconds) / duration
      return frames[loop ? Math.floor(t * count) % count : Math.round(clamp(t) * (count - 1))].src
    },
  }
}

// Coordinates are measured once per layout change. All paths run from
// near to far, so a right-hand entrance mirrors props and timing together.
function measure(game, view, side) {
  const box = view.getBoundingClientRect()
  const origin = game.getBoundingClientRect()
  const w = 2 * (box.left + box.width / 2 - origin.left)
  const h = box.height
  const size = Math.min(148, Math.max(38, Math.min(h * 0.26, w * 0.225)))
  return {
    w,
    h,
    size,
    floor: h * 0.956,
    stop: Math.min(w * 0.28, Math.max(w * 0.175, w * 0.25 - h * 0.043)),
    top: box.top - origin.top,
    local(point) {
      const x = point.x - origin.left
      return { x: side === 'left' ? x : w - x, y: point.y - box.top }
    },
  }
}

function projection(layer, view, scene, side, player, frames, play) {
  const game = layer.parentElement
  const canvas = layer.firstElementChild
  const cast = layer.lastElementChild
  const sign = side === 'left' ? 1 : -1
  const pieces = new Map()
  const decoded = new Map(frames.map((img) => [img.getAttribute('src'), img]))
  let serial = 0,
    order = 0,
    fired = false
  const stage = { ...scene, side, game, layer, sprite, prop, model, cue }
  function resize() {
    const layout = measure(game, view, side)
    const changed = layout.w !== stage.w || layout.h !== stage.h || layout.top !== stage.top
    Object.assign(stage, layout)
    const front = scene.actor === 'cat' || (stage.w < stage.h * 1.48 && !sky[scene.id])
    layer.toggleAttribute('data-front', front)
    layer.style.clipPath = 'inset(0px ' + Math.max(0, game.clientWidth - stage.w) + 'px 0px 0px)'
    // ResizeObserver runs before paint. Project the same instant into the new
    // opening even if the 30 Hz clock skips this frame during rotation.
    if (changed && serial && layer.isConnected && !document.hidden) paint()
  }
  function move(el, x, y, width, rotate, opacity, facing, ratio = 1) {
    const left = (sign === 1 ? x : stage.w - x) - 105
    const top = stage.top + y - 105 * ratio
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
    el.style.zIndex = ++order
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
    move(el, x, y, width, rotate, opacity, sign * facing, actor === 'santa' ? 336 / 624 : 1)
  }
  function sprite(key, actor, frame, x, y, width = stage.size, rotate = 0, opacity = 1, facing = 1) {
    place(key, asset(actor, frame), actor, x, y, width, rotate, opacity, facing)
  }
  function prop(key, art, x, y, width, rotate = 0, opacity = 1) {
    place(key, asset(art), null, x, y, width, rotate, opacity, 1)
  }
  function model(x, y, width, seconds, angle = 0, pitch = 0, roll = 0, opacity = 1) {
    if (player.frame) {
      place(
        'model',
        player.frame(seconds),
        scene.actor,
        x,
        y,
        width,
        (-roll * 180) / Math.PI,
        opacity,
        1,
      )
      return
    }
    player.pose(scene.clip, seconds, sign, angle, pitch, roll)
    move(canvas, x, y, width, 0, opacity, 1)
  }
  function cue(type, at) {
    if (fired || stage.p < at) return
    fired = true
    treeCue(game, type, side)
  }
  function paint() {
    serial++
    order = 0
    play(stage)
    for (const piece of pieces.values()) {
      if (piece.serial !== serial && !piece.el.hidden) piece.el.hidden = true
    }
  }
  resize()
  const observer = new ResizeObserver(resize)
  observer.observe(view)
  observer.observe(game)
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

export async function runScene(layer, view, scene, side, signal) {
  const canvas = layer.firstElementChild
  const [group, play] = groups.find(([entries]) => Object.hasOwn(entries, scene.id))
  const urls = [scene.actor, ...group[scene.id]].flatMap((name) =>
    counts[name] ? frameList(name, counts[name]) : name === scene.actor ? [] : [asset(name)],
  )
  const local = new AbortController()
  const stop = () => local.abort()
  signal.addEventListener('abort', stop, { once: true })
  const timeout = setTimeout(stop, 15000)
  let projectionFrame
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
    if (player?.pose) canvas.dataset.model = scene.actor
    projectionFrame = projection(layer, view, scene, side, player, frames, play)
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
    // A superseded load must never clear a more recent scene on this canvas.
    if (!signal.aborted || projectionFrame) {
      projectionFrame?.close()
      delete layer.dataset.scene
      delete layer.dataset.side
      delete layer.dataset.touched
      delete canvas.dataset.model
    }
  }
}
