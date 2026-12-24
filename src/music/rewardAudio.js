// The arcade, ticket and box use the same Web Audio output. Decode each clip on
// demand, independently of the gramophone and without keeping the device awake.
let context, idle
let users = 0

// The browser can finish a delayed resume (or end a phone interruption)
// long after the last client released its session and the fade timer fired.
function rest() {
  if (!users && !idle && context.state === 'running') context.suspend().catch(() => {})
}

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
      if (!context || context.state === 'closed') {
        context = new Audio({ latencyHint: 'interactive' })
        context.addEventListener?.('statechange', rest)
      }
      const wake = context.resume()
      buffer ??= load(path).catch(() => {
        buffer = null
        return null
      })
      clearTimeout(idle)
      idle = null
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
            idle = null
            rest()
          }, 60)
        },
      }
    } catch {
      // The game remains playable when the browser blocks audio.
    }
  }
}

// One in-flight download and decoded buffer for both the arcade and the ticket.
export const openChimes = soundSprite('/sounds/lottery.mp3')
