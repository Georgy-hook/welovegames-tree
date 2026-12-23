import * as THREE from 'three'

// A locked-down browser can withhold the driver. Share one local check
// between the pine and print paths without retaining the driver name.
export function isSwiftShader(renderer) {
  try {
    const gl = renderer.getContext()
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return !!info && /SwiftShader/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
  } catch {
    return false
  }
}

// SwiftShader performs the sRGB conversion in software for every sample
// of every overlapping shoot. Copy only the two channels the shader uses,
// once, with the exact source mip levels (including premultiplied alpha).
// Native GPUs keep their smaller, hardware-filtered sRGB texture.
export function cachePineChannels(renderer, material, software = isSwiftShader(renderer)) {
  if (!software) return
  const gl = renderer.getContext()
  try {
    if (!gl.getExtension('EXT_color_buffer_float') || !gl.getExtension('OES_texture_float_linear'))
      return
  } catch {
    return
  }
  const pine = material.uniforms.pineMap
  const source = pine.value
  const { width, height } = source.image
  const packed = new THREE.WebGLRenderTarget(width, height, {
    format: THREE.RGFormat,
    type: THREE.FloatType,
    depthBuffer: false,
    minFilter: source.minFilter,
    magFilter: source.magFilter,
    generateMipmaps: true,
  })
  const copy = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { source: { value: source }, level: { value: 0 } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `
      uniform sampler2D source;
      uniform int level;
      void main() {
        gl_FragColor = texelFetch(source, ivec2(gl_FragCoord.xy), level).agag;
      }`,
      depthTest: false,
      depthWrite: false,
    }),
  )
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const previous = renderer.getRenderTarget()
  try {
    // Ask Three to allocate the full mip chain on the first pass only.
    // Copy every lower level explicitly. Regenerating from linear RGB
    // can shift the alpha cutoff and change which branch receives a toy.
    for (let i = 0; i <= Math.log2(Math.max(width, height)); i++) {
      copy.material.uniforms.level.value = i
      renderer.setRenderTarget(packed, 0, i)
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error('Incomplete pine mip')
      renderer.render(copy, camera)
      packed.texture.generateMipmaps = false
    }
    source.dispose()
    pine.value = packed.texture
    material.defines.LINEAR_PINE = 1
    return {
      restore() {
        packed.dispose()
        pine.value = source
        delete material.defines.LINEAR_PINE
        material.needsUpdate = true
      },
      dispose: () => packed.dispose(),
    }
  } catch {
    packed.dispose()
  } finally {
    renderer.setRenderTarget(previous)
    copy.geometry.dispose()
    copy.material.dispose()
  }
}
