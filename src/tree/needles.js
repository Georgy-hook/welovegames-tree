// Estimate interception by the surrounding boughs above each shoot tip.
// The perpendicular distance to the upper branch tests its whole span,
// including the case where a short bough grows directly under a long one.
export function snowExposure(branches) {
  const tips = branches.map(({ yaw, pitch, length, needles, origin }) => {
    const span = (length + needles * 0.62) * Math.sin(pitch)
    return {
      x: Math.sin(yaw),
      z: Math.cos(yaw),
      span,
      slope: pitch > 1 ? 1 / Math.tan(pitch) : 0,
      height: pitch > 1 ? origin : origin + length,
      width2: (needles * 0.68) ** 2,
      needles,
    }
  })
  // A whorl generally has a narrow range of heights and lengths. Bound
  // its entire footprint, including ascending boughs and the needle fringe.
  // The grouping only affects pruning, so unordered branches also work.
  const groups = []
  for (let i = 0; i < tips.length; i++) {
    if (!i || branches[i].i !== branches[i - 1].i || branches[i].i == null)
      groups.push({ start: i, end: i, radius: 0, top: -Infinity })
    const group = groups[groups.length - 1]
    const b = tips[i]
    group.end++
    group.radius = Math.max(group.radius, Math.abs(b.span) + Math.sqrt(b.width2))
    group.top = Math.max(group.top, b.height + Math.max(0, b.slope * b.span))
  }
  return tips.map((tip) => {
    const x = tip.span * tip.x
    const z = tip.span * tip.z
    const y = tip.height + tip.span * tip.slope
    let cover = 0
    for (const { start, end, radius, top } of groups) {
      if (top <= y || Math.abs(tip.span) > radius + 1e-10) continue
      for (let j = start; j < end; j++) {
        const other = tips[j]
        if (other === tip || (other.slope <= 0 && other.height <= y)) continue
        const along = Math.max(0, Math.min(other.span, x * other.x + z * other.z))
        const distance2 = (x - along * other.x) ** 2 + (z - along * other.z) ** 2
        if (distance2 >= other.width2) continue
        const above = (other.height + other.slope * along - y) / other.needles
        if (above <= 0) continue
        cover = Math.max(cover, Math.min(1, above * 2) * (1 - distance2 / other.width2))
      }
    }
    return 1 - cover
  })
}

export const snowAmount = (value) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.62)

// Interpolate the distance above the bough, then resolve the snow line per
// fragment. Mixing the snow at the corners washes out the whole needle card.
export const vertexShader = `
attribute mat4 shoot;
attribute vec4 bough;
attribute vec4 tint;
uniform float daylight;
uniform vec3 shade;
varying vec3 lightColor;
varying vec2 surface;
varying vec2 texcoord;
void main() {
  vec4 p = shoot * vec4(position,1.);
  float r = length(p.xz);
  float reach = clamp(r * bough.w, 0., 1.);
  float above = (p.y - bough.x - bough.y * r) * bough.z;
  float sun = .83 - .28 * p.x / (r+1.) + daylight;
  float sky = .72 + .28 * tint.w;
  float light = max(.035, reach * reach * .91 + above * .69 + .09);
  lightColor = tint.rgb * light * sun * sky + shade;
  surface = vec2(above * .75 + .38 * reach + .34 * tint.w, sun * sky);
  texcoord = uv;
  gl_Position = projectionMatrix * modelViewMatrix * p;
}`

export const fragmentShader = `
uniform sampler2D pineMap;
uniform vec3 snow;
uniform float accumulation;
varying vec3 lightColor;
varying vec2 surface;
varying vec2 texcoord;
void main() {
  vec4 needle = texture2D(pineMap, texcoord);
  if (needle.a < .26) discard;
  float detail = clamp(.54 + 2.45 * needle.g,.54,1.56);
  float level = surface.x + .72 * accumulation;
  float cap = smoothstep(1.14,1.46,level) * min(1., accumulation * 4.);
  vec3 ice = snow * (.11 + .33 * surface.y + .23 * detail + .18 * cap);
  gl_FragColor = vec4(mix(lightColor * detail, ice, cap),1.);
  #include <colorspace_fragment>
}`
