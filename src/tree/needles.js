import { seatY } from './mounts.js'
import { lampTints } from './reflectedBulbs.js'
import { snowTiers, snowCells } from '../valley/snowPack.js'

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
    const radius2 = (x * x + z * z) * (1 - 1e-14)
    let cover = 0
    for (const { start, end, radius, top } of groups) {
      if (top <= y || Math.abs(tip.span) > radius + 1e-10) continue
      for (let j = start; j < end; j++) {
        const other = tips[j]
        if (other === tip || (other.slope <= 0 && other.height <= y)) continue
        // A ray must point toward the tip and pass within the needle
        // width. The signed square rejects backwards rays too. Allow
        // roundoff above and keep the exact finite segment test below.
        const dot = x * other.x + z * other.z
        if (radius2 > other.width2 && dot * Math.abs(dot) < radius2 - other.width2) continue
        const along = Math.max(0, Math.min(other.span, dot))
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

// The slider sets the packed base. Keep some headroom on a fully white
// tree so a blizzard still leaves a loose, removable layer on its tips.
export function powderDepth(base, level) {
  return level * (1.08 - 0.6 * base)
}

// CSS fallback for the same top-down, softly blended layers as poseShoot.
export function branchSnow(levels, y, x = 0) {
  const band = Math.max(0, Math.min(snowTiers - 1, snowTiers * y - 0.5))
  const i = Math.min(snowTiers - 2, Math.floor(band))
  const t = band - i
  const blend = t * t * (3 - 2 * t)
  const middle = levels[i] + (levels[i + 1] - levels[i]) * blend
  if (Math.abs(x) <= 3.2) return middle
  const side = i + (x < 0 ? snowTiers : 2 * snowTiers)
  const outside = levels[side] + (levels[side + 1] - levels[side]) * blend
  const reach = Math.min(1, (Math.abs(x) - 3.2) / 17.6)
  return middle + (outside - middle) * reach * reach * (3 - 2 * reach)
}

// lightWhorl picks at most one lamp per branch. Store its linear radiance
// and distance along the snow-covered bough once, without a uniform loop,
// a point light per bulb or an extra draw when the player swaps garlands.
export function lampSpill(target, { branches, bulbs = [] }, palette) {
  target.fill(0, 0, branches.length * 4)
  const strand = lampTints(palette)
  for (let i = 0; i < bulbs.length; ++i) {
    const { branch, fraction, size } = bulbs[i]
    const b = branches[branch]
    const color = strand[i % 3]
    const base = branch * 4
    const strength = size * (0.25 + 0.15 * Math.cos(b.yaw))
    target[base] = color[0] * strength
    target[base + 1] = color[1] * strength
    target[base + 2] = color[2] * strength
    target[base + 3] = fraction * b.length * Math.sin(b.pitch)
  }
}

// Interpolate the distance above the bough, then resolve the snow line per
// fragment. Mixing the snow at the corners washes out the whole needle card.
export const vertexShader = `
attribute mat4 shoot;
attribute vec4 bough;
attribute vec4 tint;
attribute vec4 bulbLight;
uniform float daylight;
uniform float powder[${snowCells}];
uniform vec3 shade;
uniform vec3 snow;
uniform vec3 backLight;
uniform vec3 skyLight;
uniform vec3 keyDirection;
uniform vec3 fillDirection;
uniform vec3 crownLight;
uniform vec4 tipColor;
// Front position, light strength, flex angle and radius mode. All work
// happens per vertex, before the overlapping transparent needle fragments.
uniform vec4 wave;
uniform vec3 glint;
uniform vec2 touchPoint;
uniform bool depthSample;
uniform vec4 socket;
uniform vec4 parcels[5];
uniform vec3 parcelRoll;
uniform vec2 parcelSides;
uniform mat4 contactProjection;
uniform float contactRange;
varying vec3 contactPoint;
varying vec3 lightColor;
varying vec3 snowLight;
varying vec3 surface;
varying vec2 texcoord;

void lightShoot(vec3 p, vec3 axis, float reach, float above, float shadeUnder, float shine) {
  // Both cards describe one round shoot. Lighting the flat cards by their
  // own normals makes a cross seam. Use the bough's outward slope, height
  // above its spine and actual local shoot axis instead.
  vec2 outward = p.xz / (length(p.xz) + 1.);
  float upper = smoothstep(-.46, .62, above);
  vec3 n = vec3(outward.x, 1.15 * upper - .49 - .74 * bough.y, outward.y) + .32 * axis;
  // fitCanopy may squeeze the horizontal radius. Transform the normal
  // by the inverse scale, up to a common factor.
  n *= vec3(modelMatrix[1].y, modelMatrix[0].x, modelMatrix[1].y);
  n *= inversesqrt(max(.001, dot(n,n)));
  // tint.w is the amount of sky visible beyond the upper whorls. Keep the
  // occlusion of a sheltered lower bough independent of the snow slider.
  float opening = smoothstep(.2, .98, reach + .29 * above);
  float exposure = (.5 + .5 * opening) * (.53 + .47 * tint.w);
  float key = smoothstep(-.1, .84, dot(n, keyDirection)) * exposure;
  float fill = smoothstep(-.36, .98, dot(n, fillDirection));
  float rim = smoothstep(-.055, .5, dot(outward,keyDirection.xz))
            * opening * (.05 + .95 * upper) * (.29 + .71 * tint.w);
  float low = 1. - smoothstep(8., 50., p.y);
  vec3 lit = skyLight * exposure + backLight * (key + .36 * rim)
           + vec3(.56,.42,.29) * fill * (.39 + .61 * opening) * (.82 + .18 * daylight)
           + vec3(.04,.08,.23) * low * (1. - upper);
  float light = max(.045, reach * reach * .83 + above * .76 + .11);
  lightColor = tint.rgb * light * lit + shade;
  // A graft catches the ends of the sprays. Leave the underside, trunk,
  // glass contact and the snow layer intact.
  if (tipColor.w > 0.) {
    float tuft = smoothstep(.73,1.,reach) * smoothstep(-.26,.34,above+.06);
    lightColor = mix(lightColor,tipColor.rgb * (.38 + .62 * lit),tipColor.w * tuft);
  }
  // Translucent tips catch the sun/moon from behind. The opposite lower
  // edge takes a softer, warm reflection from the lamps in the clearing.
  vec3 lamps = vec3(.085,.032,.002) * fill * opening * low
             * (1. - .6 * daylight) * (.18 + .82 * upper);
  lightColor += backLight * (.42 * rim) + lamps;
  // Snow sees the sky on the far side of the crown as well. Split the
  // icy bounce in the creases from the warmer light on the upper edge.
  snowLight = snow * (.17 + .24 * exposure + .09 * fill + .27 * upper)
            + backLight * (.29 * key + .25 * rim) + lamps
            + vec3(.009,.051,.157) * (1. - exposure);
  lightColor *= 1. - .32 * shadeUnder;
  snowLight *= 1. - .16 * shadeUnder;
  lightColor += shine * (glint + .45 * tint.rgb);
  snowLight += snow * (.63 * shine);
  surface.xy = vec2(above * .75 + .38 * reach + .34 * tint.w, 0.);
  // Use the rest pose and the same sky visibility as the permanent snow.
  // Tips facing the crosswind catch powder first, sheltered twigs last.
  // This changes colour only, never the hook depth or shadow silhouette.
  float drift = surface.z * (.32 + .68 * upper) * exposure * (.96 - .12 * shoot[3].x * bough.w);
  surface.x += .79 * drift;
  snowLight *= 1. + .11 * drift;
}

void poseShoot(inout vec4 p) {
  // Keep the snow line fixed on the moving needles while the light tracks
  // the actual movement of the shoot in a gust or on contact with a toy.
  float r = length(p.xz);
  float reach = clamp(r * bough.w, 0., 1.);
  float above = (p.y - bough.x - bough.y * r) * bough.z;
  // Sample the rest height in the same 0..100 projection used by tapBough.
  float h = modelMatrix[1].y * p.y + modelMatrix[3].y;
  float band = clamp((1. - h * .01) * ${snowTiers}. - .5, 0., ${snowTiers - 1}.);
  int i = min(int(band), ${snowTiers - 2});
  float colX = modelMatrix[0].x * p.x + modelMatrix[3].x;
  int outer = i + (colX < 0. ? ${snowTiers} : ${2 * snowTiers});
  float blend = smoothstep(0.,1.,band - float(i));
  float midCoat = mix(powder[i],powder[i+1],blend);
  float sideCoat = mix(powder[outer],powder[outer+1],blend);
  surface.z = mix(midCoat, sideCoat, smoothstep(3.2,20.8,abs(colX)));
  vec3 axis = shoot[1].xyz * bough.z;
  float shadeUnder = 0., shine = 0.;
  // Parcel lids support the tips just above their footprints. Let the
  // outer sprays droop in front of the bows instead of cutting a flat hem.
  if (parcels[0].w > 0. && p.y < 24.) {
    vec3 world = (modelMatrix * p).xyz;
    float lift = 0., drape = 0.;
    for (int i = 0; i < 5; i++) {
      vec4 box = parcels[i];
      if (box.w <= 0.) break;
      vec2 q = (world.xz - box.xz) / box.w;
      float across = 1. - smoothstep(.34, .82, abs(q.x));
      float contact = across * (1. - smoothstep(.42, .84, abs(q.y)));
      float roll = i < 3 ? parcelRoll[i] : parcelSides[i - 3];
      float lid = box.y + roll * q.x * box.w;
      float lip = lid + .6 - .24 * (world.z - box.z);
      float press = max(0., lip - world.y);
      lift = max(lift, press * contact);
      shadeUnder = max(shadeUnder, contact * (1. - smoothstep(.2, 4., world.y - lip)));
      float curtain = across * smoothstep(.28, .84, q.y) * (1. - smoothstep(2.1, 3.65, q.y));
      float tuck = clamp((world.y - lid - 1.2) * .69, -8., 2.2);
      drape += curtain * tuck * (1. - smoothstep(14., 23., world.y));
    }
    p.y += (lift - drape) / modelMatrix[1].y;
  }
  if (wave.y > 0. || (wave.w >= 2. && wave.z != 0.)) {
    vec3 root = shoot[3].xyz;
    vec2 offset = (modelMatrix * vec4(root,1.)).xy - touchPoint;
    // Successive tiers lead the tips, and snow catches the light on the
    // exposed upper faces. A tap instead sends a ripple across nearby shoots.
    float distanceToFront = wave.w > 0.
      ? length(offset)
      : .68 * bough.x + .32 * root.y + .31 * length(root.xz) + .16 * root.x;
    float phase = (distanceToFront - wave.x) / (wave.w > 0. ? 10. : 17.);
    float crest = 1. - smoothstep(.0, 1., abs(phase));
    float echo = 1. - smoothstep(.0, .74, abs(phase + 1.08));
    float sky = .72 + .28 * tint.w;
    shine = wave.y * crest * (.24 + .76 * reach) * sky * (.35 + .65 * uv.y);
    // Rotate each pair rigidly around its attachment, in the vertical
    // plane of its bough. A smaller return stroke lets the tips settle.
    float angle = wave.z * (crest - .36 * echo);
    vec3 d = p.xyz - root;
    if (wave.w >= 2.) {
      // The centre yields into the tree; neighbouring tips fan out from
      // the contact in screen space. Both crossed cards turn as one rigid
      // shoot about their common base (Cayley rotation, half-angle vector).
      // A gust bends the free tips downwind, with a little lift. Keep
      // the attachment end and the branches beneath the tinsel steady.
      bool gust = wave.w == 3.;
      vec3 push = gust ? vec3(-sign(touchPoint.x) * .984, .16, -.08)
                       : normalize(vec3(offset, -3.));
      if (gust) angle *= smoothstep(.34, .94, reach);
      angle *= 1. - smoothstep(5., 35., distanceToFront);
      vec3 turn = .5 * angle * cross(normalize(shoot[1].xyz), push);
      p.xyz += 2. * cross(turn, d + cross(turn,d)) / (1. + dot(turn,turn));
      axis += 2. * cross(turn, axis + cross(turn,axis)) / (1. + dot(turn,turn));
    } else {
      vec2 radial = root.xz / max(.001, length(root.xz));
      float along = dot(d.xz,radial);
      float c = cos(angle), s = sin(angle);
      p.xz += radial * ((c - 1.) * along - s * d.y);
      p.y += s * along + (c - 1.) * d.y;
      along = dot(axis.xz,radial);
      axis.xz += radial * ((c - 1.) * along - s * axis.y);
      axis.y += s * along + (c - 1.) * axis.y;
    }
  }
  lightShoot(p.xyz, axis, reach, above, shadeUnder, shine);
  // Radiance on the upward-facing tips, in the same world units as the
  // socket. As the ferrule descends, its colour reaches the next whorl.
  if (p.y > 62. && daylight < 1. && socket.w > 0.) {
    vec3 v = (modelMatrix * p).xyz - socket.xyz - vec3(0., 1.65 * socket.w, 0.);
    float incidence = .18 + .82 * smoothstep(-.4,.34,above);
    vec3 reflected = crownLight * (smoothstep(62.,82.,p.y) * incidence * (1.-daylight) / (1. + .018 * dot(v,v)));
    lightColor += .55 * reflected;
    snowLight += .86 * reflected;
  }
  if (bulbLight.w > 0.) {
    // Use the rest position so that the light travels with a moving shoot.
    float dr = r - bulbLight.w;
    float dy = above / bough.z;
    vec3 local = bulbLight.rgb * (1. - .76 * daylight) / (1. + .105 * dr * dr + .09 * dy * dy);
    lightColor += local;
    snowLight += local * 1.3;
  }
}

void main() {
  vec4 p = shoot * vec4(position,1.);
  texcoord = uv;
  contactPoint = vec3(0.);
  // The placement pass only needs the rest pose and socket compression.
  if (!depthSample) poseShoot(p);
  // fitCanopy applies axis-aligned scale and lift. Reject lower tiers
  // before the full world transform and all contact calculations.
  if (socket.w > 0. && modelMatrix[1].y * p.y + modelMatrix[3].y > socket.y - 2. * socket.w) {
    vec4 world = modelMatrix * p;
    vec3 q = (world.xyz - socket.xyz) / socket.w;
    float seat = 1. - smoothstep(${seatY}, ${seatY} + 2.3 * socket.w, socket.y);
    float pressure = mix(seat, 1., smoothstep(-.25, .65, q.y));
    if (pressure > 0.) {
      // Fold lateral sprays beneath the lip. The leader enters the
      // tapered bore instead. Start slowing before contact, so even long
      // terminal needles stop inside the ferrule without a hard cut.
      vec3 base = (modelMatrix * shoot[3]).xyz - socket.xyz;
      float fringe = smoothstep(.23, .68, length(base.xz) / socket.w);
      float rise = max(0., q.y + .30);
      float room = mix(1.09, .95, fringe);
      vec3 squeezed = q;
      squeezed.y -= rise * rise / (rise + room);
      float throat = smoothstep(-1.68 + .7 * fringe, .06, squeezed.y);
      float radius = mix(.56, 1.75, fringe) - .32 * max(squeezed.y, 0.);
      float squeeze = radius * inversesqrt(radius * radius + dot(q.xz,q.xz));
      squeezed.xz *= mix(1., squeeze, throat);
      q = mix(q, squeezed, pressure);
      world.xyz = socket.xyz + socket.w * q;
      // Shade the packed centre, with a warm bounce on exposed tips just
      // below the gold lip. Keep the snow line fixed on the moving needles.
      if (!depthSample) {
        float spread = length(q.xz);
        float occlusion = seat * smoothstep(-1.66, -.03, q.y)
                         * (1. - smoothstep(.35, 1.3, spread));
        surface.y = seat * (1. - smoothstep(.0, 1.15, length(vec2(spread - .66, q.y + .18))));
        lightColor *= 1. - .51 * occlusion;
        snowLight *= 1. - .32 * occlusion;
      }
      if (contactRange > 0.) contactPoint = (contactProjection * world).xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
      return;
    }
  }
  if (contactRange > 0.) contactPoint = (contactProjection * (modelMatrix * p)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * p;
}`

export const fragmentShader = `
uniform sampler2D pineMap;
uniform bool depthSample;
uniform float accumulation;
uniform highp sampler2D contactDepth;
uniform float contactRange;
varying vec3 contactPoint;
varying vec3 lightColor;
varying vec3 snowLight;
varying vec3 surface;
varying vec2 texcoord;
float contact(vec2 delta) {
  float caster = textureLod(contactDepth, contactPoint.xy + delta, 0.).r;
  float gap = (contactPoint.z - caster) * contactRange;
  return smoothstep(.08, .68, gap) * (1. - smoothstep(4., 9., gap));
}
void main() {
  vec4 needle = texture2D(pineMap, texcoord);
  #ifdef LINEAR_PINE
    needle.a = needle.r;
  #endif
  // Keep lighting and four depth taps inside the visible path. Discard
  // alone can leave those calculations active on software rasterizers.
  if (needle.a >= .26) {
    // The placement camera reads only the visible surface depth in alpha.
    // Preserve its exact cutoff and skip colour, shadows and conversion.
    if (depthSample) {
      float depth = clamp(0.5 + (119.9 - gl_FragCoord.z * 219.9) / 88., .004, 1.);
      gl_FragColor = vec4(0.,0.,0.,depth);
      return;
    }
    float detail = clamp(.54 + 2.45 * needle.g,.54,1.56);
    float level = surface.x + .72 * accumulation;
    float cap = smoothstep(1.14,1.46,level) * min(1., (accumulation + surface.z) * 4.);
    vec3 ice = snowLight * (.40 + .36 * detail + .25 * cap);
    vec3 bounce = vec3(.135,.082,.01) * surface.y;
    gl_FragColor = vec4(mix(lightColor * detail, ice, cap) + bounce,1.);
    #ifdef ORNAMENT_CONTACT
    if (contactRange > 0.) {
      // Four rotated taps, each with its own depth falloff. Never blur raw
      // depth against empty space or project a solid spot deep into the tree.
      vec2 texel = 1. / vec2(textureSize(contactDepth, 0));
      vec2 a = vec2(1.25, .5) * texel;
      vec2 b = vec2(-.5, 1.25) * texel;
      float shadow = .25 * (contact(a) + contact(-a) + contact(b) + contact(-b));
      gl_FragColor.rgb *= 1. - vec3(.51, .45, .35) * shadow;
    }
    #endif
    #include <colorspace_fragment>
  } else {
    discard;
  }
}`
