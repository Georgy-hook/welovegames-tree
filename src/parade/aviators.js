import { Quaternion, Vector3 } from 'three'

// The two enamel highlights are part of the authored mesh. As the bird
// banks, slide them on the curved lenses and keep their backs tangent to
// the glass. No additional pass, screen texture or animation clock.
export function aviatorReflections(body) {
  const rigs = []
  for (const name of ['Shades1', 'Shades-1']) {
    const frame = body.getObjectByName(name)
    if (!frame) continue
    const lens = frame.children.find((part) => part.name.startsWith('Lens'))
    if (!lens) continue
    const { position: center, scale: r } = lens
    const face = new Vector3(0, 0, Math.sign(frame.position.z))
    const normal = new Vector3()
    const highlights = []
    for (const part of frame.children) {
      if (!/^(Sky_reflection|Glint)/.test(part.name)) continue
      const { x, y, z } = part.position
      const u = (x - center.x) / r.x
      const v = (y - center.y) / r.y
      normal.set(u / r.x, v / r.y, (z - center.z) / (r.z * r.z)).normalize()
      const plane = new Quaternion().setFromUnitVectors(normal, face).multiply(part.quaternion)
      highlights.push({ part, u, v, plane })
    }
    if (highlights.length) rigs.push({ frame, face, center, r, highlights })
  }
  if (!rigs.length) return
  const normal = new Vector3(),
    light = new Vector3(),
    inverse = new Quaternion()
  return (facing, gleam) => {
    for (const { frame, face, center, r, highlights } of rigs) {
      // The stage has not been mirrored yet. Keep the glints aligned to
      // the same half vector as the enamel, even on a right-hand entrance.
      frame.getWorldQuaternion(inverse).invert()
      if (gleam) light.copy(gleam)
      else light.set(-0.42, 0.71, 1.64).normalize()
      if (facing < 0) light.x *= -1
      light.applyQuaternion(inverse)
      const du = light.x * 0.18
      const dv = (light.y - 0.36) * 0.14
      for (const { part, u, v, plane } of highlights) {
        const a = u + du,
          b = v + dv,
          c = face.z * Math.sqrt(Math.max(0, 1 - a * a - b * b))
        part.position.set(a * r.x, b * r.y, c * r.z).add(center)
        normal.set(a / r.x, b / r.y, c / r.z).normalize()
        part.quaternion.setFromUnitVectors(face, normal).multiply(plane)
        part.updateMatrix()
      }
    }
  }
}
