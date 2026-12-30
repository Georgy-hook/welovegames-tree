import { Color, ShaderMaterial, WebGLRenderTarget } from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { fieldLight } from '../fieldLight.js'
import { footprint } from './shadeField.js'
import { pitch, snowLine } from './presentLayout.js'

// Resolve illumination on the same tilted plane as seatTrunk and the gifts.
// The texture is a hardware-comparison depth map, already rendered by Three
// for the parcel receivers. No second tree, second context or CPU rasterizer.
function receiver(light) {
  const { left, top, span, depth } = footprint
  const material = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      depthMap: { value: null },
      lightSpace: { value: light.shadow.matrix },
      softness: { value: 1 },
      ink: { value: new Color() },
    },
    vertexShader: `
      uniform mat4 lightSpace;
      varying vec3 projected;
      void main() {
        // The GL readback goes to ImageData, so the first row is the BACK bank.
        vec2 snow = vec2(${left}., ${top}.) + uv * vec2(${span}., ${depth}.);
        vec3 p = vec3(snow.x, ${snowLine} - snow.y, snow.y / ${Math.tan(pitch)});
        projected = (lightSpace * vec4(p, 1.)).xyz;
        gl_Position = vec4(position.xy, 0., 1.);
      }`,
    fragmentShader: `
      uniform highp sampler2DShadow depthMap;
      uniform vec3 ink;
      uniform float softness;
      varying vec3 projected;
      float blocked(vec3 sampleAt) {
        return 1. - texture(depthMap, sampleAt);
      }
      void main() {
        vec3 p = projected;
        if (min(p.x,p.y) < .003 || max(p.x,p.y) > .997 || p.z >= 1.) {
          gl_FragColor = vec4(0.);
          return;
        }
        // Two additional depth comparisons separate nearby bows and
        // branches from the more diffuse shadow of the upper whorls.
        float mid = blocked(vec3(p.xy, p.z - .094));
        float high = blocked(vec3(p.xy, p.z - .26));
        float spread = softness * (.0037 + .0055 * mid + .0045 * high);
        vec3 dx = vec3(spread,0.,0.);
        vec3 dy = vec3(0.,spread,0.);
        p.z -= .0002;
        float cover = blocked(p) * 4.;
        cover += 2. * (blocked(p + dx) + blocked(p - dx) + blocked(p + dy) + blocked(p - dy));
        cover += blocked(p + dx + dy) + blocked(p + dx - dy)
               + blocked(p - dx + dy) + blocked(p - dx - dy);
        float lightLoss = (cover / 16.) * (1. - .10 * mid - .17 * high);
        gl_FragColor = vec4(ink, lightLoss);
      }`,
  })
  return new FullScreenQuad(material)
}

export function shadePass(renderer, light, send) {
  let quad,
    target,
    pending,
    reading = false,
    disposed = false
  function dispose() {
    disposed = true
    pending = null
    quad?.material.dispose()
    quad?.dispose()
    target?.dispose()
  }
  // Keep at most one async transfer outstanding. New requests replace a
  // queued one during a burst of feeds or when switching between owners.
  async function resolve() {
    if (disposed || reading || !pending || !light.shadow.map) return
    reading = true
    const request = pending
    pending = null
    const { width, height } = footprint
    const previous = renderer.getRenderTarget()
    try {
      const pixels = new Uint8Array(4 * width * height)
      let transfer
      try {
        target ??= new WebGLRenderTarget(width, height, { depthBuffer: false })
        quad ??= receiver(light)
        const { day } = request
        const { daylight = day ? 1 : 0, shade, keyScale = 1 } = fieldLight(day)
        const uniforms = quad.material.uniforms
        uniforms.depthMap.value = light.shadow.map.depthTexture
        uniforms.ink.value.set(shade).convertLinearToSRGB()
        uniforms.softness.value = 1.26 - 0.26 * daylight + 0.75 * (1 - keyScale)
        renderer.setRenderTarget(target)
        quad.render(renderer)
        transfer = renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height, pixels)
      } finally {
        renderer.setRenderTarget(previous)
      }
      await transfer
      if (!disposed && !pending) send({ ...request, pixels })
    } catch (error) {
      if (!disposed) {
        console.warn('Snow lighting unavailable', error)
        dispose()
      }
    } finally {
      reading = false
      if (pending) resolve()
    }
  }
  return {
    update(owner, day) {
      if (disposed) return
      pending = { owner, day }
      resolve()
    },
    dispose,
  }
}
