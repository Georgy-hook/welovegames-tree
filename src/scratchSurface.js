// The server has already picked and credited the prize. The symbols only
// describe that result. A miss shows three different symbols, in any order.
export function ticketSymbols(result, full) {
  if (!result) return []
  if (result.kind === 'miss') {
    const different = ['coin', full ? 'draw/globe' : 'gift', 'draw/pouch']
    const offset = result.at % different.length
    return different.map((_, i) => different[(i + offset) % different.length])
  }
  const symbol = result.item ? 'gift' : result.kind === 'jackpot' ? 'draw/pouch' : 'coin'
  return [symbol, symbol, symbol]
}

// This bitmap is only a disposable alpha layer. The printed ticket and
// the symbols below it are separate images, never drawn into this canvas.
function coverage(ctx) {
  const { width, height } = ctx.canvas
  const pixels = ctx.getImageData(0, 0, width, height).data
  let alpha = 0
  for (let i = 3; i < pixels.length; i += 4) alpha += pixels[i]
  return alpha
}

function coating(canvas, foil) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw Error('Scratch surface unavailable')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.globalCompositeOperation = 'source-over'
  ctx.drawImage(foil, 0, 0, canvas.width, canvas.height)
  const initial = coverage(ctx)
  if (!initial) throw Error('Empty coating')
  ctx.globalCompositeOperation = 'destination-out'
  ctx.lineCap = 'round'
  return { ctx, initial, left: initial, dirty: false, cleared: false }
}

// Scan each touched seal at most once per paint. Measuring actual alpha means
// repeated strokes in the same groove do not advance the other fields.
export function scratchSurface(board, foil, onProgress, onContact, sounds) {
  const cells = Array.from(board.querySelectorAll('canvas'), (node) => coating(node, foil))
  const coin = board.querySelector('[data-scratch-coin]')
  const icon = coin.firstElementChild
  let frame = 0
  let pointer = null
  let count = 0
  let started = false
  function measure() {
    frame = 0
    let removed = 0
    for (const [index, cell] of cells.entries()) {
      if (!cell.dirty || cell.cleared) continue
      cell.dirty = false
      const left = coverage(cell.ctx)
      removed += (cell.left - left) / cell.initial
      cell.left = left
      if (left > cell.initial * 0.46) continue
      cell.cleared = true
      count++
      onProgress(index)
    }
    if (pointer && removed > 0) sounds.rub(removed)
  }

  function cursor(event, rect) {
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    const inside = x >= 0 && x <= rect.width && y >= 0 && y <= rect.height
    const show =
      inside && icon.naturalWidth && count < cells.length && (pointer || event.pointerType !== 'touch')
    board.toggleAttribute('data-pointing', Boolean(show))
    if (show) coin.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'
  }

  function down(event) {
    if (pointer || !event.isPrimary || event.button !== 0 || count === cells.length) return
    board.setPointerCapture(event.pointerId)
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
    sounds.pressCoin()
    onContact(true)
    board.dataset.rubbing = event.pointerType
    cursor(event, board.getBoundingClientRect())
  }

  function move(event, begin) {
    if (!event.isPrimary || (pointer && pointer.id !== event.pointerId)) return
    const rect = board.getBoundingClientRect()
    cursor(event, rect)
    if (!pointer) return
    if (!(event.buttons & 1)) return end(event)
    const touch = event.pointerType === 'touch'
    const x = event.clientX,
      y = event.clientY
    // A hover, tap or tiny tremor must not start the hourly cooldown.
    if (!pointer.moved && Math.hypot(x - pointer.x, y - pointer.y) < (touch ? 9 : 6)) return
    const dx = x - pointer.x,
      dy = y - pointer.y
    const lengthSq = dx * dx + dy * dy
    if (!lengthSq) return
    pointer.moved = true
    for (const cell of cells) {
      if (cell.cleared) continue
      const { ctx } = cell
      const box = ctx.canvas.getBoundingClientRect()
      if (!box.width || !box.height) continue
      // Closest point of the whole stroke, including quick swipes between
      // events. Dragging along the red border alone cannot use a ticket.
      const cx = box.left + box.width / 2 - pointer.x
      const cy = box.top + box.height / 2 - pointer.y
      const t = Math.max(0, Math.min(1, (cx * dx + cy * dy) / lengthSq))
      if (Math.hypot(cx - t * dx, cy - t * dy) > box.width * (started ? 0.61 : 0.5)) continue
      if (!started) {
        if (!begin()) return end(event)
        started = true
      }
      const k = ctx.canvas.width / box.width
      ctx.lineWidth = ctx.canvas.width * (touch ? 0.4 : 0.32)
      ctx.beginPath()
      ctx.moveTo((pointer.x - box.left) * k, (pointer.y - box.top) * k)
      ctx.lineTo((x - box.left) * k, (y - box.top) * k)
      ctx.stroke()
      cell.dirty = true
      if (!frame) frame = requestAnimationFrame(measure)
    }
    pointer.x = x
    pointer.y = y
  }

  function leave() {
    board.removeAttribute('data-pointing')
  }
  function end(event) {
    if (!pointer || (event?.pointerId != null && pointer.id !== event.pointerId)) return
    // A flick can start and end between two paints. Consume its pending
    // measurement once, while the coin is still in contact.
    if (frame && event?.type === 'pointerup') {
      cancelAnimationFrame(frame)
      measure()
    }
    const tap = !started && !pointer.moved
    const { id } = pointer
    pointer = null
    sounds.liftCoin()
    onContact(false)
    if (board.hasPointerCapture(id)) board.releasePointerCapture(id)
    delete board.dataset.rubbing
    if (event?.type !== 'pointerup' || event.pointerType === 'touch') leave()
    return tap
  }
  // Resizing changes the CSS boxes only. Keep the existing alpha buffers
  // but never draw a diagonal across the ticket after a rotation or blur.
  const stop = () => {
    end()
    leave()
  }
  // A fast swipe can start an inertial scroll in Chromium, swallowing the
  // next tap on a shop button. Reserve just the active ticket for rubbing.
  function reserveTouch(event) {
    if (event.cancelable && board.hasAttribute('data-enabled')) event.preventDefault()
  }
  board.addEventListener('touchstart', reserveTouch, { passive: false })
  window.addEventListener('blur', stop)
  window.addEventListener('resize', stop)
  document.addEventListener('visibilitychange', stop)
  return {
    down,
    move,
    leave,
    end,
    dispose() {
      stop()
      board.removeEventListener('touchstart', reserveTouch)
      window.removeEventListener('blur', stop)
      window.removeEventListener('resize', stop)
      document.removeEventListener('visibilitychange', stop)
      cancelAnimationFrame(frame)
    },
  }
}
