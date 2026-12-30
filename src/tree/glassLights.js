import { DynamicDrawUsage, InstancedInterleavedBuffer, InterleavedBufferAttribute, Vector3 } from 'three'
import { pulseAt } from '../nightLight.js'
import { fieldLight } from '../fieldLight.js'
import { lampTints, reflectedBulbs, writeBulbs } from './reflectedBulbs.js'

// Both GLBs are exported in hook space. The orthographic tree camera faces
// -Z, its basis is identical to the clearing's. Work out the mirror normal
// to the actual light in that frame. Do not rotate the room with the toy.
const vertex = `
attribute vec4 lampA;
attribute vec4 lampB;
uniform vec3 bulbTint[3];
uniform vec3 bulbLevel;
flat out vec3 halfA, halfB, shineA, shineB;
void incidentBulb(vec4 source, vec3 centre, vec3 axis, out vec3 h, out vec3 colour) {
  vec3 d = source.xyz - centre;
  vec3 toLamp = d * inversesqrt(max(.01, dot(d,d)));
  // A small difference in curvature along the local axis of blown glass
  // lets the highlight glide on a round shell without sticking to its ink.
  vec3 mirror = toLamp + vec3(0.,0.,1.001);
  h = normalize(mirror + .095 * dot(mirror, axis) * axis);
  int code = max(0, int(source.w) - 1);
  // A swinging toy can pass directly in front of its source.
  float visible = smoothstep(-.97,-.82,toLamp.z) * smoothstep(0.,.25,dot(d,d));
  colour = bulbTint[code % 3] * (visible * fract(source.w) * bulbLevel[code / 3]);
}`

const pose = `
  // The actual pivot is the wire. This follows the belly through rocking,
  // lift during a drag, spring return and growth, even between snapshots.
  vec3 centre = instanceMatrix[3].xyz - .59 * instanceMatrix[1].xyz;
  vec3 axis = normalize(instanceMatrix[2].xyz);
  incidentBulb(lampA,centre,axis,halfA,shineA);
  incidentBulb(lampB,centre,axis,halfB,shineB);
`

const fragment = `
flat in vec3 halfA, halfB, shineA, shineB;
vec3 glassGlints(vec3 n) {
  // Angular distance in normal space. Broaden the core by the pixel
  // footprint on distant glass. Limit the energy at steep silhouettes.
  vec2 miss = max(vec2(0.), 1. - vec2(dot(n, halfA),dot(n, halfB)));
  vec3 dx = dFdx(n), dy = dFdy(n);
  float variance = min(.016, .043 * (dot(dx,dx) + dot(dy,dy)));
  float width = .0046 + variance;
  vec2 core = width / (width + miss);
  core *= core * (.0046 / width);
  vec2 bloom = .026 / (.026 + miss);
  vec2 lobe = 2.85 * core + .56 * bloom * bloom;
  vec3 radiance = shineA * lobe.x + shineB * (.82 * lobe.y);
  return radiance * smoothstep(.015,.23,n.z);
}`

// Shared by the two glass programs and all shapes in one view. The wire,
// studio and gramophone continue to use their original programs.
export function glassLighting() {
  const noon = new Vector3().setScalar(0.29)
  const bulbTint = { value: [new Vector3(), new Vector3(), new Vector3()] }
  const bulbLevel = { value: new Vector3() }
  let palette
  return {
    frame(key, day, now) {
      const tints = lampTints(key)
      if (palette !== tints) {
        palette = tints
        for (let i = 0; i < 3; i++) bulbTint.value[i].fromArray(tints[i])
      }
      // Only sample during existing tree renders. There is deliberately
      // no animation loop, readback or per-bulb shadow map for glass.
      const { daylight = day ? 1 : 0 } = fieldLight(day)
      if (daylight === 1) bulbLevel.value.copy(noon)
      else {
        if (now == null) bulbLevel.value.set(1, 0.79, 0.79)
        else bulbLevel.value.set(1, 0.58 + 0.42 * pulseAt(0, now), 0.58 + 0.42 * pulseAt(1, now))
        if (daylight > 0) bulbLevel.value.lerp(noon, daylight)
      }
    },
    coat(material) {
      const compile = material.onBeforeCompile
      material.onBeforeCompile = (shader) => {
        compile(shader)
        Object.assign(shader.uniforms, { bulbTint, bulbLevel })
        shader.vertexShader =
          vertex +
          '\n' +
          shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + pose)
        shader.fragmentShader =
          fragment +
          '\n' +
          shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            'outgoingLight += glassGlints(normal);\n#include <opaque_fragment>',
          )
      }
      return material
    },
  }
}

// One tightly packed pair per hook. The reference checks keep changing a
// single toy cheap and keep all 150 bindings untouched through a wind gust.
export function glassSources(capacity) {
  const buffer = new InstancedInterleavedBuffer(new Float32Array(8 * capacity), 8)
  buffer.setUsage(DynamicDrawUsage)
  const mounts = []
  let first = capacity,
    end = 0
  return {
    attach(geometry) {
      geometry.setAttribute('lampA', new InterleavedBufferAttribute(buffer, 4, 0))
      geometry.setAttribute('lampB', new InterleavedBufferAttribute(buffer, 4, 4))
    },
    place({ slot, mount, shape }, lamps, rebuild) {
      if (!rebuild && mounts[slot] === mount) return
      writeBulbs(buffer.array, slot * 8, lamps, mount, shape)
      mounts[slot] = mount
      first = Math.min(first, slot)
      end = Math.max(end, slot + 1)
    },
    flush(count) {
      mounts.length = count
      if (!end) return
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(first * 8, (end - first) * 8)
      buffer.needsUpdate = true
      first = capacity
      end = 0
    },
  }
}

export function assignGlassSources(batches, toys, model, rebuild) {
  const lamps = reflectedBulbs(model)
  for (const toy of toys.values()) batches.get(toy.shape).sources.place(toy, lamps, rebuild)
  for (const batch of batches.values()) batch.sources.flush(batch.count)
}
