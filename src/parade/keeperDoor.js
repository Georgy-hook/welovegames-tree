import { clamp, ease, mix } from './math.js'

// The map is reflected once by the actor stage. All the porch dimensions
// come from the same fixed camera as the real steps, independent of pan.
const openTime = 0.48
const arrival = 0.26
const cadence = 0.385
const heading = 0.68
const pitch = 0.061

export function entrance(game, scene, count, dock) {
  if (scene.id !== 'keeper-hello' || count !== 1 || dock) return
  const door = game.valleyDoors?.find((item) => item.name === 'Bakery')
  if (!door || door.path.length < 5 || door.width < 16 || door.height < 30) return
  const camera = game.fieldCamera
  const x = (camera?.x ?? 0) + door.x * (camera?.scale ?? 1)
  const y = (camera?.y ?? 0) + (door.y - door.height * 0.5) * (camera?.scale ?? 1)
  if (x < 0 || x > game.clientWidth || y < 0 || y > game.clientHeight) return
  return door
}

export function doorway(game, name) {
  let open = false
  function swing(next, immediate = false) {
    if (!immediate && next === open) return
    open = next
    game.dispatchEvent(new CustomEvent('door-light', { detail: { name, open, immediate } }))
  }
  return {
    update(time) {
      swing(time < arrival + cadence * 5)
    },
    close() {
      swing(false, true)
    },
  }
}

export function porchWalk(s, width, door, previous) {
  const { w, top, floor, stop } = s
  const scale = Math.min(1, width / (door.path.at(-1).height * 1.05))
  const project = (point) => ({
    x: w - point.x,
    y: point.y - top,
    width: point.height * scale,
  })
  const steps = [door, ...door.path].map(project)
  const [entry, , , , snow, gate] = steps
  const finish = { x: stop, y: floor + s.slope(w - stop), width }
  // Estimate strides on the depth-compressed snow. From the first landing
  // on the porch to the path below it, each riser gets one footfall.
  function strides(a, b) {
    const span = (a.width + b.width) / 2
    return Math.hypot(a.x - b.x, (a.y - b.y) * 3.25) / (span * 0.14)
  }
  const toGate = Math.min(9, Math.max(4, Math.round(strides(snow, gate))))
  const across = Math.min(17, Math.max(6, Math.round(strides(gate, finish))))
  // Add pairs, keeping the stock take's support foot for the wave.
  const before = previous?.before ?? Math.min(11, Math.ceil((4 + toGate + across - 6) / 2))
  const count = 6 + before * 2
  const bend = previous?.bend ?? Math.min(count - 4, 4 + toGate)
  const end = arrival + count * cadence
  const low = s.mapWidth < s.mapHeight
  const turn = { x: gate.x, y: gate.y, width: gate.width }
  // A phone has a line of lanterns directly ahead of the bakery. Pass on
  // their tree side before curving back towards the player's greeting spot.
  if (low && s.lamps) turn.x = Math.max(turn.x, w - s.lamps.left + 0.17 * gate.width)
  const pts = steps.slice(0, 5)
  function span(a, b, fraction, approach) {
    const u = fraction
    const x = approach && low ? ease((u - 0.22) / 0.78) : mix(u, ease(u), 0.42)
    return {
      x: mix(a.x, b.x, x),
      y: mix(a.y, b.y, mix(u, ease(u), 0.36)),
      width: mix(a.width, b.width, mix(u, ease(u), 0.42)),
    }
  }
  for (let i = 5; i <= bend; i++) pts.push(span(snow, turn, (i - 4) / (bend - 4), false))
  for (let i = bend + 1; i <= count; i++) pts.push(span(turn, finish, (i - bend) / (count - bend), true))
  const route = { pts, before, bend, count, end, entry, opening: door.width }
  // The Greet action plants the left shoe first. Each step stays put
  // until the opposite leg takes the weight, even around the lamp bend.
  route.soles = pts.map((_, i) => {
    const pose = porchPose(route, arrival + (i + 0.5) * cadence)
    const across = i % 2 ? 1 : -1
    const yaw = heading + pose.angle
    const offset = across * (0.127 / 2.07) * pose.width
    return {
      x: pose.x + Math.cos(yaw) * offset,
      y: pose.y - Math.sin(yaw) * Math.sin(pitch + pose.pitch) * offset,
    }
  })
  return route
}

// Interpolate the projected body with a continuous tangent at footfalls.
// By the last pose the camera, scale and floor match the normal greeting.
export function porchPose(route, time) {
  const { pts, count, entry, opening } = route
  const phase = clamp((time - arrival) / (route.end - arrival)) * count
  const i = Math.min(count - 1, Math.floor(phase))
  const u = phase - i
  const a = pts[Math.max(0, i - 1)],
    b = pts[i],
    c = pts[i + 1],
    d = pts[Math.min(count, i + 2)]
  function read(key) {
    const from = i === 0 ? 0 : (c[key] - a[key]) * 0.5
    const to = i === count - 1 ? 0 : (d[key] - b[key]) * 0.5
    return mix(b[key], c[key], ease(u)) + u * (1 - u) * ((1 - u) * from - u * to)
  }
  const width = read('width')
  const x = read('x'),
    y = read('y')
  const tangentX = mix(c.x - a.x, d.x - b.x, u)
  const tangentY = mix(c.y - a.y, d.y - b.y, u)
  const weight = ease((count - phase) / 2)
  const yaw = Math.atan2(tangentX, Math.max(0.001, tangentY * 3.25))
  const facing = mix(0.1, Math.max(-0.55, Math.min(1.38, yaw)), ease((phase - 2.7) / 2))
  const sweep = 1 - Math.cos(ease(time / openTime) * Math.PI * 0.5)
  return {
    x,
    y,
    width,
    angle: (facing - heading) * weight,
    pitch: (0.115 - 0.056 * Math.sin(facing) - pitch) * weight,
    alpha: ease((time - 0.12) / 0.28),
    cut: time >= openTime ? 0 : clamp(0.5 + (entry.x - x + opening * (0.5 - sweep)) / width),
    snow: ease((phase - 3.8) / 0.5),
    distant: ease((count - phase) / (count - route.bend)),
    phase,
    soles: route.soles,
    blend: ease((count - phase) / 1.4) * ease(phase / 0.65),
    watch: ease((phase + 0.1) / 0.9) * ease((5.5 - phase) / 1.6),
  }
}
