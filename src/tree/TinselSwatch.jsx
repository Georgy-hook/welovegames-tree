import { useEffect, useState } from 'react'
import './tinsel-swatch.css'

// Cache only the ten compressed renders. Each mounted card owns its object
// URL so decoded image data can be reclaimed when the collection closes.
const cache = new Map()
const requests = new Map()
let busy = false
let studio
function release() {
  studio?.close()
  studio = null
}

async function develop() {
  if (busy || !window.WebGL2RenderingContext) return
  busy = true
  try {
    const { makeStudio } = await import('./tinselPhoto.js')
    // Each toBlob yields to the browser. Closing the collection removes
    // queued cards before they can request another GLB or start rendering.
    for (const [key, subscribers] of requests) {
      studio ??= makeStudio()
      if (!studio) return
      try {
        const blob = cache.get(key) ?? (await studio.capture(key, subscribers))
        if (!blob) continue
        cache.set(key, blob)
        for (const show of subscribers) show(blob)
      } catch {
        // Leave just this palette in place and retry on the next visit.
      } finally {
        if (requests.get(key) === subscribers) requests.delete(key)
      }
    }
  } catch {
    // The browser may deny WebGL or the optional renderer download.
  } finally {
    requests.clear()
    busy = false
    release()
  }
}

export default function TinselSwatch({ entry }) {
  const { key, colors } = entry
  const [photo, setPhoto] = useState()
  const [ready, setReady] = useState()
  useEffect(() => {
    let url
    function show(blob) {
      url = URL.createObjectURL(blob)
      setPhoto({ key, url })
    }
    const cached = cache.get(key)
    const group = requests.get(key) ?? new Set()
    if (cached) show(cached)
    else {
      requests.set(key, group)
      group.add(show)
      develop()
    }
    return () => {
      if (url) URL.revokeObjectURL(url)
      group.delete(show)
      if (!group.size && requests.get(key) === group) requests.delete(key)
      // Free the temporary renderer even if an asset fetch is still pending.
      if (!requests.size) release()
    }
  }, [key])
  const src = photo?.key === key ? photo.url : null
  return (
    <span
      className="tinsel-swatch"
      aria-hidden="true"
      data-ready={src && ready === src ? '' : undefined}
      style={{ '--trim-a': colors[0], '--trim-b': colors[1] }}
    >
      {src && <img alt="" draggable={false} src={src} onLoad={() => setReady(src)} />}
    </span>
  )
}
