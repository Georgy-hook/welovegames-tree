import { MeshBasicMaterial, NoBlending } from 'three'

// One visibility pass when the layout changes. Project the actual near
// branches (including leaves and gaps) with the same lens as the main view.
// Both the CSS cutout and the small hit buffer come from this same pass.
export function foreground(game) {
  const silhouette = new MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    blending: NoBlending,
    toneMapped: false,
  })
  let ticket = 0,
    url
  function clear() {
    ++ticket
    game.style.removeProperty('--valley-cutout')
    delete game.valleyVisible
    if (url) URL.revokeObjectURL(url)
    url = undefined
  }
  function project(renderer, scene, camera, canvas) {
    clear()
    const job = ticket
    const scale = Math.min(1, Math.sqrt(1500000 / (canvas.width * canvas.height)))
    const copy = document.createElement('canvas')
    copy.width = Math.round(canvas.width * scale)
    copy.height = Math.round(canvas.height * scale)
    const ctx = copy.getContext('2d')
    if (!ctx) return
    const far = camera.far
    const mask = camera.layers.mask
    const alpha = renderer.getClearAlpha()
    // The front bank ends at 8 m. The next bushes are behind the path.
    camera.far = 10.5
    camera.layers.set(1)
    camera.updateProjectionMatrix()
    renderer.setClearAlpha(1)
    scene.overrideMaterial = silhouette
    try {
      renderer.render(scene, camera)
      ctx.drawImage(canvas, 0, 0, copy.width, copy.height)
    } finally {
      scene.overrideMaterial = null
      renderer.setClearAlpha(alpha)
      camera.layers.mask = mask
      camera.far = far
      camera.updateProjectionMatrix()
    }
    copy.toBlob((blob) => {
      if (!blob || job !== ticket) return
      const w = Math.ceil(copy.width / 3),
        h = Math.ceil(copy.height / 3)
      const sample = document.createElement('canvas')
      sample.width = w
      sample.height = h
      const hits = sample.getContext('2d')
      if (!hits) return
      hits.drawImage(copy, 0, 0, w, h)
      const { data } = hits.getImageData(0, 0, w, h)
      const next = URL.createObjectURL(blob)
      const image = new Image()
      image.src = next
      image.decode().then(
        () => {
          if (job !== ticket) {
            URL.revokeObjectURL(next)
            return
          }
          url = next
          game.style.setProperty('--valley-cutout', 'url("' + url + '")')
          game.valleyVisible = (u, v) => {
            const x = Math.floor(u * w),
              y = Math.floor(v * h)
            return x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] >= 128
          }
        },
        () => URL.revokeObjectURL(next),
      )
    })
  }
  return {
    project,
    clear,
    dispose() {
      clear()
      silhouette.dispose()
    },
  }
}
