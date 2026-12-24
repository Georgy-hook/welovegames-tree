import { readyImage } from '../readyImages.js'
import { displaySource } from './spriteSizes.js'

// With the HTTP cache disabled, attaching a second <img> can refetch even a
// fully decoded URL. Hold one local blob per unique picture for this round.
// Revoke on every exit path. HTTP caching still works across rounds.
export function roundImages(kind, pixels, localBlobs) {
  const sources = new Map()
  const pending = new Map()
  let disposed = false

  async function load(src, signal, priority = 'high', asset = src) {
    signal.throwIfAborted()
    // Keep only successfully decoded, bundled images while the arcade is open.
    // External emotes are always selected afresh. Object URLs are round-local.
    const cache = /^\/(?:art|arcade|hud)\/[a-z0-9-]+\.webp$/.test(asset) ? localBlobs : null
    let data = cache?.get(asset)
    if (!data) {
      const res = await fetch(asset, {
        signal,
        priority,
        credentials: 'same-origin',
        referrerPolicy: 'no-referrer',
      })
      if (!res.ok) throw Error('Missing game image')
      data = await res.blob()
    }
    signal.throwIfAborted()
    if (disposed) throw new DOMException('Round ended', 'AbortError')
    const url = URL.createObjectURL(data)
    sources.set(src, url)
    const image = await readyImage(url, signal)
    if (!disposed && !signal.aborted) cache?.set(asset, data)
    return image
  }

  async function local(src, signal) {
    const small = displaySource(src, kind, pixels)
    if (small === src) return load(src, signal)
    try {
      return await load(src, signal, 'high', small)
    } catch (error) {
      if (disposed || signal.aborted) throw error
      // An older asset cache or a failed small decode may still have the original.
      const bad = sources.get(src)
      if (bad) {
        sources.delete(src)
        URL.revokeObjectURL(bad)
      }
      return load(src, signal)
    }
  }

  return {
    url: (src) => sources.get(src) ?? src,
    async emote(src, signal) {
      // Some image hosts allow <img> but not CORS. Keep their established
      // fallback, with the same overall timeout as the other emotes.
      try {
        return await load(src, signal, 'auto')
      } catch (error) {
        if (error instanceof TypeError && !disposed && !signal.aborted && !sources.has(src))
          return readyImage(src, signal, 'auto')
        throw error
      }
    },
    ready(list, signal) {
      return Promise.all(
        [...new Set(list)].map((src) => {
          if (!pending.has(src)) pending.set(src, local(src, signal))
          return pending.get(src)
        }),
      )
    },
    release() {
      disposed = true
      for (const url of sources.values()) URL.revokeObjectURL(url)
      sources.clear()
      pending.clear()
    },
  }
}
