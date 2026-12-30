import { defineConfig, loadEnv } from 'vite'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { previousAssets } from './scripts/previous-assets.mjs'
import { precompress } from './scripts/precompress.mjs'
import { broadcastPage } from './scripts/broadcast.mjs'
import { buildWebpTags } from './server/webp-tags.mjs'

export default defineConfig(({ mode }) => {
  const { PORT } = loadEnv(mode, process.cwd(), '')
  const target = 'http://127.0.0.1:' + (PORT || 4321)
  let output, restore, cacheDir
  return {
    plugins: [
      react(),
      broadcastPage(),
      {
        name: 'paint-loading-panel-first',
        apply: 'build',
        transformIndexHtml(html) {
          // Discover the stylesheet immediately but let the preceding status
          // panel paint before it arrives. Keep the native stylesheet loader.
          const entry = html.match(
            /<link rel="stylesheet" crossorigin href="\/assets\/index-[^"]+\.css"\s*\/?>/,
          )?.[0]
          if (!entry) return html
          return html
            .replace(entry, entry.replace('rel="stylesheet"', 'rel="preload" as="style"'))
            .replace('</body>', entry.replace('<link ', '<link id="game-style" ') + '\n  </body>')
        },
      },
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
          // Dynamic imports normally sit behind a whole queue of pictures on
          // an HTTP/1 connection. Keep the high-priority hint inert until play.
          for (const id of ['stage', 'actors']) {
            const target = Object.values(bundle).find(
              (chunk) =>
                chunk.type === 'chunk' && chunk.facadeModuleId?.endsWith('/src/parade/' + id + '.js'),
            )
            if (target)
              html = html.replace(
                '<template id="fir-assets">',
                '<template id="show-' +
                  id +
                  '"><link rel="modulepreload" crossorigin fetchpriority="high" href="/' +
                  target.fileName +
                  '" /></template>\n    $&',
              )
          }
          // Warm only the small menu after sign-in. Boards and pictures
          // stay off the network until the player opens the arcade.
          const games = Object.values(bundle).find(
            (chunk) => chunk.type === 'chunk' && chunk.facadeModuleId?.endsWith('/src/games/Games.jsx'),
          )
          if (games) {
            const files = [
              games.fileName,
              ...games.imports.filter((name) =>
                bundle[name]?.moduleIds?.some((id) => id.endsWith('/shared/arcade.mjs')),
              ),
            ]
            const links = files.map(
              (name) =>
                '<link rel="modulepreload" crossorigin fetchpriority="high" href="/' + name + '" />',
            )
            html = html.replace(
              '<template id="fir-assets">',
              '<template id="arcade-assets">' + links.join('') + '</template>\n    $&',
            )
          }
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
          const assets = Object.keys(bundle)
          if (restore && resolve(dir) === output) assets.push(...(await restore(assets)))
          const files = assets.filter((name) => /\.(js|css)$/.test(name))
          const { packParade, packFile } = await import('./scripts/pack-parade.mjs')
          const { exportIconPoses } = await import('./scripts/icon-poses.mjs')
          await Promise.all([
            packParade(join(dir, 'parade')),
            // All valley loaders know the game's exact vector codec.
            packParade(join(dir, 'valley'), { useVectors: true }),
            packFile(join(dir, 'music'), 'gramophone.glb'),
            exportIconPoses(join(dir, 'hud')),
          ])
          for (const folder of ['parade', 'tree', 'valley']) {
            for (const name of await readdir(join(dir, folder))) {
              if (/^[\w.-]+\.glb$/.test(name)) files.push(join(folder, name))
            }
          }
          files.push(join('music', 'gramophone.glb'))
          files.push(join('music', 'gramophone.meshopt.glb'))
          files.push('index.html', 'broadcast.html')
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
          // During development Vite appends a dependency version to tree.js.
          // EZ Tree's stock texture module creates DOM images at import time,
          // including in the dedicated worker where there is no document.
          if (
            source === './textures' &&
            importer
              ?.split('?', 1)[0]
              .replaceAll('\\', '/')
              .endsWith('/@dgreenheck/ez-tree/src/lib/tree.js')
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
    build: {
      license: { fileName: 'licenses.md' },
      // Keep the worker's entry free of the DOM/React bootstrap. Both contexts
      // request the same hashed engine and model loaders from the HTTP cache.
      rollupOptions: {
        input: {
          index: fileURLToPath(new URL('./index.html', import.meta.url)),
          view: fileURLToPath(new URL('./src/tree/view.js', import.meta.url)),
        },
        preserveEntrySignatures: 'strict',
      },
    },
  }
})
