import { vectorPlugin } from './actorVectors.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

async function bytes(url, signal, progress, interval) {
  const response = await fetch(url, { signal, priority: interval ? 'low' : progress ? 'high' : 'auto' })
  if (!response.ok) throw new Error('Cannot load ' + url + ' (' + response.status + ')')
  // Let the browser assemble one buffer. Content-Length may be compressed
  // and a second JS copy of the largest model is costly on a small phone.
  let stream = response
  if (progress && response.body?.pipeThrough && typeof TransformStream !== 'undefined') {
    // HTTP Content-Length is often Brotli or gzip size. Compare decompressed
    // bytes with the GLB's own length at offset 8, even for a split header.
    const header = new Uint8Array(12)
    let received = 0,
      size
    stream = new Response(
      response.body.pipeThrough(
        new TransformStream({
          transform(chunk, controller) {
            if (chunk.byteLength) {
              if (received < header.length) {
                header.set(chunk.subarray(0, header.length - received), received)
                if (received + chunk.byteLength >= header.length) {
                  const view = new DataView(header.buffer)
                  if (view.getUint32(0, true) === 0x46546c67) size = view.getUint32(8, true)
                }
              }
              received += chunk.byteLength
              progress(size && size >= received ? received / size : undefined)
            }
            controller.enqueue(chunk)
          },
        }),
      ),
    )
  }
  const data = await stream.arrayBuffer()
  if (interval) await interval
  signal?.throwIfAborted()
  return data
}

// Give input and the existing tree a turn between expensive groups of meshes.
// Use the built-in GLTF parser for each part, including skins and morph targets.
function stagedMeshes(parser, signal) {
  let chain = Promise.resolve()
  let started = performance.now()
  return {
    name: 'ParadeMeshes',
    loadMesh(index) {
      chain = chain.then(async () => {
        if (performance.now() - started > 8) {
          await (globalThis.scheduler?.postTask?.(() => {}) ??
            new Promise((resume) => setTimeout(resume, 0)))
          started = performance.now()
        }
        signal?.throwIfAborted()
        return parser.loadMesh(index)
      })
      return chain
    },
  }
}

function loader(path, signal) {
  const gltf = new GLTFLoader().register(vectorPlugin)
  if (path.startsWith('/parade/')) gltf.register((parser) => stagedMeshes(parser, signal))
  return gltf
}

let decoderUnavailable = false
async function decoder() {
  try {
    const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js')
    if (!MeshoptDecoder.supported) throw new Error('Meshopt unavailable')
    await MeshoptDecoder.ready
    return MeshoptDecoder
  } catch (error) {
    // A denied Wasm compile or a missing chunk affects every encoded model.
    decoderUnavailable = true
    throw error
  }
}

// Only production builds ship the losslessly encoded siblings. Start the
// decoder and model together, without a HEAD probe or a round trip for Wasm.
export async function loadModel(
  path,
  signal,
  packed = import.meta.env?.PROD,
  { progress, revision, interval } = {},
) {
  signal?.throwIfAborted()
  const directory = path.slice(0, path.lastIndexOf('/') + 1)
  const suffix = revision ? '?v=' + encodeURIComponent(revision) : ''
  if (packed && typeof WebAssembly === 'object' && !decoderUnavailable) {
    const attempt = new AbortController()
    const stop = () => attempt.abort()
    signal?.addEventListener('abort', stop, { once: true })
    try {
      const variant = path === '/parade/georgy' || path === '/parade/keeper' ? '.v1' : ''
      const [data, meshopt] = await Promise.all([
        bytes(path + variant + '.meshopt.glb' + suffix, attempt.signal, progress, interval),
        decoder(),
      ])
      signal?.throwIfAborted()
      return await loader(path, signal).setMeshoptDecoder(meshopt).parseAsync(data, directory)
    } catch {
      // Cancel the response body if compilation failed first. A skipped
      // act must never trigger a second download for the plain model.
      stop()
      signal?.throwIfAborted()
    } finally {
      signal?.removeEventListener('abort', stop)
    }
  }
  return loader(path, signal).parseAsync(
    await bytes(path + '.glb' + suffix, signal, progress, interval),
    directory,
  )
}
