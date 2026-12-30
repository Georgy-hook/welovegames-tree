// The field already has an alpha mask for every pose, including the small
// WebP shown before a model is decoded. Reuse it as a vertical occluder.
// The upper lip catches snow while faces, hollow handles and the underside
// of the brim stay in shelter. Neither pixels nor GL buffers are read back.
export function coverPose(mask, canvas) {
  const amount = Number(canvas.dataset.covered)
  if (!amount || !mask.width || !mask.height) return
  const { width, height } = mask
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx || ctx.isContextLost?.()) return
  // The frog's eyes sit at the highest point of its head. Leave the
  // pupils uncovered even at peak snowfall.
  const frog = canvas.parentElement.dataset.figure === 'frog'
  const depth = height * (frog ? 0.038 : 0.077) * amount
  ctx.globalCompositeOperation = 'copy'
  ctx.drawImage(mask, 0, 0)
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = globalThis.valleyLight?.snowSeat ?? '#e8f4ff'
  ctx.fillRect(0, 0, width, height)
  // The sky-facing rim is brighter than the layer pressed against the
  // glaze. Subtract the same silhouette lower down to feather the seam.
  ctx.globalCompositeOperation = 'source-atop'
  ctx.globalAlpha = 0.54
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.globalAlpha = 0.17
  ctx.drawImage(mask, 0, depth * 0.46)
  ctx.globalCompositeOperation = 'destination-out'
  ctx.globalAlpha = 0.28
  ctx.drawImage(mask, 0, depth * 0.7)
  ctx.globalAlpha = 1
  ctx.drawImage(mask, 0, depth)
  // Near-vertical sides (the gnome's tall hat, straight hair, etc.) shed
  // most of their snow. Test each side just above the local surface. The
  // slight difference favours the windward edge in the crosswind.
  ctx.globalAlpha = 0.79
  ctx.drawImage(mask, -depth * 0.61, depth * 1.19)
  ctx.globalAlpha = 0.92
  ctx.drawImage(mask, depth * 0.61, depth * 1.19)
  ctx.globalAlpha = 1
  // A ledge hidden under an overhang should not form a white stripe when
  // the player turns a figurine from the front to a three-quarter view.
  ctx.drawImage(mask, 0, height * 0.105)
  ctx.drawImage(mask, 0, height * 0.2)
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(mask, 0, 0)
}

export function coverCeramic(part, level) {
  const canvas = part.frost
  const amount = Math.round(Math.max(0, Math.min(1, level)) * 40) / 40
  if (!amount) {
    if (canvas.dataset.covered === undefined) return
    delete canvas.dataset.covered
    canvas.width = canvas.height = 0
    canvas.style.removeProperty('--powder')
    return
  }
  if (Number(canvas.dataset.covered) === amount) return
  canvas.dataset.covered = String(amount)
  canvas.style.setProperty('--powder', amount)
  coverPose(part.shadow.firstElementChild, canvas)
}
