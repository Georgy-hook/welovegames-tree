import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { proximity } from '../src/parade/sceneInput.js'

function actorBody(actor, facing, spin) {
  const width = 175
  const height = actor === 'santa' ? (width * 336) / 624 : width
  return { actor, width, height, opacity: 1, facing, spin, center: 200, middle: 310, wingTime: 2 / 9.5 }
}

function local(body, x, y) {
  const angle = (body.spin * Math.PI) / 180
  const u = x * body.width * body.facing
  const v = y * body.height
  return {
    x: body.center + u * Math.cos(angle) - v * Math.sin(angle),
    y: body.middle + u * Math.sin(angle) + v * Math.cos(angle),
  }
}

test('A mirrored bank keeps the actor centre and tips clickable without grabbing open sky', () => {
  for (const [actor, x, y, voidX, voidY] of [
    ['georgy', -0.36, 0.32, 0.3, -0.16],
    ['flamingo', -0.07, -0.41, 0.26, 0.21],
    ['santa', -0.42, 0.4, 0.03, -0.37],
    ['airmail', 0.28, -0.16, -0.13, 0.27],
  ]) {
    for (const facing of [-1, 1]) {
      for (const spin of [-137, 0, 29, 90]) {
        const body = actorBody(actor, facing, spin)
        assert.equal(proximity(body, local(body, 0, 0), 0), 0)
        assert.equal(proximity(body, local(body, x, y), 0), 0, actor)
        assert.equal(proximity(body, local(body, voidX, voidY), 5), undefined, actor)
      }
    }
  }
})

test('A wing only accepts a tap on the active side of the stroke', () => {
  const body = actorBody('flamingo', -1, 25)
  const high = local(body, -0.07, -0.4)
  const low = local(body, -0.2, 0.32)
  assert.equal(proximity(body, high, 1), 0)
  assert.equal(proximity(body, low, 1), undefined)
  body.wingTime = 6 / 9.5
  assert.equal(proximity(body, high, 1), undefined)
  assert.equal(proximity(body, low, 1), 0)
})

test('Live navigation lights at full bank and trailing feet on a dive stay interactive', () => {
  for (const facing of [-1, 1]) {
    for (const spin of [-137, 16, 73]) {
      const plane = actorBody('airmail', facing, spin)
      const bird = actorBody('flamingo', facing, spin)
      for (const [u, v] of [
        [-0.2, -0.33],
        [0.14, 0.34],
      ]) {
        assert.equal(proximity(plane, local(plane, u, v), 0), 0)
        assert.equal(proximity({ ...plane, track: {} }, local(plane, u, v), 0), undefined)
      }
      assert.equal(proximity(plane, local(plane, -0.13, 0.27), 5), undefined)
      assert.equal(proximity(bird, local(bird, -0.39, 0.21), 0), 0)
      assert.equal(proximity(bird, local(bird, 0.06, -0.29), 0), 0)
      bird.wingTime = 6 / 9.5
      assert.equal(proximity(bird, local(bird, 0.06, -0.29), 0), undefined)
    }
  }
})

test('Touch padding projects back onto the correct cloud edge, even after rotation and zoom', () => {
  for (const facing of [-1, 1]) {
    const body = actorBody('georgy', facing, -33)
    const point = local(body, 0.4, 0.327)
    const contact = {}
    assert.equal(proximity(body, point, 3 / 2), undefined)
    const gap = proximity(body, point, 10 / 2, contact)
    const edge = local(body, 0.38, 0.327)
    assert.ok(Math.abs(gap - 3.5) < 1e-8)
    assert.ok(Math.hypot(contact.x - edge.x, contact.y - edge.y) < 1e-8)
  }
})

test('The measured envelopes cover opaque pixels on the zoomed fallback sheets', async () => {
  // Decode only in the test. The browser never has to read back a canvas.
  for (const [actor, path, width, height, diameter] of [
    ['georgy', 'fallback/Nod-v2/0', 176, 200, 210],
    ['georgy', 'fallback/Toast-v2/2', 176, 200, 210],
    ['flamingo', 'fallback/Cruise-v3/0', 210, 184, 210],
    ['flamingo', 'fallback/Cruise-v3/1', 210, 184, 210],
    ['santa', 'santa/6', 585, 315, 585],
    ['airmail', 'fallback/Homeward/0', 224, 224, 224],
  ]) {
    const body = { ...actorBody(actor, -1, 27), track: {} }
    const file = new URL('../public/parade/' + path + '.webp', import.meta.url)
    const { data, info } = await sharp(fileURLToPath(file))
      .extractChannel('alpha')
      .raw()
      .toBuffer({ resolveWithObject: true })
    let visible = 0,
      hits = 0
    for (let y = 0; y < info.height; y += 2) {
      body.wingTime = (Math.floor(y / height) + (path.endsWith('/1') ? 4 : 0)) / 9.5
      for (let x = 0; x < info.width; x += 2) {
        if (data[y * info.width + x] < 160) continue
        const u = ((x % width) + 0.5 - width / 2) / diameter
        const v = ((y % height) + 0.5 - height / 2) / (actor === 'santa' ? height : diameter)
        visible++
        if (proximity(body, local(body, u, v), 3 / 2) != null) hits++
      }
    }
    assert.ok(hits / visible > 0.99, path + ' ' + hits / visible)
  }
})
