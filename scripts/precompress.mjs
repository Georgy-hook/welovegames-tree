import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, brotliDecompress, constants, gzip } from 'node:zlib'

const brotli = promisify(brotliCompress)
const decode = promisify(brotliDecompress)
const compress = promisify(gzip)

// Cache expensive Brotli encodes outside dist. Validate against actual bytes,
// even for a retained bundle, a changed public model or an interrupted write.
export async function precompress(dir, files, cacheDir) {
  const cache = join(cacheDir, 'weloveyolki-br11')
  const used = new Set()
  await mkdir(cache, { recursive: true }).catch(() => {})
  async function encode(raw) {
    const key = createHash('sha256').update(raw).digest('hex') + '.br'
    const path = join(cache, key)
    used.add(key)
    try {
      const bytes = await readFile(path)
      if ((await decode(bytes, { maxOutputLength: raw.length })).equals(raw)) return bytes
    } catch {
      // A missing or corrupt entry is a cache miss.
    }
    const bytes = await brotli(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })
    await writeFile(path, bytes).catch(() => {})
    return bytes
  }

  await Promise.all(
    files.map(async (name) => {
      const path = join(dir, name)
      const raw = await readFile(path)
      if (raw.length < 1024) {
        // A watch build can replace a large asset without clearing outDir.
        await Promise.all([rm(path + '.br', { force: true }), rm(path + '.gz', { force: true })])
        return
      }
      const [br, gz] = await Promise.all([encode(raw), compress(raw, { level: 9 })])
      await Promise.all([writeFile(path + '.br', br), writeFile(path + '.gz', gz)])
    }),
  )

  // Bound disk use to the current and retained module graphs.
  for (const key of await readdir(cache).catch(() => [])) {
    if (/^[a-f0-9]{64}\.br$/.test(key) && !used.has(key)) await unlink(join(cache, key)).catch(() => {})
  }
}
