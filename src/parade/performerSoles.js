// Effective spans of the visible edge in 320 px source space, fitted over
// each pose’s supported pitch range. Include the rear skate when it is
// close enough to graze the snow. The tucked blades are only used aloft.
export const elfSoles = [
  [
    [66, 98, 300],
    [225, 244, 300],
  ],
  [[136, 193, 300]],
  [[198, 236, 300]],
  [[120, 156, 300]],
  [[137, 208, 300]],
  [[139, 209, 300]],
  [[136, 208, 300]],
  [[137, 208, 300]],
  [[139, 212, 300]],
  [[137, 203, 300]],
]

export const penguinSoles = [
  [
    [119, 205, 300.5],
    [25, 40, 291],
  ],
  [[109, 192, 300.75]],
  [[97, 205, 300.5]],
  [[122, 191, 300.75]],
  [[126, 205, 301.5]],
  [[130, 207, 301]],
  [[97, 203, 300.75]],
  [[136, 156, 300.25]],
  [[133, 155, 300.75]],
  [[157, 179, 300]],
]

// Limits in degrees before the weight leaves the main blade. The first
// drawing also has to keep a raised rear skate from catching on the snow.
const heel = [4, 10.5, 6, 10, 9.5, 10, 5.5]
const toe = [4, 6, 8, 9, 8, 8, 9]
export function bladePitch(frame, angle) {
  const end = (angle < 0 ? heel : toe)[frame]
  if (!end) return angle
  const excess = Math.abs(angle) - end * 0.7
  if (excess <= 0) return angle
  // Ease into the limit so a touch still reads during a deep turn.
  return Math.sign(angle) * end * (0.7 + 0.3 * Math.tanh(excess / (end * 0.3)))
}

// Lower silhouette of bell.webp on the 267 px plate, every five degrees,
// from -45° to +45°. The clapper and rolled rim are not symmetric.
const rim = [
  145.3, 144.9, 143.4, 141.4, 139.2, 136.9, 134.7, 133.3, 132.4, 132, 133.2, 134.2, 135.2, 136, 136.3,
  136.2, 135.3, 133.4, 130.5,
]
const support = [-1, -10, -17, -21, -24, -22, -19, -14, -6, 1.5, 7, 9, 7, 2, -3, -9, -17, -26, -34]
const span = [35, 42, 45, 54, 59, 68, 75, 80, 81, 86, 66, 60, 54, 45, 41, 35, 30, 31, 29]
export function bellFoot(angle, width) {
  const f = Math.max(0, Math.min(18, angle / 5 + 9))
  const i = Math.min(17, Math.floor(f))
  const at = (data) => (width / 267) * (data[i] + (data[i + 1] - data[i]) * (f - i))
  return { depth: at(rim), x: at(support), width: at(span) }
}
