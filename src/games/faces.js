export const winter = ['wlgNygift', 'wlgNydeer', 'wlgNyduck', 'wlgNyfire']

// Freeze the faces at round start, so an emote loading late can never change a pair.
export function preload(catalog) {
  const sources = [
    ...new Set(
      catalog
        .filter((item) => item.key.startsWith('twitch_') && !item.animated && item.image)
        .map((item) => item.image),
    ),
  ].slice(0, 14)
  const loaded = new Set()
  const entries = new Map(catalog.filter((item) => !item.animated).map((item) => [item.image, item]))
  const pending = new Set(sources)
  const waiting = new Set()
  for (const src of sources) {
    const img = new Image()
    img.onload = img.onerror = (event) => {
      pending.delete(src)
      if (event.type === 'load') loaded.add(src)
      for (const check of waiting) check()
    }
    img.src = src
  }

  // Match uses only the four winter faces in the first ten slots.
  function ready(kind) {
    if (!pending.size || loaded.size >= 10) return true
    if (kind !== 'match') return kind === 'memory' && loaded.size >= 8
    return winter.every((name) =>
      sources.slice(0, 10).some((src) => loaded.has(src) && entries.get(src).name === name),
    )
  }
  return async (kind) => {
    if (!ready(kind)) {
      await new Promise((resolve) => {
        function finish() {
          waiting.delete(check)
          clearTimeout(timeout)
          resolve()
        }
        const check = () => {
          if (ready(kind)) finish()
        }
        const timeout = setTimeout(finish, 950)
        waiting.add(check)
      })
    }
    const emotes = sources.filter((src) => loaded.has(src)).map((src) => entries.get(src))
    // Keep distinct faces within one turn. Replays get a fresh selection.
    if (kind !== 'match') {
      for (let i = emotes.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        const previous = emotes[i]
        emotes[i] = emotes[j]
        emotes[j] = previous
      }
    }
    const local = Array.from({ length: 10 }, (_, i) => {
      const key = 'toy' + ((i % 8) + 1)
      return catalog.find((item) => item.key === key) || { name: key, image: '/art/' + key + '.webp' }
    })
    // Reserve a different fallback for every card pair, even with partial CDN availability.
    return local.map((item, i) => (emotes[i] ? { ...emotes[i], fallback: item.image } : item))
  }
}
