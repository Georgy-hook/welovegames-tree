import { readFile, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const directory = fileURLToPath(new URL('../src/broadcast/', import.meta.url))
const filename = 'broadcast.html'
const stylesheet = /<link\s+rel="stylesheet"\s+href="\.\/broadcast\.css"\s*\/?>/g
const script = /<script\s+src="\.\/broadcast\.js"\s*>\s*<\/script>/g
const images = /<img\b[^>]*>/g
const image = /\ssrc="\.\/images\/([\w-]+\.(webp|png))"/

// Only the checked-in template selects files. A query string or a hash is
// interpreted by the standalone page and never enters a filesystem path.
export async function buildBroadcast(watch) {
  const root = await realpath(directory)
  async function load(name, encoding) {
    const path = join(root, name)
    if ((await realpath(path)) !== path) throw Error('Unexpected broadcast link: ' + name)
    watch?.(path)
    return readFile(path, encoding)
  }
  const [html, css, js] = await Promise.all(
    ['index.html', 'broadcast.css', 'broadcast.js'].map((name) => load(name, 'utf8')),
  )
  if (
    html.match(stylesheet)?.length !== 1 ||
    html.match(script)?.length !== 1 ||
    /<(?:link|script)\b|\s(?:src|srcset)\s*=/i.test(
      html
        .replace(stylesheet, '')
        .replace(script, '')
        .replace(images, '')
        .replace('<link rel="icon" href="data:," />', ''),
    )
  )
    throw Error('Expected one local stylesheet and one local script in the broadcast template')
  if (/<\/style\b|@import\b|\burl\s*\(/i.test(css) || /<\/script\b/i.test(js))
    throw Error('Broadcast CSS and JS must be safe to inline without additional assets')

  const tags = html.match(images) ?? []
  if (tags.length !== 16) throw Error('Expected 16 broadcast layers')
  const layers = await Promise.all(
    tags.map(async (tag) => {
      const match = tag.match(image)
      if (!match || /\s(?:src|srcset)\s*=/i.test(tag.replace(image, '')))
        throw Error('Expected a local WebP or PNG broadcast layer: ' + tag)
      const [, name, type] = match
      const data = await load(join('images', name), 'base64')
      return tag.replace(image, () => ' src="data:image/' + type + ';base64,' + data + '"')
    }),
  )
  // Replacement callbacks preserve literal dollar signs in the authored code.
  let index = 0
  return html
    .replace(images, () => layers[index++])
    .replace(stylesheet, () => '<style>' + css + '</style>')
    .replace(script, () => '<script>' + js + '</script>')
}

export function broadcastPage() {
  return {
    name: 'standalone-broadcast',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!['GET', 'HEAD'].includes(req.method) || req.url.split('?', 1)[0] !== '/' + filename)
          return next()
        buildBroadcast()
          .then((html) => {
            if (res.destroyed) return
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.setHeader('Cache-Control', 'no-cache')
            res.setHeader('Content-Length', Buffer.byteLength(html))
            res.end(req.method === 'HEAD' ? undefined : html)
          })
          .catch(next)
      })
    },
    async generateBundle() {
      const source = await buildBroadcast((path) => this.addWatchFile(path))
      this.emitFile({ type: 'asset', fileName: filename, source })
    },
  }
}
