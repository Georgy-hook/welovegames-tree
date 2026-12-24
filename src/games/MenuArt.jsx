import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'

// Some in-app browsers and private sessions do not keep an HTTP image cache.
// Keep the small, fixed set of menu downloads until the dialog closes.
// Each visible image owns its URL, so decoded bitmaps can be freed between views.
const Gallery = createContext(null)

function gallery() {
  const downloads = new Map()
  const pending = new Set()
  let controller
  function interrupt() {
    // When a player taps through the previews, free all six HTTP connections
    // for the selected board. Keep covers that have already finished.
    controller?.abort()
    controller = null
    for (const src of pending) downloads.delete(src)
    pending.clear()
  }
  return {
    interrupt,
    load(src, cachedOnly) {
      if (cachedOnly) return downloads.get(src) ?? Promise.resolve(null)
      controller ??= new AbortController()
      if (!downloads.has(src)) {
        pending.add(src)
        const task = fetch(src, { signal: controller.signal, priority: 'auto' })
          .then((response) => {
            if (!response.ok) throw Error('Cover unavailable')
            return response.blob()
          })
          .catch(() => {
            if (downloads.get(src) === task) downloads.delete(src)
            return null
          })
          .finally(() => {
            if (!downloads.has(src) || downloads.get(src) === task) pending.delete(src)
          })
        downloads.set(src, task)
      }
      return downloads.get(src)
    },
    close() {
      interrupt()
      downloads.clear()
    },
  }
}

function attach(images, src, cachedOnly, display) {
  let disposed = false
  let url
  images.load(src, cachedOnly).then((blob) => {
    if (disposed || !blob) return
    url = URL.createObjectURL(blob)
    display(url)
  })
  return () => {
    disposed = true
    if (url) URL.revokeObjectURL(url)
  }
}

export function MenuGallery({ starting, lobby, panel, children }) {
  const [images] = useState(gallery)
  useLayoutEffect(() => {
    if (starting) images.interrupt()
  }, [images, starting])
  useEffect(() => {
    if (!lobby) return
    const dialog = panel.current.closest('.dialog')
    const detach = attach(images, '/arcade/fair/ribbon.webp', false, (url) => {
      dialog.style.setProperty('--wg-ribbon', 'url("' + url + '")')
    })
    return () => {
      dialog.style.removeProperty('--wg-ribbon')
      detach()
    }
  }, [images, panel, lobby])
  useEffect(() => () => images.close(), [images])
  return <Gallery.Provider value={images}>{children}</Gallery.Provider>
}

export function MenuArt({ src, cachedOnly = false, ...props }) {
  const images = useContext(Gallery)
  const ref = useRef(null)
  useEffect(() => {
    if (src.startsWith('data:')) return
    const node = ref.current
    return attach(images, src, cachedOnly, (url) => {
      node.src = url
    })
  }, [images, src, cachedOnly])
  if (src.startsWith('data:')) return <img src={src} {...props} />
  return <img key={src} data-menu-art={src} ref={ref} {...props} />
}
