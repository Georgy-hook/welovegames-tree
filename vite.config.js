import { defineConfig, loadEnv } from 'vite'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const { PORT } = loadEnv(mode, process.cwd(), '')
  const target = 'http://127.0.0.1:' + (PORT || 4321)
  return {
    plugins: [
      react(),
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
