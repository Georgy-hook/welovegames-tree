import React, { createContext, useContext, useEffect, useRef } from 'react'
import { kinds } from '../../shared/arcade.mjs'
import { readyImage } from '../readyImages'

// Some in-app browsers and private sessions do not keep an HTTP image cache.
// Keep the small, fixed set of menu downloads until the dialog closes.
// Each visible image owns its URL, so decoded bitmaps can be freed between views.
const Gallery = createContext(null)

function attach(images, src, { cachedOnly, background }, display) {
  let disposed = false
  let url
  let detach
  images.load(src, cachedOnly).then(async (blob) => {
    if (disposed || !blob) return
    url = URL.createObjectURL(blob)
    // CSS backgrounds have no error event. Keep the inline art in place
    // until the replacement decodes, even after a successful HTTP response.
    if (background) {
      try {
        await readyImage(url, undefined, 'low')
      } catch {
        if (!disposed) {
          images.displayed(src, blob, false)
          URL.revokeObjectURL(url)
          url = undefined
        }
        return
      }
      if (disposed) return
      images.displayed(src, blob, true)
    }
    detach = display(url, blob)
  })
  return () => {
    disposed = true
    detach?.()
    if (url) URL.revokeObjectURL(url)
  }
}

const decoration = ['ribbon', ...kinds.map((kind) => 'ticket-' + kind)]

export function MenuGallery({ images, browsing, panel, children }) {
  // The rules, leaderboards and lobby all use the same illustrations. Keep
  // completed URLs across screens, but let Play cancel pending transfers.
  const artwork = useRef(new Map())
  useEffect(() => {
    if (!browsing) return
    const modal = panel.current.closest('.modal-games')
    const waiting = new Set()
    for (const name of decoration) {
      if (artwork.current.has(name)) continue
      const detach = attach(images, '/arcade/fair/' + name + '.webp', { background: true }, (url) => {
        waiting.delete(detach)
        artwork.current.set(name, detach)
        modal.style.setProperty('--wg-' + name, 'url("' + url + '")')
        return () => modal.style.removeProperty('--wg-' + name)
      })
      waiting.add(detach)
    }
    return () => {
      for (const detach of waiting) detach()
    }
  }, [images, panel, browsing])
  useEffect(() => {
    const active = artwork.current
    return () => {
      for (const detach of active.values()) detach()
      active.clear()
      images.close()
    }
  }, [images])
  return <Gallery.Provider value={images}>{children}</Gallery.Provider>
}

export function MenuArt({ src, cachedOnly = false, ...props }) {
  const images = useContext(Gallery)
  const ref = useRef(null)
  useEffect(() => {
    if (src.startsWith('data:')) return
    const node = ref.current
    return attach(images, src, { cachedOnly }, (url, blob) => {
      const loaded = () => images.displayed(src, blob, true)
      const failed = () => images.displayed(src, blob, false)
      node.addEventListener('load', loaded)
      node.addEventListener('error', failed)
      node.src = url
      return () => {
        node.removeEventListener('load', loaded)
        node.removeEventListener('error', failed)
      }
    })
  }, [images, src, cachedOnly])
  if (src.startsWith('data:')) return <img src={src} {...props} />
  return <img key={src} data-menu-art={src} ref={ref} {...props} />
}
