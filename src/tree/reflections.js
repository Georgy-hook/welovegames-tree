import { inTreeWorker, treeImage, reflectionOptions } from './treeImages.js'
import { SRGBColorSpace, Texture } from 'three'

// A planar view of the same village already in the CSS backdrop. Keep only a
// small bitmap per WebGL view, never an extra full-sized skybox or a live camera.
export function createReflections(
  schedule,
  portrait = globalThis.matchMedia?.('(max-aspect-ratio: 2/3)'),
  network = globalThis,
) {
  const village = { value: null }
  const amount = { value: 0 }
  let source, active, displayed
  // A static tree can keep its canvas size during rotation. Follow the
  // backdrop's media query even when the LOD and day/night mode stay put.
  function reframe() {
    if (source) schedule()
  }
  portrait?.addEventListener?.('change', reframe)
  // Retry a failed load once on reconnect. Let the next draw choose the
  // current backdrop, or skip the request if there are no ornaments left.
  function reconnect() {
    if (!source || active || village.value) return
    source = undefined
    schedule()
  }
  network.addEventListener?.('online', reconnect)
  function release() {
    displayed = undefined
    amount.value = 0
    village.value?.image.close()
    village.value?.dispose()
    village.value = null
  }
  function select(day) {
    if (!inTreeWorker() && (!globalThis.createImageBitmap || !globalThis.Image)) return
    const narrow = portrait?.matches
    const path = '/hud/' + (day ? 'day' : 'night') + (narrow ? '' : '-wide') + '.webp'
    if (source === path) return
    source = path
    // Keep the windows lit until the new panorama is decoded. A quick
    // night → day → night should leave the original GPU texture untouched.
    active?.cancel?.()
    active = undefined
    if (displayed === path) return
    active = inTreeWorker() ? treeImage('reflection', path) : new Image()
    return load(active, path, day, narrow)
  }
  async function load(photo, path, day, narrow) {
    try {
      let bitmap
      if (inTreeWorker()) bitmap = await photo.promise
      else {
        photo.decoding = 'async'
        photo.src = path
        await photo.decode()
        if (active !== photo) return
        bitmap = await createImageBitmap(photo, reflectionOptions(narrow))
      }
      if (active !== photo) return bitmap.close()
      const map = new Texture(bitmap)
      map.colorSpace = SRGBColorSpace
      map.flipY = false
      map.needsUpdate = true
      release()
      displayed = path
      village.value = map
      amount.value = day ? 0.9 : 1
      schedule()
    } catch {
      // The glass retains its normal lighting if the optional bitmap fails.
      if (active === photo && village.value) {
        release()
        schedule()
      }
    } finally {
      if (active === photo) active = undefined
    }
  }
  return {
    select,
    // Drop Three's per-context texture before the browser restores the GPU.
    // Preserve the decoded bitmap and every material's shared uniform.
    contextLost() {
      if (!village.value) return
      village.value.dispose()
      village.value.needsUpdate = true
    },
    coat(material, strength = 1) {
      material.onBeforeCompile = (shader) => {
        shader.uniforms.village = village
        shader.uniforms.reflectionAmount = amount
        shader.uniforms.reflectionStrength = { value: strength }
        shader.fragmentShader =
          'uniform sampler2D village;\nuniform float reflectionAmount;\nuniform float reflectionStrength;\n' +
          shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            `// Mirror the windows across the actual glass normals. The print
            // remains a separate pass and the metal wire uses its own shader.
            vec3 ray = reflect(-geometryViewDir, normal);
            vec2 uvVillage = 0.5 + vec2(-0.49, 0.47) * ray.xy;
            vec3 windows = texture2D(village, uvVillage, 0.75).rgb;
            float grazing = 1.0 - saturate(dot(normal, geometryViewDir));
            float fresnel = 0.077 + 0.36 * grazing * grazing * grazing;
            // Recover bright lamplight without washing out the enamel in shadow.
            vec3 villageRadiance = windows * (0.58 + 1.85 * windows);
            outgoingLight = mix(outgoingLight, villageRadiance, reflectionAmount * reflectionStrength * fresnel);
            #include <opaque_fragment>`,
          )
      }
      return material
    },
    dispose() {
      portrait?.removeEventListener?.('change', reframe)
      network.removeEventListener?.('online', reconnect)
      active?.cancel?.()
      source = active = undefined
      release()
    },
  }
}
