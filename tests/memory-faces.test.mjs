import { test } from 'node:test'
import assert from 'node:assert/strict'
import { replaceMemoryFace } from '../src/games/memoryFaces.js'
import { preload } from '../src/games/faces.js'

const ru = (ru) => ru
const en = (_, en) => en

test('one late error changes the whole pair, even if both copies fail at once', () => {
  const duck = {
    image: 'blob:duck',
    name: 'wlgNyduck',
    fallback: '/art/toy1.webp',
    fallbackName: 'Алый шар',
  }
  const original = [duck, { name: 'Синий шар', image: 'blob:blue' }]
  const replaced = replaceMemoryFace(original, 1, duck, ru)
  assert.deepEqual(replaced[0], { image: '/art/toy1.webp', name: 'Алый шар' })
  assert.equal(replaceMemoryFace(replaced, 1, duck, ru), replaced)
  assert.equal(replaced[1], original[1])
  assert.equal(original[0], duck)
  const offline = replaceMemoryFace(replaced, 1, replaced[0], ru)
  assert.deepEqual(offline[0], { letter: 'A', name: 'Буква A' })
  assert.equal(replaceMemoryFace(offline, 1, offline[0], ru), offline)
})

test('a mixed deck keeps eight distinct pairs through CDN and local failures', async () => {
  const emotes = Array.from({ length: 5 }, (_, i) => ({
    key: 'twitch_' + i,
    name: 'wlg' + i,
    image: '/emotes/' + i,
  }))
  const load = preload(emotes, { game: 'memory', emote: async () => ({}) })
  const first = (await load('memory')).slice(0, 8)
  let deck = first
  for (let i = 0; i < emotes.length; i++) {
    deck = replaceMemoryFace(deck, i + 1, first[i], en)
    assert.equal(deck[i].name, 'Ornament ' + (i + 1))
    assert.equal(new Set(deck.map((face) => face.image)).size, 8)
  }
  for (let i = 0; i < 8; i++) deck = replaceMemoryFace(deck, i + 1, deck[i], en)
  assert.equal(deck.map((face) => face.letter).join(''), 'ABCDEFGH')
  assert.equal(new Set(deck.map((face) => face.name)).size, 8)
  assert.equal(deck[7].name, 'Letter H')
  assert.equal(first.filter((face) => face.sprite).length, 5)
})
