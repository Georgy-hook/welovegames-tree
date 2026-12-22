// The ticket and box use the same Web Audio output. Decode each clip on
// demand, independently of the gramophone and without keeping the device awake.
let context, idle
let users = 0

async function load(path) {
  const response = await fetch(path, { signal: AbortSignal.timeout?.(10000) })
  if (!response.ok) throw new Error('Sound unavailable')
  return context.decodeAudioData(await response.arrayBuffer())
}

export function soundSprite(path) {
  let buffer
  return function open() {
    const Audio = window.AudioContext || window.webkitAudioContext
    if (!Audio || document.hidden) return
    try {
      if (!context || context.state === 'closed') context = new Audio({ latencyHint: 'interactive' })
      const wake = context.resume()
      buffer ??= load(path).catch(() => {
        buffer = null
        return null
      })
      clearTimeout(idle)
      users++
      let closed = false
      return {
        context,
        ready: Promise.all([buffer, wake]).then(
          ([sound]) => sound,
          () => null,
        ),
        release() {
          if (closed) return
          closed = true
          if (--users) return
          // Allow a short fade before suspending, even on rapid navigation.
          idle = setTimeout(() => {
            if (context.state === 'running') context.suspend().catch(() => {})
          }, 60)
        },
      }
    } catch {
      // The game remains playable when the browser blocks audio.
    }
  }
}
