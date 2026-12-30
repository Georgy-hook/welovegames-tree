import { room } from './hearth.js'
import { tilt, eye, fov } from './air.js'

export { tilt, eye, fov }
export const lampHeight = 2.23

// Distances in metres from the eye. Only a viewport resize changes the set.
// Pinching and panning transform the whole clearing, including the snow.
const focal = 2 * Math.tan((fov * Math.PI) / 360)
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi))

export function street(aspect) {
  const set = []
  const lamps = []
  const streetWidth = (d) => (Math.cos(tilt) * d + Math.sin(tilt) * eye) * aspect * focal
  function put(name, x, d, scale = 1, yaw = 0, y = -0.043) {
    set.push({ name, x, y, z: -d, scale, yaw })
    const source = (height, front, energy, side = 0, id = 0) => {
      lamps.push([
        x + (Math.sin(yaw) * front + Math.cos(yaw) * side) * scale,
        y + height * scale,
        -d + (Math.cos(yaw) * front - Math.sin(yaw) * side) * scale,
        energy * scale * scale,
        id && set.find((p) => p.name === name) === set.at(-1) ? id : 0,
      ])
    }
    if (name === 'Lamp') source(lampHeight, 0, 8.6)
    if (name === 'Chalet') {
      source(1.48, 2.38, 2.1, -1.23)
      source(1.48, 2.38, 2.1, 1.23, room.chalet)
      source(3.21, 2.05, 0.95, 0, room.chaletLoft)
    }
    if (name === 'Workshop') {
      source(1.31, 2, 2.65, 0.3, room.workshop)
      source(1.47, 2, 0.75, -1.3)
    }
    if (name === 'Bakery') {
      source(1.28, 2.42, 2.7, 0.53, room.bakery)
      source(3.57, 1.92, 0.91, -0.28, room.bakeryLoft)
      source(1.4, 2.01, 0.87, -1.06, room.door)
    }
    if (name === 'Inn') {
      source(1.51, 2.45, 2, -1.38, room.innLeft)
      source(1.51, 2.45, 2, 1.38, room.innRight)
      source(3.33, 2.44, 1.3)
    }
    if (name === 'Clocktower') source(1.68, 1.83, 1.83)
    if (name === 'Fence') {
      source(1.02, 0.31, 0.52, -0.6025)
      source(1.02, 0.31, 0.52, 0.6025)
    }
  }
  const narrow = clamp((1.3 - aspect) / 0.84, 0, 1)
  const far = clamp(aspect * 0.68, 0.4, 1)
  const trim = clamp(aspect * 0.76, 0.5, 1)
  // Project foundations above the play strip. Portrait camera leaves a shorter
  // strip for the gramophone and lamps, so its buildings are farther uphill.
  // Deliberately keep this camera fixed while people switch trees or open chat.
  const bank = 8.6 + 7.6 * narrow
  const at = (name, f, d, s = 1, yaw = 0) => {
    const depth = d + bank
    const scale = (s * (d + bank * 0.7)) / d
    put(name, (f - 0.5) * streetWidth(depth), depth, scale, yaw, depth < 41 ? -0.054 : -0.1)
  }
  const home = clamp(aspect * 0.83, 0.5, 1.18)
  put('Range', -1, 70, 1, 0, -1.4)
  // The side lanes turn toward the square. No house is pasted against a
  // side wall of its neighbour, so the end gables can catch the low sun.
  at('Chalet', 0.134, 15.2, Math.min(home * 1.01, aspect * 1.09), 0.41 - 0.22 * narrow)
  at('Bakery', 0.852, 16.3, Math.min(home * 1.09, aspect * 1.03), -0.38 + 0.23 * narrow)
  at('Inn', 0.726, 26.6, far * 1.11, -0.27)
  at('Clocktower', 0.355 + 0.009 * narrow, 31.8, Math.min(1, far * 1.31), 0.18)
  at('Workshop', 0.622, 34.5, far, -0.13)
  at('Inn', 0.433, 40.5, far * 0.94, 0.13)
  if (aspect > 1.3) at('Chalet', 0.528, 46, 0.66, -0.16)
  // Lamps mark the ends of the timber railings. The open gate faces the fir.
  const endPost = clamp(0.322 - (aspect - 1.42) * 0.12, 0.25, 0.322)
  at('Lamp', endPost, 11.44, trim * 0.82, -0.19)
  at('Lamp', 0.963, 10.05, trim * 0.8, 0.15)
  at('Lamp', 0.377, 25.9, trim * 0.91, -0.2)
  at('Lamp', 0.589, 24.3, trim * 0.93, 0.25)
  at('Fence', 0.106, 9.91, trim * 0.81, -0.12)
  // Keep the whole staircase clear of the post on the narrowest phones.
  const rail = Math.min(trim, aspect * 1.02)
  at('Fence', 0.944 + narrow * 0.018, 7.72, rail * 0.53, 0.21)
  if (aspect > 1.5) {
    at('Fence', 0.763, 20.36, trim, 0.04)
    at('Fence', 0.259, 19.5, trim * 0.94, -0.44)
  }
  at('Bench', 0.66, 19.38, trim * 1.16, -0.51)
  // The gramophone moves to the outer bank in portrait. Park the sleigh
  // next to the hedge, leaving a strip of snow in front of its runners.
  const inset = clamp((1.77 - aspect) * 0.19, 0, 0.066)
  at('Sleigh', 0.103 - inset, 8.68 + narrow * 0.45, rail * (0.93 - 0.3 * narrow), 0.34 + 0.3 * narrow)
  at('Holly', 0.027 - 0.046 * narrow, 9.2, trim * 1.2, 0.93)
  at('Rowan', 0.225, 10.69, trim * 0.91, 0.13)
  at('Juniper', 0.222, 8.94, trim * 0.82, -0.61)
  at('Rowan', 0.986, 7.53, rail * 0.81, -0.13)
  at('Holly', 0.897 + narrow * 0.016, 7.52, rail * 0.65, 0.55)
  if (aspect > 1.5) at('Rowan', 0.325, 22.58, trim * 1.1, 0.33)
  // Just the tips of the near sprays enter frame. Their roots are below the HUD.
  const fringe = clamp(aspect * 0.82, 0.42, 1.12)
  for (const side of [-1, 1]) {
    const edge = (u) => (side === 1 ? 1 - u : u)
    const spray = (name, frac, d, scale, angle, y) =>
      put(name, (edge(frac) - 0.5) * streetWidth(d), d, scale * fringe, side * angle, y)
    spray('Juniper', 0.038, 6.66, 1.35, 0.73, -0.036)
    spray('Holly', 0.003, 7.36, 1.48, 1.12, -0.025)
    if (side > 0 || aspect > 0.7) spray(side > 0 ? 'Rowan' : 'Juniper', 0.111, 6.22, 1.06, 1.35, -0.014)
  }
  if (aspect > 2) at('Spruce', 0.178, 23.33, far * 1.37, 0.2)
  at('Birch', 0.207, 20.4, far * 1.12, -0.34)
  at('Fir', 0.021, 22.1, far * 1.51, 0.67)
  at('Fir', 0.874, 21.92, far * 1.49, -0.41)
  at('Birch', 0.961, 20.2, far * 1.39, 1.69)
  at('Spruce', 0.982, 23.52, far * 1.71, -0.89)
  at('Fir', 0.391, 28.45, far * 0.75, 1.83)
  at('Spruce', 0.581, 32, far * 0.94, 2)
  // A few uneven groups leave visible rock faces between the firs.
  const firs = [
    0.001, 0.043, 0.082, 0.141, 0.184, 0.236, 0.319, 0.366, 0.438, 0.49, 0.551, 0.618, 0.71, 0.764,
    0.805, 0.84, 0.931, 0.967, 0.99,
  ]
  for (let i = 0; i < firs.length; i++) {
    const f = firs[i],
      d = 58 + ((i * 7) % 8)
    if ((f < 0.22 || f > 0.64) && (aspect >= 1 || i % 2 === 0)) continue
    put(
      i % 2 ? 'Fir' : 'Spruce',
      (f - 0.5) * streetWidth(d),
      d,
      (0.78 + Math.sin(8.65 * i) * 0.25 + Math.abs(f - 0.5) * 1.89) * (0.48 + 0.52 * far),
      i * 2.39,
      0.015,
    )
  }
  put('Snowfield', 0, 0, 1, 0, 0)
  return { set, lamps }
}
