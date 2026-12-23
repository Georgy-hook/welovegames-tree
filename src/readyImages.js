// Hold on to the decoded images until the board or animation takes over.
// A completed network request alone doesn't mean a sprite is ready to paint.
export function readyImage(src, signal, priority = 'high') {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const image = new Image()
    const done = (error) => {
      image.onload = image.onerror = null
      signal?.removeEventListener('abort', cancel)
      if (error) reject(error)
      else resolve(image)
    }
    const cancel = () => {
      done(signal.reason)
      image.removeAttribute('src')
    }
    signal?.addEventListener('abort', cancel, { once: true })
    image.fetchPriority = priority
    image.decoding = 'async'
    if (!image.decode) {
      image.onload = () => done()
      image.onerror = () => done(new Error('Image unavailable'))
    }
    image.src = src
    if (image.decode) image.decode().then(() => done(), done)
  })
}

export function readyImages(sources, signal) {
  return Promise.all([...new Set(sources)].map((src) => readyImage(src, signal)))
}

// React can switch an unavailable animated Twitch emote to the still and
// finally to a local ornament. Follow that chain on the actual displayed img.
export async function readyDisplayedImage(image, signal) {
  for (;;) {
    signal.throwIfAborted()
    const src = image.src
    try {
      await image.decode()
      return
    } catch (error) {
      await new Promise(requestAnimationFrame)
      if (src === image.src) throw error
    }
  }
}
