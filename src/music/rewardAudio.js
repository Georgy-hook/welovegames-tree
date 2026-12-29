// The arcade, ticket and box use the same Web Audio output. Decode each clip on
// demand, independently of the gramophone and without keeping the device awake.
let context, idle
let users = 0

// The browser can finish a delayed resume (or end a phone interruption)
// long after the last client released its session and the fade timer fired.
function rest() {
  if (!users && !idle && context.state === 'running') context.suspend().catch(() => {})
}

// On a slow connection the first gesture starts the arcade artwork and
// the effect bank together. Time out stalled transfers, not total play time.
// Late clicks still expire independently in the mixer.
export async function soundBytes(path, prefix, signal) {
  signal?.throwIfAborted()
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  let timer = setTimeout(abort, 10000)
  let reader
  try {
    const response = await fetch(path, { signal: controller.signal })
    if (!response.ok) throw new Error('Sound unavailable')
    if (!response.body?.getReader) return await response.arrayBuffer()
    reader = response.body.getReader()
    const started = performance.now()
    const parts = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value.byteLength) continue
      clearTimeout(timer)
      timer = setTimeout(abort, 10000)
      parts.push(value)
      size += value.byteLength
      // The winter bank starts with four tiny input sounds. On slow links
      // decode that prefix from the same HTTP response, at most once.
      if (prefix && size >= 12288 && performance.now() - started > 150) {
        if (size < 131072) {
          const head = new Uint8Array(12288)
          let offset = 0
          for (const part of parts) {
            head.set(part.subarray(0, head.length - offset), offset)
            offset += part.byteLength
            if (offset >= head.length) break
          }
          prefix(head.buffer)
        }
        prefix = null
      }
    }
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const part of parts) {
      bytes.set(part, offset)
      offset += part.byteLength
    }
    return bytes.buffer
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
    reader?.releaseLock()
  }
}

export function soundSprite(source, quickInput = false) {
  let buffer, early
  async function load(signal) {
    // A short procedural one-shot can share the same device, resume and
    // idle suspension as the banks without fetching or decoding a file.
    if (typeof source === 'function') return source(context)
    const prefix = quickInput
      ? (bytes) => {
          // Some engines reject incomplete MP3s. Keep playing the complete
          // file even if the decoder declines the optional input prefix.
          const full = buffer
          early = Promise.resolve()
            .then(() => context.decodeAudioData(bytes))
            .then(
              (sound) => (sound.duration >= 0.75 ? sound : full),
              () => full,
            )
        }
      : null
    try {
      const bytes = await soundBytes(source, prefix, signal)
      signal?.throwIfAborted()
      return await context.decodeAudioData(bytes)
    } finally {
      early = null
    }
  }
  return function open(input = false, signal) {
    const Audio = window.AudioContext || window.webkitAudioContext
    if (!Audio || document.hidden) return
    try {
      if (!context || context.state === 'closed') {
        context = new Audio({ latencyHint: 'interactive' })
        context.addEventListener?.('statechange', rest)
      }
      const wake = context.resume()
      buffer ??= load(signal).catch(() => {
        buffer = null
        return null
      })
      clearTimeout(idle)
      idle = null
      users++
      let closed = false
      return {
        context,
        ready: Promise.all([(input && early) || buffer, wake]).then(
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

// Lottery foil, seals and reveals have their own lazy bank.
export const openChimes = soundSprite('/sounds/lottery.mp3')
