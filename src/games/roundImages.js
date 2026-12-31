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
  let probe

  // Twitch can return HTTP 200 and a perfectly decodable PNG of the empty
  // first frame of an animation. Check the static sprite once at tile size,
  // before it counts towards the round's quota. Never read pixels during play.
  function visibleEmote(image) {
    if (!image.ownerDocument) return true
    try {
      if (!probe) {
        const canvas = image.ownerDocument.createElement('canvas')
        canvas.width = canvas.height = 16
        probe = canvas.getContext('2d', { willReadFrequently: true })
      }
      if (!probe) return kind !== 'snake'
      probe.clearRect(0, 0, 16, 16)
      probe.drawImage(image, 0, 0, 16, 16)
      const { data } = probe.getImageData(0, 0, 16, 16)
      let solid = 0
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] >= 96 && ++solid >= 8) return true
      }
      return false
    } catch {
      // Some browsers block canvas readback. Snake needs a guaranteed
      // visible destination, so use the local set if it can't be checked.
      probe = null
      return kind !== 'snake'
    }
  }

  function discard(src) {
    const url = sources.get(src)
    if (!url) return
    sources.delete(src)
    URL.revokeObjectURL(url)
  }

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
      discard(src)
      return load(src, signal)
    }
  }

  return {
    signal: lifetime.signal,
    url: (src) => sources.get(src) ?? src,
    async emote(src, signal) {
      // An <img>-only CDN cannot supply readable pixels. Keep that fallback
      // on boards that have their own visible cards or gift boxes.
      let image
      try {
        image = await load(src, signal, 'auto')
      } catch (error) {
        if (
          kind !== 'snake' &&
          error instanceof TypeError &&
          !disposed &&
          !signal.aborted &&
          !sources.has(src)
        )
          return readyImage(src, signal, 'auto')
        throw error
      }
      if (!visibleEmote(image)) {
        discard(src)
        throw Error('Empty game emote')
      }
      return image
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
      probe = null
      for (const url of sources.values()) URL.revokeObjectURL(url)
      sources.clear()
      pending.clear()
    },
  }
}
