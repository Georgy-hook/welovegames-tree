import { DepthTexture, Matrix4, MeshBasicMaterial, OrthographicCamera, WebGLRenderTarget } from 'three'
import { fieldLight } from '../fieldLight.js'

// Cache the depth of the glass, not a picture of the tree. Moving shoots
// sample it at their current positions, without rerendering the casters.
export function createContact(renderer, scene, fir) {
  const camera = new OrthographicCamera(-50, 50, 62.5, -62.5, 1, 201)
  const projection = new Matrix4()
  const uniforms = {
    contactProjection: { value: projection },
    contactRange: { value: 0 },
    contactDepth: { value: null },
  }
  let target,
    depthOnly,
    disabled = false

  function dispose() {
    disabled = true
    uniforms.contactRange.value = 0
    uniforms.contactDepth.value = null
    target?.dispose()
    depthOnly?.dispose()
  }

  // The unlit contact pass compiles different variants from the main camera.
  // Match its linear target without allocating a full depth map for an empty tree.
  function prepare(casters) {
    if (disabled) return
    const previous = renderer.getRenderTarget()
    const sample = new WebGLRenderTarget(1, 1, { depthBuffer: false })
    try {
      depthOnly ??= new MeshBasicMaterial({ colorWrite: false })
      for (const mesh of casters.children) mesh.material = depthOnly
      renderer.setRenderTarget(sample)
      renderer.compile(casters, camera)
    } finally {
      renderer.setRenderTarget(previous)
      sample.dispose()
    }
  }

  function update(group, day) {
    const material = fir.leavesMesh.material
    if (disabled || !material.uniforms) return
    if (material.uniforms.contactDepth !== uniforms.contactDepth) {
      Object.assign(material.uniforms, uniforms)
      // The tree may already have drawn its first frame before the depth
      // sample arrives. Request a program with the new uniform bindings.
      material.defines.ORNAMENT_CONTACT = 1
      material.needsUpdate = true
    }
    uniforms.contactRange.value = 0
    if (!group?.visible) return
    let casts = false
    group.traverseVisible((mesh) => {
      if (mesh.isInstancedMesh && mesh.count > 0) casts = true
    })
    if (!casts) return

    // The front window light puts short shadows behind the glass on the
    // needles. The sun and moon illuminate it from the opposite side.
    const { fill } = fieldLight(day)
    camera.position.set(44 * fill[0], 50 + 56 * fill[1], 100)
    camera.lookAt(0, 50, 0)
    camera.updateMatrixWorld()
    projection.makeScale(0.5, 0.5, 0.5).setPosition(0.5, 0.5, 0.5)
    projection.multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse)

    const hidden = []
    const previous = renderer.getRenderTarget()
    const override = scene.overrideMaterial
    try {
      // Isolate only this group, including when nested in a decorations
      // group. Preserve hidden decals, pick proxies and other scene state.
      for (let node = group; node !== scene; node = node.parent) {
        if (!node.parent || !node.visible) return
        for (const sibling of node.parent.children) {
          if (sibling === node || !sibling.visible) continue
          sibling.visible = false
          hidden.push(sibling)
        }
      }
      target ??= new WebGLRenderTarget(400, 500, { depthTexture: new DepthTexture(400, 500) })
      depthOnly ??= new MeshBasicMaterial({ colorWrite: false })
      scene.overrideMaterial = depthOnly
      renderer.setRenderTarget(target)
      if (!renderer.autoClear || !renderer.autoClearDepth) renderer.clearDepth()
      renderer.render(scene, camera)
      uniforms.contactDepth.value = target.depthTexture
      uniforms.contactRange.value = camera.far - camera.near
    } catch (error) {
      // Failed optional depth rendering must not take down the tree.
      dispose()
      console.warn('Ornament shadows unavailable', error)
    } finally {
      renderer.setRenderTarget(previous)
      scene.overrideMaterial = override
      for (const node of hidden) node.visible = true
    }
  }
  return { prepare, update, dispose }
}
