import { Color } from 'three'

// These materials are shared with the tonearm, crank and rotating wax.
// The brass rim is above the pickup. The only other exposed ledge is
// the wooden cabinet lid, below the record's turntable.
const rim = 'Gilded brass'
const lid = new Set(['Carmine lacquer', 'Red sandalwood'])

export function instrumentSnow(model, up, tint = new Color(0xe1ecfc)) {
  const load = { value: 0 }
  const mouth = model.getObjectByName('HornMouth').position
  const materials = new Set()
  model.traverse(({ material }) => {
    if (!material || materials.has(material)) return
    materials.add(material)
    const name = material.name
    const bank = name === 'Fresh snowfall'
    if (!bank && name !== rim && !lid.has(name)) return
    const previous = material.onBeforeCompile
    const key = material.customProgramCacheKey()
    const part = bank ? 'bank' : name === rim ? 'rim' : 'lid'
    material.customProgramCacheKey = () => 'frost-' + part + '-' + key
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer)
      shader.uniforms.snowLoad = load
      // The GLB already carries sculpted, uneven drifts at the lid's
      // corners. Let these grow from the same footprint and leave the
      // lower, clipped piles below the ground plane.
      if (bank) {
        shader.vertexShader =
          'uniform float snowLoad;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            transformed.y += snowLoad * max(0., position.y - 1.06) * 1.12;`,
          )
        return
      }
      shader.uniforms.snowUp = { value: up }
      shader.uniforms.snowTint = { value: tint }
      // The camera is orthographic and straight. Convert the stage tilt
      // back to a slope relative to gravity. The inner bell stays clear.
      if (part === 'rim') shader.uniforms.mouth = { value: mouth }
      // The channeled lip of the bell is so narrow it can project to
      // less than one pixel. Lift its upper arc, keeping the inside
      // untouched and the snow within the existing camera framing.
      const ledge =
        part === 'rim'
          ? `exposure = smoothstep(2.62, 3.19, position.y) *
                       smoothstep(1.015, 1.102, distance(position, mouth));
          float cap = snowLoad * exposure * smoothstep(-.05, .72, objectNormal.y);
          transformed.y += .108 * cap;
          transformed.xz += .032 * cap * objectNormal.xz;`
          : 'exposure = smoothstep(.97, 1.055, position.y);'
      shader.vertexShader =
        'varying float exposure;\nuniform float snowLoad;\n' +
        (part === 'rim' ? 'uniform vec3 mouth;\n' : '') +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + ledge)
      shader.fragmentShader =
        `varying float exposure;
         uniform float snowLoad;
         uniform vec3 snowUp, snowTint;\n` +
        shader.fragmentShader.replace(
          '#include <lights_physical_fragment>',
          `float slope = dot(normal, snowUp);
          float drift = snowLoad * exposure;
          float powder = smoothstep(.96 - .95 * drift, 1.17 - .92 * drift, slope)
                       * smoothstep(0., .45, drift);
          diffuseColor.rgb = mix(diffuseColor.rgb, snowTint, powder);
          metalnessFactor *= 1. - powder;
          roughnessFactor = mix(roughnessFactor, .91, powder);
          #include <lights_physical_fragment>`,
        )
    }
  })
  return (amount) => {
    load.value = amount
  }
}
