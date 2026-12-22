import { defineConfig, loadEnv } from 'vite'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { previousAssets } from './scripts/previous-assets.mjs'
import { precompress } from './scripts/precompress.mjs'
import { buildWebpTags } from './server/webp-tags.mjs'

export default defineConfig(({ mode }) => {
  const { PORT } = loadEnv(mode, process.cwd(), '')
  const target = 'http://127.0.0.1:' + (PORT || 4321)
  let output, restore, cacheDir
  return {
    plugins: [
      react(),
      {
        name: 'preload-tree-engine',
        apply: 'build',
        transformIndexHtml(html, { bundle }) {
          // Follow the renderer graph, since the engine chunk name can change
          // when another scene starts sharing a Three.js loader.
          const view = Object.values(bundle).find(
            (chunk) => chunk.type === 'chunk' && chunk.facadeModuleId?.endsWith('/src/tree/view.js'),
          )
          const engine = view?.imports.find((name) =>
            bundle[name]?.moduleIds?.some((id) => id.includes('/three/build/')),
          )
          if (!engine) return html
          return html.replace(
            '<template id="fir-assets">',
            '$&\n      <link rel="modulepreload" crossorigin href="/' + engine + '" />',
          )
        },
      },
      {
        name: 'precompress-game-assets',
        apply: 'build',
        configResolved(config) {
          cacheDir = config.cacheDir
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
          const { packParade, packFile } = await import('./scripts/pack-parade.mjs')
          const { exportIconPoses } = await import('./scripts/icon-poses.mjs')
          await Promise.all([
            packParade(join(dir, 'parade')),
            packFile(join(dir, 'music'), 'gramophone.glb'),
            exportIconPoses(join(dir, 'hud')),
          ])
          for (const folder of ['parade', 'tree']) {
            for (const name of await readdir(join(dir, folder))) {
              if (/^[\w.-]+\.glb$/.test(name)) files.push(join(folder, name))
            }
          }
          files.push(join('music', 'gramophone.glb'))
          files.push(join('music', 'gramophone.meshopt.glb'))
          files.push('index.html')
          await Promise.all([precompress(dir, files, cacheDir), buildWebpTags(dir)])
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
