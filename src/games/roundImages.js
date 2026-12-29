import { readyImage } from '../readyImages.js'
import { displaySource } from './spriteSizes.js'

// Keep compressed bytes, never object URLs or decoded bitmaps, between views.
// Only images confirmed by a real <img> load may feed the timed board.
export function menuGallery() {
  const localBlobs = new Map()
  const downloads = new Map()
  function interrupt(keep) {
    for (const [src, entry] of downloads) {
      if (entry.blob || src === keep) continue
      downloads.delete(src)
      entry.controller.abort()
    }
  }
  return {
    localBlobs,
    interrupt,
    load(src, cachedOnly) {
      if (localBlobs.has(src)) return Promise.resolve(localBlobs.get(src))
      if (downloads.has(src)) return downloads.get(src).task
      if (cachedOnly) return Promise.resolve(null)
      const controller = new AbortController()
      const entry = { controller }
      downloads.set(src, entry)
      entry.task = fetch(src, { signal: controller.signal, priority: 'auto' })
        .then((response) => {
          if (!response.ok) throw Error('Cover unavailable')
          return response.blob()
        })
        .then((blob) => {
          if (controller.signal.aborted) return null
          entry.blob = blob
          return blob
        })
        .catch(() => {
          if (downloads.get(src) === entry) downloads.delete(src)
          return null
        })
      return entry.task
    },
    displayed(src, blob, ok) {
      if (downloads.get(src)?.blob === blob) {
        downloads.delete(src)
        if (ok) localBlobs.set(src, blob)
      }
      if (!ok && localBlobs.get(src) === blob) localBlobs.delete(src)
    },
    close() {
      interrupt()
      downloads.clear()
      localBlobs.clear()
    },
  }
}

// With the HTTP cache disabled, attaching a second <img> can refetch even a
// fully decoded URL. Hold one local blob per unique picture for this round.
// Revoke on every exit path. HTTP caching still works across rounds.
export function roundImages(kind, pixels, localBlobs) {
  const lifetime = new AbortController()
  const sources = new Map()
  const pending = new Map()
  let disposed = false

  async function load(src, signal, priority = 'high', asset = src) {
    signal.throwIfAborted()
    // Keep only successfully decoded, bundled images while the arcade is open.
    // External emotes are always selected afresh. Object URLs are round-local.
    const cache = /^\/(?:art|arcade(?:\/party)?|hud)\/[a-z0-9-]+\.webp$/.test(asset) ? localBlobs : null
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
    try {
      const image = await readyImage(url, signal)
      if (!disposed && !signal.aborted) cache?.set(asset, data)
      return image
    } catch (error) {
      if (!disposed && !signal.aborted && cache?.get(asset) === data) cache.delete(asset)
      throw error
    }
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
    signal: lifetime.signal,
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
      lifetime.abort()
      for (const url of sources.values()) URL.revokeObjectURL(url)
      sources.clear()
      pending.clear()
    },
  }
}
