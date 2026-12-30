import { Color, DynamicDrawUsage, InstancedBufferAttribute } from 'three'
import { finishColors } from '../../shared/baubles.mjs'

// Keep stable references so a fresh snapshot can reuse unchanged GPU slots.
const finishes = new Map(
  Object.entries(finishColors).map(([name, hex]) => [name, { color: new Color(hex), custom: true }]),
)
const plain = { color: new Color() }
const red = { color: new Color(0xff2354) }
const blue = { color: new Color(0x349dff) }

export function glassTint(shape, key, finish) {
  const tint = finishes.get(finish)
  if (tint) return tint
  if (shape === 'classic') {
    if (key === 'toy1') return red
    if (key === 'toy2') return blue
  }
  return plain
}

// Blender bakes both the hue and the bevel shading into linear vertex colours.
// For a new finish keep the shading relative to the brightest vertex on this
// shell. Equal weights preserve detail on both the red and the blue glass.
function shadeGain(color) {
  let peak = 0
  for (let i = 0; i < color?.count; i++)
    peak = Math.max(peak, color.getX(i) + color.getY(i) + color.getZ(i))
  return peak ? 1 / peak : 0
}

const vertex = `
uniform bool classicGlass;
#ifdef USE_INSTANCING
  attribute float glazeGain;
#else
  uniform float glazeGain;
  uniform vec3 previewTint;
#endif
`
const shade = `
#include <normal_vertex>
#ifdef USE_COLOR
  if (glazeGain > 0.) {
    #ifdef USE_INSTANCING
      vec3 tint = instanceColor.rgb;
    #else
      vec3 tint = previewTint;
    #endif
    vColor.rgb = tint * dot(color.rgb, vec3(glazeGain));
    // Both round shells have the same silhouette. The classic glass has
    // a pearly edge even at the smallest LOD, where there is no metal rim.
    #ifndef FLAT_SHADED
      if (classicGlass) {
        float edge = 1. - smoothstep(.29, .75, abs(vNormal.z));
        vColor.rgb = mix(vColor.rgb, vec3(1., 1.12, 1.18), .82 * edge);
      }
    #endif
  }
#endif
`
// On classic only, the two circular borders sit beyond |Z| = .168,
// while the gold cap and hanging loop stay within |Z| = .113 in all GLBs.
const silver = `
#include <normal_vertex>
#ifdef USE_COLOR
  if (classicGlass && glazeGain > 0. && abs(position.z) > .14) {
    vColor.rgb = vec3(.72, .93, 1.12);
  }
#endif
`

// Zero gain selects the unmodified GLB and the two classic toy tints.
// Both paths keep Three's ordinary lighting, reflections and specular response.
export function prepareGlassFinish(mesh, classic, gains) {
  const { material, geometry } = mesh
  const trim = material.name.startsWith('Gold')
  const gain = trim ? 1 : shadeGain(geometry.attributes.color)
  const uniform = { value: 0 }
  const previewTint = { value: plain.color }
  const compile = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => (trim ? 'trim-' : 'glaze-') + key
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    shader.uniforms.classicGlass = { value: classic }
    if (!gains) {
      shader.uniforms.glazeGain = uniform
      shader.uniforms.previewTint = previewTint
    }
    shader.vertexShader =
      vertex + shader.vertexShader.replace('#include <normal_vertex>', trim ? silver : shade)
  }
  if (!gains)
    return (tint) => {
      previewTint.value = tint.color
      if (!trim) material.color.copy(tint.custom ? plain.color : tint.color)
      uniform.value = tint.custom ? gain : 0
    }

  // The trim reads the same per-instance finish selector as its glass.
  geometry.setAttribute('glazeGain', gains)
  if (trim) return
  mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(gains.count * 3), 3)
  mesh.instanceColor.setUsage(DynamicDrawUsage)
  return (tint, i) => {
    mesh.setColorAt(i, tint.color)
    gains.setX(i, tint.custom ? gain : 0)
  }
}
