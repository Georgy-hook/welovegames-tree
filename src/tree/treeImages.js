import { isPaintUrl, isSurfaceUrl } from '../../shared/paint.mjs'
import { remoteArt } from './remoteArt.js'

const type = 'tree-image'
const modelPath = /^\/tree\/[A-Za-z0-9-]+\.glb$/
let port,
  serial = 0
const waiting = new Map()

// Keep Three and the DOM out of the bridge at import time. The same module
// is also loaded in a regular page without an offscreen tree.
export const inTreeWorker = () => !!port

export function startTreeImages(scope = globalThis) {
  if (port) return
  port = scope
  scope.addEventListener('message', ({ data }) => {
    if (data?.type !== type) return
    const { id, value } = data
    const pending = waiting.get(id)
    if (!pending) return value?.close?.()
    waiting.delete(id)
    if (value) pending.resolve(value)
    else pending.reject(new Error('Tree resource unavailable'))
  })
}

export function treeImage(kind, url, anonymous = false) {
  const id = ++serial
  const promise = new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    try {
      port.postMessage({ type, id, kind, url, anonymous })
    } catch (error) {
      waiting.delete(id)
      reject(error)
    }
  })
  function cancel() {
    const pending = waiting.get(id)
    if (!pending) return
    waiting.delete(id)
    pending.reject(new Error('Tree image retired'))
    port.postMessage({ type, id, cancel: true })
  }
  return { promise, cancel }
}

export function treeModel(loader, url) {
  if (!port) return loader.loadAsync(url)
  if (!modelPath.test(url)) return Promise.reject(new Error('Invalid tree model'))
  return treeImage('model', url).promise.then((buffer) => loader.parseAsync(buffer, '/tree/'))
}

// Three skips WebGL's unpack conversions for ImageBitmap. Bake them in
// exactly once. The panorama already uses the browser's resize defaults.
export function reflectionOptions(narrow) {
  return {
    resizeWidth: narrow ? 128 : 256,
    resizeHeight: 160,
    resizeQuality: 'high',
    imageOrientation: 'flipY',
  }
}

// The tree camera tops out at 2048px. All-around ink needs its full 2:1
// aspect ratio. 150 different wraps with mipmaps cost ~56 MiB, or 25 MiB
// on small-memory devices. The editing canvas keeps the original size.
export async function paintBitmap(source, url) {
  const options = bitmapOptions('print')
  const surface = isSurfaceUrl(url)
  const height = surface && globalThis.navigator?.deviceMemory <= 2 ? 128 : 192
  try {
    return await createImageBitmap(source, {
      ...options,
      resizeWidth: surface ? 2 * height : height,
      resizeHeight: height,
      resizeQuality: 'high',
    })
  } catch {
    // Older mobile engines can support transfer but reject resizing.
    return createImageBitmap(source, options)
  }
}

function bitmapOptions(kind, url) {
  if (kind === 'reflection') return reflectionOptions(!url.endsWith('-wide.webp'))
  return {
    imageOrientation: kind === 'wrap' ? 'from-image' : 'flipY',
    premultiplyAlpha: kind === 'pine' ? 'premultiply' : 'none',
    colorSpaceConversion: 'none',
  }
}

function download({ kind, url, anonymous }) {
  if (kind === 'model') {
    if (!modelPath.test(url)) throw new Error('Invalid tree model')
    const controller = new AbortController()
    const promise = fetch(url, { signal: controller.signal }).then((response) => {
      if (!response.ok) throw new Error('Tree model unavailable')
      return response.arrayBuffer()
    })
    return { promise, cancel: () => controller.abort() }
  }
  if (!['pine', 'wrap', 'print', 'reflection'].includes(kind)) throw new Error('Unknown tree image')
  const image = new Image()
  image.decoding = 'async'
  const print = kind === 'print'
  const painted = print && isPaintUrl(url)
  if (kind === 'wrap' || (print && (anonymous || (!painted && !/^\/(art|tree)\//.test(url))))) {
    image.crossOrigin = 'anonymous'
  }
  if (print && (painted || image.crossOrigin)) image.fetchPriority = 'low'
  let leave
  const promise = new Promise((resolve, reject) => {
    image.onerror = () => reject(new Error('Tree image unavailable'))
    image.onload = () => {
      if (!image.naturalWidth || !image.naturalHeight) return reject(new Error('Empty image'))
      // onload can fire before decoding. Let the browser finish that work
      // asynchronously before creating the transferable texture.
      if (image.decode) image.decode().then(() => resolve(image), reject)
      else resolve(image)
    }
    if (painted || (print && /^https?:/.test(url))) leave = remoteArt.load(image, url, image.onerror)
    else image.src = url
  })
  function cancel() {
    image.onload = image.onerror = null
    leave?.()
    image.removeAttribute('src')
  }
  return { promise, cancel }
}

// Share the HTML image and request mode with native fallbacks. Each
// subscriber needs its own transferable; a posted buffer becomes detached.
export function serveTreeImages(worker) {
  const jobs = new Map()
  const pending = new Map()
  function release(id) {
    const job = pending.get(id)
    if (!job) return
    pending.delete(id)
    if (--job.users) return
    jobs.delete(job.key)
    job.cancel()
  }
  async function receive({ data }) {
    if (data?.type !== type) return
    const { id, kind, url, anonymous } = data
    if (data.cancel) return release(id)
    if (pending.has(id) || !Number.isSafeInteger(id)) return
    const key = JSON.stringify([kind, url, anonymous])
    let job = jobs.get(key)
    let value
    try {
      if (!job) {
        job = { key, users: 0, ...download(data) }
        jobs.set(key, job)
      }
      job.users++
      pending.set(id, job)
      const source = await job.promise
      if (!pending.has(id)) return
      value =
        kind === 'model'
          ? job.users > 1
            ? source.slice(0)
            : source
          : kind === 'print' && isPaintUrl(url)
            ? await paintBitmap(source, url)
            : await createImageBitmap(source, bitmapOptions(kind, url))
      if (!pending.has(id)) return value.close?.()
      worker.postMessage({ type, id, value }, [value])
    } catch {
      value?.close?.()
      if (!job || pending.has(id)) worker.postMessage({ type, id })
    } finally {
      release(id)
    }
  }
  worker.addEventListener('message', receive)
  return () => {
    worker.removeEventListener('message', receive)
    for (const id of pending.keys()) release(id)
  }
}
