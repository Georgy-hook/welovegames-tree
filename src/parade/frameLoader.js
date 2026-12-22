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

  return async function loadFrames(urls, signal) {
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
    async function load(url) {
      const cached = recent.get(url)
      if (cached) {
        recent.delete(url)
        recent.set(url, cached)
        return cached.image
      }
      const image = new Image()
      pending.add(image)
      image.decoding = 'async'
      image.src = url
      await image.decode()
      if (pending.delete(image)) retain(url, image)
      return image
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
