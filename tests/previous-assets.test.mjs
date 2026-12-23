import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { previousAssets } from '../scripts/previous-assets.mjs'

test('only the last distinct build survives Vite clearing its output', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'weloveyolki-build-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const assets = join(dir, 'assets')
  const publish = async (version) => {
    const restore = await previousAssets(dir)
    await rm(assets, { recursive: true, force: true })
    await mkdir(assets)
    await writeFile(
      join(dir, 'index.html'),
      `<title>WELOVEYOLKI</title><script src="/assets/index-${version}.js"></script>`,
    )
    const names = [
      `index-${version}.js`,
      `stage-${version}.js`,
      'shared-12345678.css',
      `pine-${version}.webp`,
      'index.html',
    ]
    for (const name of names) await writeFile(join(assets, name), version)
    return restore?.(names.map((name) => 'assets/' + name))
  }
  assert.equal(await publish('00000001'), undefined)
  await writeFile(join(assets, 'Showcase-OLd_9-AA.css'), 'original')
  await writeFile(join(assets, 'notes.txt'), 'not code')
  await writeFile(join(assets, 'other-12345678.webp'), 'unrelated')
  await writeFile(join(assets, 'stage-00000001.js.br'), 'stale compression')
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await publish('00000002')).sort(), [
      'assets/Showcase-OLd_9-AA.css',
      'assets/index-00000001.js',
      'assets/pine-00000001.webp',
      'assets/stage-00000001.js',
    ])
    assert.equal(await readFile(join(assets, 'Showcase-OLd_9-AA.css'), 'utf8'), 'original')
    assert.equal(await readFile(join(assets, 'shared-12345678.css'), 'utf8'), '00000002')
    assert.equal(await readFile(join(assets, 'pine-00000001.webp'), 'utf8'), '00000001')
  }
  await publish('00000003')
  assert.deepEqual((await readdir(assets)).sort(), [
    'index-00000002.js',
    'index-00000003.js',
    'index.html',
    'pine-00000002.webp',
    'pine-00000003.webp',
    'shared-12345678.css',
    'stage-00000002.js',
    'stage-00000003.js',
  ])
  await writeFile(join(dir, 'index.html'), '<title>Another project</title>')
  assert.equal(await previousAssets(dir), undefined)
})
