// Distances in metres from the eye. Only a viewport resize changes the set.
// Pinching and panning transform the whole clearing, including the snow.
export const tilt = (6.5 * Math.PI) / 180
export const eye = 3.8
export const fov = 43
const focal = 2 * Math.tan((fov * Math.PI) / 360)
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi))

export function street(aspect) {
  const set = []
  const lamps = []
  const streetWidth = (d) => (Math.cos(tilt) * d + Math.sin(tilt) * eye) * aspect * focal
  function put(name, x, d, scale = 1, yaw = 0, y = -0.043) {
    set.push({ name, x, y, z: -d, scale, yaw })
    const source = (height, front, energy, side = 0) => {
      lamps.push([
        x + (Math.sin(yaw) * front + Math.cos(yaw) * side) * scale,
        y + height * scale,
        -d + (Math.cos(yaw) * front - Math.sin(yaw) * side) * scale,
        energy * scale * scale,
      ])
    }
    if (name === 'Lamp') source(2.23, 0, 4)
    if (name === 'Chalet') {
      source(1.48, 2.38, 2.1, -1.23)
      source(1.48, 2.38, 2.1, 1.23)
      source(3.21, 2.05, 0.95)
    }
    if (name === 'Workshop') {
      source(1.31, 2, 2.65, 0.3)
      source(1.47, 2, 0.75, -1.3)
    }
    if (name === 'Bakery') {
      source(1.28, 2.42, 2.7, 0.53)
      source(1.4, 2.01, 0.87, -1.06)
    }
    if (name === 'Inn') {
      source(1.51, 2.45, 2, -1.38)
      source(1.51, 2.45, 2, 1.38)
      source(3.33, 2.44, 1.3)
    }
    if (name === 'Clocktower') source(1.68, 1.83, 1.83)
    if (name === 'Fence') source(0.53, 0.13, 0.55)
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
  at('Chalet', 0.077, 15.2, Math.min(home * 1.12, aspect * 1.17), 0.41 - 0.22 * narrow)
  at('Bakery', 0.925, 16.3, Math.min(home * 1.09, aspect * 1.03), -0.38 + 0.23 * narrow)
  at('Inn', 0.835, 26.6, far * 1.11, -0.27)
  at('Clocktower', 0.318, 31.8, Math.min(1, far * 1.31), 0.18)
  at('Workshop', 0.648, 34.5, far, -0.13)
  at('Inn', 0.411, 40.5, far * 0.94, 0.13)
  if (aspect > 1.3) {
    at('Workshop', 0.14, 28.8, far * 0.97, 0.4)
    at('Chalet', 0.528, 46, 0.66, -0.16)
    at('Chalet', 0.73, 44, 0.78, 0.26)
  }
  // Lamps mark the ends of the timber railings. The open gate faces the fir.
  at('Lamp', 0.259, 13.35, trim * 1.23, -0.19)
  at('Lamp', 0.7 + clamp((aspect - 1.4) * 0.15, 0, 0.06), 14.52, trim * 1.12, 0.15)
  at('Lamp', 0.358, 25.9, trim * 0.91, -0.2)
  at('Lamp', 0.589, 24.3, trim * 0.93, 0.25)
  at('Fence', 0.138, 10.48, trim * 1.13, -0.31)
  at('Fence', 0.87, 11.38, trim * 1.22, 0.35)
  at('Fence', 0.763, 20.36, trim, 0.04)
  at('Fence', 0.259, 19.5, trim * 0.94, -0.44)
  at('Bench', 0.66, 19.38, trim * 1.16, -0.51)
  at('Sleigh', 0.128 + 0.062 * narrow, 9.17, trim * 0.93, 0.34)
  at('Holly', 0.027, 9.2, trim * 1.2, 0.93)
  at('Rowan', 0.205, 16.36, trim * 1.02, 0.13)
  at('Juniper', 0.212, 10, trim * 1.04, -0.61)
  at('Rowan', 0.978, 9.11, trim * 1.21, -0.13)
  at('Holly', 0.807, 11.12, trim * 0.97, 0.55)
  at('Juniper', 0.913, 10.36, trim * 1.03, -0.43)
  at('Holly', 0.766, 19.3, trim * 0.79, 1.32)
  at('Juniper', 0.297, 17.92, trim * 0.79, -0.08)
  at('Rowan', 0.325, 22.58, trim * 1.1, 0.33)
  // Just the tips of the near sprays enter frame. Their roots are below the HUD.
  const fringe = clamp(aspect * 0.82, 0.42, 1.12)
  for (const side of [-1, 1]) {
    const edge = (u) => (side === 1 ? 1 - u : u)
    for (const [name, frac, d, scale, angle, y] of [
      ['Juniper', 0.038, 6.66, 1.35, 0.73, -0.036],
      ['Holly', 0.003, 7.36, 1.48, 1.12, -0.025],
      [side > 0 ? 'Rowan' : 'Juniper', 0.111, 6.22, 1.06, 1.35, -0.014],
      ['Rowan', -0.028, 7.97, 0.94, 0.43, -0.02],
    ])
      put(name, (edge(frac) - 0.5) * streetWidth(d), d, scale * fringe, side * angle, y)
  }
  at('Spruce', 0.178, 23.33, far * 1.37, 0.2)
  at('Birch', 0.207, 20.4, far * 1.12, -0.34)
  at('Fir', 0.021, 22.1, far * 1.51, 0.67)
  at('Fir', 0.874, 21.92, far * 1.49, -0.41)
  at('Spruce', 0.731, 29.3, far * 1.07, 1.14)
  at('Birch', 0.961, 20.2, far * 1.39, 1.69)
  at('Spruce', 0.982, 23.52, far * 1.71, -0.89)
  at('Fir', 0.359, 28.45, far * 0.86, 1.83)
  at('Spruce', 0.581, 32, far * 0.94, 2)
  // A few uneven groups leave visible rock faces between the firs.
  const firs = [
    0.001, 0.043, 0.082, 0.141, 0.184, 0.236, 0.319, 0.366, 0.438, 0.49, 0.551, 0.618, 0.71, 0.764,
    0.805, 0.84, 0.931, 0.967, 0.99,
  ]
  for (let i = 0; i < firs.length; i++) {
    const f = firs[i],
      d = 58 + ((i * 7) % 8)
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
