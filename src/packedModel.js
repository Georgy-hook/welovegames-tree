import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

async function bytes(url, signal) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('Cannot load ' + url + ' (' + response.status + ')')
  const data = await response.arrayBuffer()
  signal?.throwIfAborted()
  return data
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
export async function loadModel(path, signal, packed = import.meta.env?.PROD) {
  signal?.throwIfAborted()
  const directory = path.slice(0, path.lastIndexOf('/') + 1)
  if (packed && typeof WebAssembly === 'object' && !decoderUnavailable) {
    const attempt = new AbortController()
    const stop = () => attempt.abort()
    signal?.addEventListener('abort', stop, { once: true })
    try {
      const [data, meshopt] = await Promise.all([
        bytes(path + '.meshopt.glb', attempt.signal),
        decoder(),
      ])
      signal?.throwIfAborted()
      return await new GLTFLoader().setMeshoptDecoder(meshopt).parseAsync(data, directory)
    } catch {
      // Cancel the response body if compilation failed first. A skipped
      // act must never trigger a second download for the plain model.
      stop()
      signal?.throwIfAborted()
    } finally {
      signal?.removeEventListener('abort', stop)
    }
  }
  return new GLTFLoader().parseAsync(await bytes(path + '.glb', signal), directory)
}
