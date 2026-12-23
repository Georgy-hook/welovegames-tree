import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Vite empties outDir before writing. Keep the module graph of the last
// distinct build so a running tab can still open a panel for the first time.
// A lazy tree also needs the hashed needle texture referenced by its own JS.
// Never mix code from a different output directory or alias an old URL to new JS.
const dependency = /^assets\/(?:[\w.-]+-[\w-]{8}\.(?:js|css)|pine-[\w-]{8}\.webp)$/
const marker = '.weloveyolki-previous'

async function optional(path) {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return ''
  }
}

export async function previousAssets(dir) {
  const html = await optional(join(dir, 'index.html'))
  if (!html.includes('<title>WELOVEYOLKI</title>') || !/src="\/assets\/index-[\w-]{8}\.js"/.test(html))
    return
  const previous = new Set((await optional(join(dir, marker))).split('\n'))
  const assets = new Map()
  try {
    for (const file of await readdir(join(dir, 'assets'), { withFileTypes: true })) {
      const name = 'assets/' + file.name
      if (file.isFile() && dependency.test(name)) assets.set(name, await readFile(join(dir, name)))
    }
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  return async (files) => {
    const current = new Set([...files].filter((name) => dependency.test(name)))
    // Rebuilding identical sources (e.g. before a browser test) shouldn't
    // evict the previous release or make it count as the current one.
    const same =
      [...current].every((name) => assets.has(name) && !previous.has(name)) &&
      [...assets.keys()].every((name) => previous.has(name) || current.has(name))
    const retained = []
    for (const [name, bytes] of assets) {
      if (current.has(name) || (!same && previous.has(name))) continue
      await writeFile(join(dir, name), bytes)
      retained.push(name)
    }
    await writeFile(join(dir, marker), retained.join('\n'))
    return retained
  }
}
