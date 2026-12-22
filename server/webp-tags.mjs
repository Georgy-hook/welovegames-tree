import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'

// Keep this private to the server. An old build or a deployment without
// dotfiles can still serve every image with the regular static middleware.
const index = '.webp-tags-v1.json'
const version = ({ dev, ino, size, mtimeMs, ctimeMs }) => [dev, ino, size, mtimeMs, ctimeMs].join(':')
const hash = (bytes) => createHash('sha256').update(bytes).digest('base64url')

export async function buildWebpTags(dir) {
  const entries = {}
  const files = (await readdir(dir, { recursive: true })).filter(
    (name) => name.endsWith('.webp') && !name.startsWith('assets' + sep),
  )
  // Limit open handles even when the parade has hundreds of frames.
  for (let i = 0; i < files.length; i += 8) {
    await Promise.all(
      files.slice(i, i + 8).map(async (name) => {
        const path = join(dir, name)
        const stamp = version(await stat(path))
        const digest = hash(await readFile(path))
        entries[name] = [stamp, digest]
      }),
    )
  }
  const checksum = hash(JSON.stringify(entries))
  await writeFile(join(dir, index), JSON.stringify({ checksum, entries }))
}

export function loadWebpTags(dir) {
  const root = resolve(dir)
  let entries
  try {
    const data = JSON.parse(readFileSync(join(root, index), 'utf8'))
    if (data.checksum !== hash(JSON.stringify(data.entries))) return () => undefined
    entries = data.entries
  } catch {
    return () => undefined
  }
  // Express has already stat'ed the exact file it will send. Repacked or
  // edited files must never reuse the build's strong validator.
  return (path, info) => {
    const entry = entries?.[relative(root, path)]
    if (!Array.isArray(entry) || entry[0] !== version(info)) return
    const digest = entry[1]
    if (typeof digest === 'string' && /^[\w-]{43}$/.test(digest)) return '"' + digest + '"'
  }
}
