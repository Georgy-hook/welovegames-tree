import { MathUtils, Vector3 } from 'three'

// Bakery local coordinates in hamlet.glb. The Glaze Sea arch rises to
// 1.947 m. The stone landing hides its bottom 6 cm. Each step is a
// separate footfall, including the last one on the snow beyond the riser.
const panelX = -1.063
const panelZ = 1.809
const sill = 0.285
const opening = 1.947 - sill
const halfWidth = 0.468

// Run with street layout only. The camera transform applied to the whole
// clearing will also move the visitor, so use unzoomed CSS coordinates.
export function valleyDoors(set, camera, width, height) {
  const house = set.find((item) => item.name === 'Bakery')
  if (!house || !(width > 0 && height > 0)) return []
  const { x, y, z, scale, yaw } = house
  const right = Math.cos(yaw) * scale
  const front = Math.sin(yaw) * scale
  const point = new Vector3()
  function screen(wx, wy, wz) {
    point.set(wx, wy, wz).project(camera)
    const u = (1 + point.x) * width * 0.5
    const v = (1 - point.y) * height * 0.5
    point.set(wx, wy + opening * scale, wz).project(camera)
    return { x: u, y: v, height: v - (1 - point.y) * height * 0.5 }
  }
  function project(side, rise, depth) {
    return screen(x + side * right + depth * front, y + rise * scale, z + depth * right - side * front)
  }
  const entry = project(panelX, sill, panelZ)
  const left = project(panelX - halfWidth, sill, panelZ)
  const rightEdge = project(panelX + halfWidth, sill, panelZ)
  const snow = -y / scale
  const base = project(panelX, snow, 2.77)
  // Narrow maps need a straighter exit to clear the tree. On wide maps
  // the visitor turns into the square, clear of the front lanterns.
  // Intersect that lane with the snow to keep the actor in perspective.
  const across = MathUtils.smoothstep(width / height, 0.83, 1.15)
  const u = MathUtils.lerp(0.7, (base.x - entry.height * 0.84) / width, across)
  const v = MathUtils.lerp(0.56, project(panelX, snow, 4.1).y / height, across)
  const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld)
  point
    .set(2 * u - 1, 1 - 2 * v, 0)
    .unproject(camera)
    .sub(eye)
  point.multiplyScalar(-eye.y / point.y).add(eye)
  const gate = screen(point.x, 0, point.z)
  const path = [
    project(panelX, sill, 2.24),
    project(panelX, 0.191, 2.43),
    project(panelX, 0.097, 2.64),
    base,
    gate,
  ]
  return [{ name: house.name, side: 'right', ...entry, width: rightEdge.x - left.x, path }]
}
