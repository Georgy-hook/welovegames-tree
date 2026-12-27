import { ease } from './math.js'

// All times are in the actor's clock. Pausing for a WebGL fallback must
// not consume the response while the same pose is still on the screen.
export function replyAt(age, side) {
  if (!(age >= 0 && age < 0.8)) return
  const pulse = ease(age / 0.145) * ease((0.42 - age) / 0.275)
  const settle = ease((age - 0.42) / 0.125) * ease((0.8 - age) / 0.255)
  return { age, pulse, swing: pulse - 0.24 * settle, side }
}

// The same character can play more than one part. In a race or escort,
// prefer the guest actually tapped to the host of the scene.
const voices = {
  cat: ['meow', 'love', 1.08],
  rabbit: ['bounce', 'leaf', 1.23],
  penguin: ['blip', 'snow', 1.18],
  elf: ['pop', 'top-gold', 1.08],
  fox: ['soft', 'love', 1.24],
  santa: ['bell', 'top-gold', 1.08],
  keeper: ['knock', 'love', 0.93],
  georgy: ['pop', 'love', 1.05],
  airmail: ['whoosh', 'snow', 1.22],
  flamingo: ['air', 'love', 1.18],
  wind: ['whoosh', 'snow', 0.92],
}
const accents = {
  'keeper-tea': ['glass', 'love', 0.87],
  'keeper-window': ['light', 'top-gold', 1.09],
  'georgy-toast': ['glass', 'love', 1.08],
  'georgy-look': ['sparkle', 'top-gold', 1.12],
  'elf-mail': ['rustle', 'love', 1.04],
  'elf-gifts': ['bonus', 'top-gold', 1.12],
  'penguin-bells': ['bell', 'snow', 1.37],
  'penguin-avalanche': ['snowball', 'snow', 0.94],
  'fox-star': ['sparkle', 'top-gold', 1.17],
  'fox-hide': ['pop', 'love', 1.26],
  'fox-lantern': ['light', 'top-gold', 1.15],
  'rabbit-hurdles': ['bounce', 'snow', 1.23],
  'airmail-loop': ['zip', 'top-gold', 0.89],
  'flamingo-dive': ['catch', 'love', 1.14],
  'santa-gift': ['bonus', 'gift', 0.98],
  'santa-star': ['sparkle', 'top-gold', 0.95],
}
const props = {
  'snow-friend': ['soft', 'snow', 0.95],
  'top-gold': ['sparkle', 'top-gold', 1.32],
  'heart-toy': ['glass', 'love', 1.22],
  bell: ['bell', 'top-gold', 1.26],
  snowball: ['snowball', 'snow', 1.12],
  box: ['knock', 'top-gold', 1.1],
  gift: ['pop', 'top-gold', 1.13],
  mail: ['rustle', 'love', 1.16],
  leaf: ['rustle', 'leaf', 1.34],
}

export function responseFor(scene, actor, art) {
  if (art) return props[art] ?? ['glass', 'top-gold', 1.15]
  return (scene.actor === actor && accents[scene.id]) || voices[actor]
}

// Choose a readable arc near the actual contact, even if the actor's
// centre is out of frame. Convert back to map space once for the flight.
export function replyPlacement(stage, body, point, direction) {
  const { x = 0, y = 0, scale = 1 } = stage.game.fieldCamera ?? {}
  const wind = stage.actor === 'wind'
  const px = wind ? 27 : Math.max(16, Math.min(30, body.width * scale * 0.21))
  const tapX = x + point.x * scale
  const tapY = y + point.y * scale
  const limit = (v, min, max) => Math.max(min, Math.min(v, max))
  const left = Math.max(0, x)
  const right = Math.min(stage.w, x + stage.w * scale)
  const edge = Math.min((right - left) / 2, px * 1.16)
  const centre = wind ? tapX : limit(x + body.center * scale, tapX - px, tapX + px)
  const head = wind ? tapY : y + (body.middle - body.height * 0.26) * scale
  const sy = limit(head, tapY - 1.6 * px, tapY)
  // Near the top toolbar let the sparks cascade down from the tap.
  const down = sy - stage.top < px * 2.8 && stage.mapHeight - tapY > px * 3
  // Let a descending heart pass beside the rider, clear of the face.
  const shift = down && !wind ? (centre < (left + right) / 2 ? px : -px) : 0
  const sx = limit(centre + shift, left + edge, right - edge)
  const dir = sx - left < px * 3 ? 1 : right - sx < px * 3 ? -1 : direction
  return {
    x: (sx - x) / scale,
    y: ((down ? tapY : sy) - y) / scale,
    size: px / scale,
    dir,
    vertical: down ? -1 : 1,
    wind,
  }
}

