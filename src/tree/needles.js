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
// Front position, light strength, flex angle and radius mode. All work
// happens per vertex, before the overlapping transparent needle fragments.
uniform vec4 wave;
uniform vec3 glint;
uniform vec2 touchPoint;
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
  if (wave.y > 0.) {
    vec3 root = shoot[3].xyz;
    // Successive tiers lead the tips, and snow catches the light on the
    // exposed upper faces. A tap instead sends a ripple across nearby shoots.
    float distanceToFront = wave.w > 0.
      ? length((modelMatrix * vec4(root,1.)).xy - touchPoint)
      : .68 * bough.x + .32 * root.y + .31 * length(root.xz) + .16 * root.x;
    float phase = (distanceToFront - wave.x) / (wave.w > 0. ? 10. : 17.);
    float crest = 1. - smoothstep(.0, 1., abs(phase));
    float echo = 1. - smoothstep(.0, .74, abs(phase + 1.08));
    float shine = wave.y * crest * (.24 + .76 * reach) * sky * (.35 + .65 * uv.y);
    lightColor += shine * (glint + .45 * tint.rgb);
    surface.y += 1.9 * shine;
    // Rotate each pair rigidly around its attachment, in the vertical
    // plane of its bough. A smaller return stroke lets the tips settle.
    vec2 radial = root.xz / max(.001, length(root.xz));
    float angle = wave.z * (crest - .36 * echo);
    vec3 d = p.xyz - root;
    float along = dot(d.xz,radial);
    float c = cos(angle), s = sin(angle);
    p.xz += radial * ((c - 1.) * along - s * d.y);
    p.y += s * along + (c - 1.) * d.y;
  }
  texcoord = uv;
  gl_Position = projectionMatrix * modelViewMatrix * p;
}`

export const fragmentShader = `
uniform sampler2D pineMap;
uniform bool depthSample;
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
  // Encode the frontmost visible shoot depth only for picking. Alpha zero
  // is reserved for transparent gaps in the actual needle texture.
  if (depthSample) gl_FragColor.a = clamp(0.5 + (119.9 - gl_FragCoord.z * 219.9) / 88., .004, 1.);
}`
