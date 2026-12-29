// Keep decoded Image objects across short replays. The browser may discard
// decoded surfaces at any time. Budget by RGBA size, not WebP file size.
export function frameLoader(limit) {
  const recent = new Map()
  let bytes = 0,
    expiry
  function retain(url, image) {
    const size = 4 * image.naturalWidth * image.naturalHeight
    if (!size || size > limit || recent.has(url)) return
    recent.set(url, { image, size })
    bytes += size
    while (bytes > limit) {
      const oldest = recent.keys().next().value
      bytes -= recent.get(oldest).size
      recent.delete(oldest)
    }
  }

  return async function loadFrames(urls, signal, progress, interval, compact) {
    signal.throwIfAborted()
    if (!urls.length) return []
    const pending = new Set()
    function discard() {
      for (const image of pending) image.removeAttribute('src')
      pending.clear()
    }
    let abort
    const cancelled = new Promise((_, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
    })
    async function fetchFrame(url, backup) {
      const cached = recent.get(url)
      if (cached) {
        recent.delete(url)
        recent.set(url, cached)
        return cached.image
      }
      const image = new Image()
      // CSS alpha masks fetch in anonymous CORS mode. Use the same cache
      // key for preload, sprite and light so changing a pose never refetches it.
      image.crossOrigin = 'anonymous'
      pending.add(image)
      image.decoding = 'async'
      if (interval) image.fetchPriority = 'low'
      image.src = url
      if (interval) {
        await interval
        signal.throwIfAborted()
      }
      try {
        await image.decode()
      } catch (error) {
        // Removing src after a different pose failed rejects pending decodes.
        // A discarded act must not start any new full-resolution requests.
        signal.throwIfAborted()
        if (!backup || !pending.delete(image)) throw error
        return fetchFrame(backup)
      }
      if (pending.delete(image)) {
        retain(url, image)
        progress?.()
      }
      return image
    }
    function load(url) {
      // Prefer a full pose already decoded for a recent scene.
      const small = !recent.has(url) && compact?.(url)
      return small ? fetchFrame(small, url) : fetchFrame(url)
    }
    try {
      return await Promise.race([Promise.all(urls.map(load)), cancelled])
    } finally {
      signal.removeEventListener('abort', abort)
      discard()
      clearTimeout(expiry)
      if (recent.size) {
        expiry = setTimeout(() => {
          recent.clear()
          bytes = 0
        }, 60000)
        expiry.unref?.()
      }
    }
  }
}

export const loadFrames = frameLoader((globalThis.navigator?.deviceMemory <= 2 ? 16 : 24) * 1024 ** 2)
