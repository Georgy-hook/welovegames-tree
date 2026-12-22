import { defineConfig, loadEnv } from 'vite'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { previousAssets } from './scripts/previous-assets.mjs'
import { promisify } from 'node:util'
import { brotliCompress, constants, gzip } from 'node:zlib'

const brotli = promisify(brotliCompress)
const compress = promisify(gzip)

export default defineConfig(({ mode }) => {
  const { PORT } = loadEnv(mode, process.cwd(), '')
  const target = 'http://127.0.0.1:' + (PORT || 4321)
  let output, restore
  return {
    plugins: [
      react(),
      {
        name: 'precompress-game-assets',
        apply: 'build',
        configResolved(config) {
          output = resolve(config.root, config.build.outDir)
        },
        async buildStart() {
          restore = await previousAssets(output)
        },
        async writeBundle({ dir }, bundle) {
          // Pay the compression cost once, not for each viewer joining the stream.
          // Vite copies public models into the output without adding them to the bundle.
          const files = Object.keys(bundle).filter((name) => /\.(js|css)$/.test(name))
          if (restore && resolve(dir) === output) files.push(...(await restore(files)))
          for (const name of await readdir(join(dir, 'parade'))) {
            if (/^[\w.-]+\.glb$/.test(name)) files.push(join('parade', name))
          }
          files.push(
            join('music', 'gramophone.glb'),
            join('tree', 'baubles.glb'),
            join('tree', 'baubles-small.glb'),
            join('tree', 'toppers.glb'),
          )
          await Promise.all(
            files.map(async (name) => {
              const path = join(dir, name)
              const raw = await readFile(path)
              if (raw.length < 1024) return
              const [br, gz] = await Promise.all([
                brotli(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }),
                compress(raw, { level: 9 }),
              ])
              await Promise.all([writeFile(path + '.br', br), writeFile(path + '.gz', gz)])
            }),
          )
        },
      },
      {
        name: 'ez-tree-pine-only',
        enforce: 'pre',
        resolveId(source, importer) {
          if (source === '@dgreenheck/ez-tree')
            return fileURLToPath(
              new URL('./node_modules/@dgreenheck/ez-tree/src/lib/index.js', import.meta.url),
            )
          if (
            source === './textures' &&
            importer?.replaceAll('\\', '/').endsWith('/@dgreenheck/ez-tree/src/lib/tree.js')
          )
            return fileURLToPath(new URL('./src/tree/textures.js', import.meta.url))
        },
      },
    ],
    optimizeDeps: { exclude: ['@dgreenheck/ez-tree'] },
    server: {
      proxy: {
        '/api': { target, changeOrigin: false },
        '/auth': { target, changeOrigin: false },
        '/socket.io': { target, changeOrigin: false, ws: true },
      },
    },
    build: { license: { fileName: 'licenses.md' } },
  }
})
