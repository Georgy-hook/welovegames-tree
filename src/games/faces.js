import { readyImage, readyImages } from '../readyImages.js'

export const winter = ['wlgNygift', 'wlgNydeer', 'wlgNyduck', 'wlgNyfire']
const toys = [1, 4, 3, 7]

const channel = (item) => item.name.startsWith('wlg')

function staticFaces(catalog) {
  // The store appends new IDs after the saved catalog. A replacement can keep its old name.
  const names = new Map()
  for (const item of catalog) {
    if (item.hidden || item.animated || !item.key?.startsWith('twitch_')) continue
    if (item.name && item.image) names.set(item.name, item)
  }
  const images = new Map()
  for (const item of names.values()) {
    const previous = images.get(item.image)
    if (!previous || channel(item) || !channel(previous)) images.set(item.image, item)
  }
  return [...images.values()]
}

function shuffle(items, random) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const previous = items[i]
    items[i] = items[j]
    items[j] = previous
  }
  return items
}

export function channelFaces(catalog, limit = 14, random = Math.random) {
  const faces = staticFaces(catalog)
  const wlg = shuffle(faces.filter(channel), random)
  const others = shuffle(
    faces.filter((item) => !channel(item)),
    random,
  )
  return wlg.concat(others).slice(0, Math.max(0, limit))
}

function winterFaces(catalog) {
  const faces = staticFaces(catalog.filter((item) => winter.includes(item.name)))
  return winter.map((name) => faces.find((item) => item.name === name))
}

export function matchFaces(catalog, failed = [], t = (ru) => ru) {
  const faces = winterFaces(catalog)
  return faces.map((emote, i) => {
    if (emote && !failed.includes(i)) return emote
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
  // A shared preload (no game specified) must also be ready for Match.
  const fixed = !game || game === 'match' ? winterFaces(catalog).filter(Boolean) : []
  const entries = new Map(fixed.map((item) => [item.image, item]))
  if (game !== 'match') {
    for (const item of channelFaces(catalog)) {
      if (entries.size >= 14) break
      if (!entries.has(item.image)) entries.set(item.image, item)
    }
  }
  const sources = [...entries.keys()]
  const loaded = new Map()
  const pending = new Set(sources)
  let pendingChannel = sources.filter((src) => channel(entries.get(src))).length
  let loadedChannel = 0
  const waiting = new Set()
  for (const src of sources) {
    function settle(img) {
      pending.delete(src)
      if (channel(entries.get(src))) {
        pendingChannel--
        if (img) loadedChannel++
      }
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
    signal?.throwIfAborted()
    const needed = kind === 'memory' ? 8 : 10
    const canImprove = () => kind !== 'match' && pendingChannel > 0 && loadedChannel < needed
    if (!ready(kind) || canImprove()) {
      await new Promise((resolve) => {
        let grace
        function finish() {
          waiting.delete(check)
          signal?.removeEventListener('abort', finish)
          clearTimeout(timeout)
          clearTimeout(grace)
          resolve()
        }
        const check = () => {
          if (!ready(kind)) return
          if (!canImprove()) return finish()
          // Give channel faces one short chance to displace globals, within the original deadline.
          grace ??= setTimeout(finish, 80)
        }
        const timeout = setTimeout(finish, 950)
        waiting.add(check)
        signal?.addEventListener('abort', finish, { once: true })
        check()
      })
      signal?.throwIfAborted()
    }
    const decoded = sources
      .filter((src) => loaded.has(src))
      .map((src) => ({
        ...entries.get(src),
        sprite: loaded.get(src),
      }))
    // Keep channel priority on replay even when global faces finished decoding first.
    const emotes = kind === 'match' ? decoded : channelFaces(decoded, 10)
    const local = Array.from({ length: 10 }, (_, i) => {
      const key = 'toy' + ((i % 8) + 1)
      return catalog.find((item) => item.key === key) || { name: key, image: '/art/' + key + '.webp' }
    })
    // Reserve a different fallback for every card pair, even with partial CDN availability.
    return local.map((item, i) =>
      emotes[i]
        ? { ...emotes[i], fallback: item.image, fallbackName: item.key ? item.name : undefined }
        : item,
    )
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
