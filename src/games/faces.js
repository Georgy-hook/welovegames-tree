import { readyImage, readyImages } from '../readyImages.js'

export const winter = ['wlgNygift', 'wlgNydeer', 'wlgNyduck', 'wlgNyfire']
const toys = [1, 4, 3, 7]

export function matchFaces(catalog, failed = [], t = (ru) => ru) {
  return winter.map((name, i) => {
    const emote = catalog.find((item) => item.name === name && !item.animated)
    if (emote?.image && !failed.includes(i)) return emote
    return (
      catalog.find((item) => item.key === 'toy' + toys[i]) || {
        key: 'toy' + toys[i],
        name: t('Игрушка ', 'Ornament ') + toys[i],
        image: '/art/toy' + toys[i] + '.webp',
      }
    )
  })
}

// Freeze the faces at round start, so an emote loading late can never change a pair.
export function preload(catalog, { game, signal, emote = readyImage } = {}) {
  const sources = [
    ...new Set(
      catalog
        .filter(
          (item) =>
            item.key.startsWith('twitch_') &&
            !item.animated &&
            item.image &&
            (game !== 'match' || winter.includes(item.name)),
        )
        .map((item) => item.image),
    ),
  ].slice(0, 14)
  const loaded = new Map()
  const entries = new Map(catalog.filter((item) => !item.animated).map((item) => [item.image, item]))
  const pending = new Set(sources)
  const waiting = new Set()
  for (const src of sources) {
    function settle(img) {
      pending.delete(src)
      if (img) loaded.set(src, img)
      for (const check of waiting) check()
    }
    emote(src, signal, 'auto').then(settle, () => settle(null))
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
    const emotes = sources
      .filter((src) => loaded.has(src))
      .map((src) => ({
        ...entries.get(src),
        sprite: loaded.get(src),
      }))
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

const boards = {
  memory: ['card'],
  snake: ['ice', 'snake-head', 'snake-segment', 'snake-tail', 'shield', 'snow', 'leaf'],
  snow: ['ice', 'target', 'snowball'],
  match: [],
  lights: ['arc-lamp'],
  catch: ['arc-valley', 'arc-sled', 'gift', 'shield', 'snowball', 'coin'],
}

async function loadFaces(kind, catalog, signal, ready, emote) {
  if (kind === 'snow' || kind === 'lights' || kind === 'catch') return { faces: [], art: [] }
  // Late emotes can no longer join this round. Release their bandwidth for
  // missing local faces, especially on a connection with a slow Twitch CDN.
  const emotes = new AbortController()
  const stop = () => emotes.abort()
  signal.addEventListener('abort', stop, { once: true })
  let faces
  try {
    faces = await preload(catalog, { game: kind, signal: emotes.signal, emote })(kind)
  } finally {
    signal.removeEventListener('abort', stop)
    stop()
  }
  signal.throwIfAborted()
  const used = kind === 'match' ? matchFaces(faces) : faces.slice(0, kind === 'memory' ? 8 : 10)
  const local = used.filter((item) => !item.sprite).map((item) => item.image)
  return { faces: kind === 'match' ? used : faces, art: await ready(local, signal) }
}

// Only start the timed round once all of its actual, frozen faces can be painted.
export async function prepareRound(kind, catalog, signal, images) {
  signal.throwIfAborted()
  const ready = images?.ready ?? readyImages
  const files = boards[kind].map((name) => (name === 'coin' ? '/hud/' : '/art/') + name + '.webp')
  const [board, { faces, art }] = await Promise.all([
    ready(files, signal),
    loadFaces(kind, catalog, signal, ready, images?.emote),
  ])
  const url = images?.url ?? ((src) => src)
  const pictures = Object.fromEntries(boards[kind].map((name, i) => [name, url(files[i])]))
  return {
    pictures,
    faces: faces.map((face) => ({ ...face, image: url(face.image) })),
    art: [...board, ...art],
  }
}
