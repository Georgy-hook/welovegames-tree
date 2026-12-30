import { Color, OrthographicCamera, ShaderMaterial, Vector3, WebGLRenderTarget } from 'three'
import { lampColor, starColor, strandSources } from '../nightLight.js'
import { pitch, snowLine } from './presentLayout.js'

// Two patches of low branches and the leader. A large emitter delivers a
// wrapped diffuse term and a tighter satin highlight, even across a fold.
const irradiance = `
  uniform vec3 parcelLamps[2];
  float facingLight(vec3 toLamp, vec3 n) {
    vec3 incoming = normalize(toLamp);
    float facing = clamp(.22 + .78 * dot(n, incoming), 0., 1.);
    float shine = max(0., dot(n, normalize(incoming + vec3(0.,0.,1.))));
    return facing * (.72 + .52 * pow(shine, 18.));
  }
  float strand(vec3 d, vec3 n) {
    // The snow just in front of the box bounces the lower strand onto
    // the front folds, including panels facing away from a rear lamp.
    vec3 bounced = normalize(vec3(d.x, -8., 10.));
    float bounce = smoothstep(-.28, .92, dot(n,bounced));
    return (facingLight(d,n) + .36 * bounce) / (1. + .0036 * dot(d,d));
  }
  vec3 illumination(vec3 p, vec3 n) {
    return vec3(strand(parcelLamps[0]-p,n), strand(parcelLamps[1]-p,n),
                .62 * facingLight(vec3(0.,92.,0.)-p,n) + .22 * max(0.,n.z));
  }`

export function wrappingLight() {
  const lamps = [new Vector3(), new Vector3()]
  const tint = [new Color(), new Color(), new Color()]
  return {
    uniforms: { parcelLamps: { value: lamps }, parcelTint: { value: tint } },
    set(model, day, palette, topper) {
      if (day) {
        for (const color of tint) color.setScalar(0)
        return
      }
      strandSources(model).forEach(({ x, y, z }, i) => {
        lamps[i].set(x, y, z)
        tint[i].setHex(lampColor(palette, i))
      })
      tint[2].setHex(starColor(topper))
    },
  }
}

export function lightPaper(shader, lighting) {
  Object.assign(shader.uniforms, lighting.uniforms)
  shader.vertexShader =
    irradiance +
    `
    uniform vec3 parcelTint[3];
    varying vec3 parcelLight;
  ` +
    shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
    parcelLight = vec3(0.);
    if (parcelTint[0].r > 0.) {
      vec3 w = illumination((modelMatrix * vec4(transformed, 1.)).xyz,normalize(transformedNormal));
      parcelLight = w.r * parcelTint[0] + w.g * parcelTint[1] + w.b * parcelTint[2];
    }`,
    )
  shader.fragmentShader =
    'varying vec3 parcelLight;\n' +
    shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `outgoingLight += parcelLight * (.44 * diffuseColor.rgb + vec3(.025 + .08 * metalnessFactor));
    #include <opaque_fragment>`,
    )
}

// In the 400 x 500 placement map only the bottom 16 units contain gifts.
// Render *only* the settled parcel meshes into this 240 x 80 light buffer.
// RGB = contribution from each source, alpha = the same depth as the
// existing branch picker. Neither camera zoom nor flicker redraws this.
export const giftLayer = 7
const width = 240,
  height = 80
function weights(uniforms) {
  return new ShaderMaterial({
    uniforms,
    vertexShader:
      irradiance +
      `
      varying vec3 contribution;
      varying float clearance;
      void main() {
        vec3 p = (modelMatrix * vec4(position,1.)).xyz;
        clearance = p.y - ${snowLine} + p.z * ${Math.tan(pitch)};
        contribution = illumination(p, normalize(normalMatrix * normal));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 contribution;
      varying float clearance;
      void main() {
        float depth = clamp(.5 + (119.9 - gl_FragCoord.z * 219.9) / 88., .004, 1.);
        gl_FragColor = vec4(contribution * smoothstep(0., 2.8, clearance), depth);
      }`,
  })
}

export function maskNeedles(pixels, surface) {
  if (surface.width !== 400 || surface.height !== 500) return
  const pine = surface.pixels
  for (let y = 0, i = 3; y < height; y++) {
    let j = ((499 - y) * 400 + 80) * 4 + 3
    for (let x = 0; x < width; ++x, i += 4, j += 4) {
      if (pixels[i] && pine[j] && pine[j] >= pixels[i]) pixels[i] = 0
    }
  }
}

export function giftPass(renderer, scene, lighting, send) {
  let target, shader, camera, sample, pending, reading, cached, disabled
  function dispose() {
    disabled = true
    if (pending) clearTimeout(pending)
    sample = undefined
    target?.dispose()
    shader?.dispose()
  }
  async function capture() {
    pending = null
    if (reading || disabled || !sample || sample.key === cached) return
    const { key, surface } = sample
    reading = true
    try {
      if (!target) {
        target = new WebGLRenderTarget(width, height)
        shader = weights(lighting.uniforms)
        camera = new OrthographicCamera(-24, 24, 16, 0, 0.1, 220)
        camera.position.z = 120
        camera.layers.set(giftLayer)
      }
      const pixels = new Uint8Array(width * height * 4)
      const previous = renderer.getRenderTarget()
      const override = scene.overrideMaterial
      let transfer
      try {
        scene.overrideMaterial = shader
        renderer.setRenderTarget(target)
        renderer.render(scene, camera)
        transfer = renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height, pixels)
      } finally {
        renderer.setRenderTarget(previous)
        scene.overrideMaterial = override
      }
      await transfer
      if (key === sample?.key && !disabled) {
        maskNeedles(pixels, surface)
        cached = key
        send({ key, width, height, pixels })
      }
    } catch (error) {
      if (!disabled) console.warn('Gift reflections unavailable', error)
      dispose()
    } finally {
      reading = false
      if (sample?.key !== key) capture()
    }
  }
  return {
    update(key, surface) {
      if (disabled || (sample?.key === key && sample?.surface === surface)) return
      if (key && key !== cached) cached = undefined
      if (!key || !surface) {
        sample = null
        return
      }
      sample = { key, surface }
      if (key !== cached && !reading && !pending) pending = setTimeout(capture, 120)
    },
    dispose,
  }
}
