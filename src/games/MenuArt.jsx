import React, { createContext, useContext, useEffect, useRef } from 'react'

// Some in-app browsers and private sessions do not keep an HTTP image cache.
// Keep the small, fixed set of menu downloads until the dialog closes.
// Each visible image owns its URL, so decoded bitmaps can be freed between views.
const Gallery = createContext(null)

function attach(images, src, cachedOnly, display) {
  let disposed = false
  let url
  let detach
  images.load(src, cachedOnly).then((blob) => {
    if (disposed || !blob) return
    url = URL.createObjectURL(blob)
    detach = display(url, blob)
  })
  return () => {
    disposed = true
    detach?.()
    if (url) URL.revokeObjectURL(url)
  }
}

export function MenuGallery({ images, lobby, panel, children }) {
  // The title, rules and losing result use the same ribbon, even with no
  // HTTP cache. Keep one URL through those screens. If Play interrupted its
  // transfer, try again on return without delaying the board.
  const ribbon = useRef(null)
  useEffect(() => {
    if (!lobby || ribbon.current) return
    const modal = panel.current.closest('.modal-games')
    const detach = attach(images, '/arcade/fair/ribbon.webp', false, (url) => {
      ribbon.current = detach
      modal.style.setProperty('--wg-ribbon', 'url("' + url + '")')
      return () => modal.style.removeProperty('--wg-ribbon')
    })
    return () => {
      if (!ribbon.current) detach()
    }
  }, [images, panel, lobby])
  useEffect(
    () => () => {
      ribbon.current?.()
      ribbon.current = null
      images.close()
    },
    [images],
  )
  return <Gallery.Provider value={images}>{children}</Gallery.Provider>
}

export function MenuArt({ src, cachedOnly = false, ...props }) {
  const images = useContext(Gallery)
  const ref = useRef(null)
  useEffect(() => {
    if (src.startsWith('data:')) return
    const node = ref.current
    return attach(images, src, cachedOnly, (url, blob) => {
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