// The stage already has a bank of miniature artwork. A brief wake in
// village coordinates stays put when the camera moves. No extra paint loop.
function echo(layer, signal, icon, { x, y, size, dir, vertical, wind }) {
  const group = document.createElement('div')
  group.className = 'parade-reply'
  group.style.left = x + 'px'
  group.style.top = y + 'px'
  group.style.width = size + 'px'
  layer.lastElementChild.append(group)
  const count = wind ? 7 : 3
  const flights = []
  function clear() {
    signal.removeEventListener('abort', clear)
    for (const flight of flights) flight.cancel()
    group.remove()
  }
  signal.addEventListener('abort', clear, { once: true })
  for (let i = 0; i < count; i++) {
    const node = document.createElement('img')
    node.alt = ''
    node.draggable = false
    node.src = wind ? '/hud/flakes/' + (i % 6) + '.webp' : '/hud/' + (i ? 'flakes/' + i : icon) + '.webp'
    group.append(node)
    const lane = wind ? (i - 3) / 3 : [0.27, -0.5, 0.88][i]
    const dx = (wind ? 1.76 + lane : lane) * dir * size
    const lift = vertical * size * (wind ? 1.9 - 0.86 * lane : i ? 1.48 : 2.26)
    const angle = dir * (wind ? 154 : i ? 93 : 16)
    const bend = wind ? dir * size * (i % 2 ? -1.08 : 0.42) : 0
    const pose = (x, y, turn, scale, opacity, offset) => ({
      transform:
        'translate(-50%, -50%) translate(' +
        x +
        'px,' +
        y +
        'px) rotate(' +
        turn +
        'deg) scale(' +
        scale +
        ')',
      opacity,
      offset,
    })
    const flight = node.animate(
      [
        pose(0, 0, -0.6 * angle, 0.22, 0, 0),
        pose(dx * 0.24 + bend, -lift * 0.48, -0.22 * angle, 1.05, 1, 0.23),
        pose(dx * 0.74 + bend * 0.4, -lift * 0.9, 0.44 * angle, 0.94, 0.96, 0.6),
        pose(dx, -lift, angle, 0.58, 0, 1),
      ],
      { duration: wind ? 740 : 680, delay: i * 26, fill: 'both' },
    )
    flights.push(flight)
  }
  flights.at(-1).onfinish = clear
}

export function sceneReplies(stage, cast, playFx) {
  const active = new Map()
  function tap(key) {
    const hit = active.get(key)
    if (!hit) return
    const reply = replyAt(stage.time - hit.at, hit.side)
    if (!reply) active.delete(key)
    return reply
  }
  function answer(body, point, away) {
    const { game, side, layer, signal, time = 0, actor, id } = stage
    if (signal.aborted || !cast.isConnected) return
    const { key, art } = body
    const previous = active.get(key)
    if (previous && time - previous.at < 0.36) return
    const scale = game.fieldCamera?.scale ?? 1
    const dir = side === 'right' ? -1 : 1
    const wind = actor === 'wind'
    active.set(key, { at: time, side: away * dir })
    const [sound, icon, pitch] = responseFor(stage, body.actor, art)
    const pan = (game.fieldCamera?.x ?? 0) + point.x * scale
    playFx(sound, {
      scope: 'scene',
      signal,
      volume: 0.66,
      rate: pitch,
      pan: (pan / stage.mapWidth - 0.5) * 1.12,
      cue: { at: performance.now() },
    })
    if (body.track && ['gift', 'box', 'mail', 'snowball', 'toy1'].includes(art)) {
      // Keep held props in the guest's grasp while the highlight travels over them.
      body.track.animate(
        [
          { filter: 'none' },
          { filter: 'brightness(1.22) drop-shadow(0 0 10px #fff3ae)', offset: 0.32 },
          { filter: 'none' },
        ],
        { duration: 340, easing: 'ease-out' },
      )
    }
    echo(layer, signal, icon, replyPlacement(stage, body, point, wind ? dir : away))
    if (wind || art === 'snowball' || art === 'snow-friend') {
      game.dispatchEvent(
        new CustomEvent('figure-impact', {
          detail: {
            x: point.x,
            y: point.y,
            radius: wind ? 135 : 88,
            strength: wind ? 0.64 : 0.39,
            direction: wind ? dir : away,
          },
        }),
      )
    }
    layer.dispatchEvent(new CustomEvent('parade-reply', { detail: { id, key, actor: body.actor, art } }))
  }
  return { tap, answer }
}
