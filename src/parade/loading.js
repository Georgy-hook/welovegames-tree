// A slow, live transfer should not consume the time reserved for the act.
// Start the clock only after the stage has every image and shader it needs.
export async function loadAct(signal, prepare, keepAlive, onProgress) {
  signal.throwIfAborted()
  const idle = 15000
  const limit = 90000
  let last = performance.now()
  const deadline = last + limit
  let notified = last
  let timer, cancel
  const stalled = new Promise((_, reject) => {
    cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel, { once: true })
    // Re-check at the old deadline rather than scheduling a timer per chunk.
    function check() {
      const remaining = Math.min(last + idle, deadline) - performance.now()
      if (remaining > 0) timer = setTimeout(check, Math.ceil(remaining))
      else reject(new DOMException('Timed out loading winter scene', 'TimeoutError'))
    }
    timer = setTimeout(check, idle)
  })
  function progress(portion) {
    if (timer == null || signal.aborted) return
    last = performance.now()
    if (Number.isFinite(portion)) onProgress?.(portion)
    if (last - notified >= 1000) {
      notified = last
      keepAlive?.()
    }
  }
  try {
    const result = await Promise.race([prepare(progress), stalled])
    signal.throwIfAborted()
    keepAlive?.()
    return result
  } finally {
    signal.removeEventListener('abort', cancel)
    clearTimeout(timer)
    timer = null
  }
}
