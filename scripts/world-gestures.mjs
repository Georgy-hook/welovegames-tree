import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

// The page clock, the worker clock and the input timestamp have different
// origins. Join them in epoch milliseconds, never using a CDP round trip as
// the touch latency. No polling of computed style or synchronous GPU reads.
function installTouches() {
  const view = document.querySelector('.view[data-view="world"]')
  const plant = view.querySelector('.plant')
  const game = view.parentElement
  const stamp = () => performance.timeOrigin + performance.now()
  const samples = (window.fingerSamples = [])
  let current, move
  window.armGesture = (kind) => {
    const box = view.getBoundingClientRect()
    const midX = box.left + box.width / 2
    const midY = box.top + box.height * 0.61
    if (!kind) {
      const area = game.getBoundingClientRect()
      const projected = game.fieldCamera.plant
      const actual = plant.getBoundingClientRect()
      current.error = Math.max(
        Math.abs(actual.width - projected.width),
        Math.abs(actual.height - projected.height),
        Math.abs(actual.left - area.left - projected.left),
        Math.abs(actual.top - area.top - projected.top),
      )
      current = move = null
      return
    }
    move = null
    const begin = (x, y, node) => {
      current = {
        kind,
        x,
        y,
        id: node?.dataset.ornament,
        inputs: [],
        responses: [],
        started: stamp(),
        initial: game.fieldCamera.plant,
      }
      samples.push(current)
      const slot =
        node &&
        Array.from(plant.querySelectorAll('button.hanging[data-solid]'))
          .filter((n) => n.dataset.shape === node.dataset.shape)
          .indexOf(node)
      return { x, y, id: current.id, slot }
    }
    if (kind === 'pinch') return begin(midX, midY)
    if (kind === 'turn') {
      // Aim at a real visible button and let Chromium perform touch hit testing.
      const goals = []
      for (const n of plant.querySelectorAll('button.hanging[data-solid]')) {
        const r = n.getBoundingClientRect()
        const x = r.x + r.width / 2
        const y = r.y + r.height / 2
        if (x < 32 || x > innerWidth - 32 || y < box.top + 45 || y > box.bottom - 45) continue
        goals.push([x, y, n])
      }
      const distance = ([x, y]) => Math.hypot(x - midX, y - midY)
      goals.sort((a, b) => distance(a) - distance(b))
      for (const [x, y, node] of goals) {
        if (node.contains(document.elementFromPoint(x, y))) return begin(x, y, node)
      }
    } else {
      const toys = Array.from(plant.querySelectorAll('.hanging'), (n) => n.getBoundingClientRect())
      for (let y = box.top + 48; y < box.bottom - 100; y += 18) {
        for (let x = box.left + 42; x < box.right - 42; x += 19) {
          const n = document.elementFromPoint(x, y)
          if (n !== view && n !== plant) continue
          if (
            toys.every(
              (t) => Math.hypot(t.x + t.width / 2 - x, t.y + t.height / 2 - y) > Math.max(28, t.width),
            )
          )
            return begin(x, y)
        }
      }
    }
    throw Error('No safe start for ' + kind)
  }
  const seen = new Map()
  function note(e) {
    if (!current || e.pointerType !== 'touch') return
    if (seen.get(e.pointerId) >= e.timeStamp) return
    seen.set(e.pointerId, e.timeStamp)
    move = performance.timeOrigin + e.timeStamp
    current.inputs.push([move, stamp()])
  }
  window.addEventListener('pointermove', note, true)
  window.addEventListener('pointerrawupdate', note, { capture: true, passive: true })
  const respond = (value) => {
    if (move == null) return
    const sample = [move, stamp(), value]
    current.responses.push(sample)
    move = null
    requestAnimationFrame(() => sample.push(stamp()))
  }
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!current) return
      current.target = e.target.closest('.hanging')?.dataset.ornament || e.target.className
    },
    true,
  )
  game.addEventListener('field-camera', (e) => {
    if (!current || current.kind === 'turn' || !e.detail.detail) return
    const p = e.detail.plant
    respond(current.kind === 'pinch' ? p.width : p.left)
  })
  new MutationObserver((records) => {
    if (current?.kind !== 'turn') return
    const node = records.find((r) => r.target.dataset.ornament === current.id)?.target
    if (node) respond(Number(node.dataset.turn || 0))
  }).observe(plant, { subtree: true, attributes: true, attributeFilter: ['data-turn'] })
}

// A pointer can move many times before a draw. Verify the angle that
// actually reached an instanced matrix in a colour pass, not just data-turn.
function installTurns() {
  const events = (self.glassSwipes = [])
  const proto = WebGL2RenderingContext.prototype
  let input, uploaded, target
  self.addEventListener('message', ({ data }) => {
    if (data.type !== 'turn') return
    for (const [id, yaw] of data.rows) {
      if (id === self.testToy?.id) input = [id, yaw, self.testToy.slot]
    }
  })
  const bind = proto.bindFramebuffer
  proto.bindFramebuffer = function (type, buffer) {
    if (type !== this.READ_FRAMEBUFFER) target = buffer
    return bind.apply(this, arguments)
  }
  for (const name of ['bufferData', 'bufferSubData']) {
    const original = proto[name]
    proto[name] = function (type, offset, values, first = 0, length) {
      original.apply(this, arguments)
      if (!input || type !== this.ARRAY_BUFFER) return
      const a = name === 'bufferData' ? offset : values
      if (!(a instanceof Float32Array) || a.length % 16) return
      const end = length ? first + length : a.length
      for (let i = first; i + 15 < end; i += 16) {
        if ((name === 'bufferData' ? 0 : offset / 64) + (i - first) / 16 !== input[2]) continue
        if (a[i + 15] !== 1 || a[i + 3] !== 0 || a[i + 7] !== 0 || a[i + 11] !== 0) continue
        const angle =
          ((Math.atan2(-a[i + 2], a[i + 10]) + 1.55 * Math.atan2(-a[i + 4], a[i + 5])) * 180) / Math.PI
        if (Math.abs(Math.sin(((angle - input[1]) * Math.PI) / 360)) > 0.0001) continue
        uploaded = input
        input = null
        break
      }
    }
  }
  const draw = proto.drawElementsInstanced
  proto.drawElementsInstanced = function () {
    draw.apply(this, arguments)
    if (uploaded && !target) {
      events.push([uploaded[0], uploaded[1], performance.timeOrigin + performance.now()])
      uploaded = null
    }
  }
}

export async function watchGestures(page, fir, stats) {
  assert(fir, 'Expected threaded fir renderer')
  await page.evaluate(installTouches)
  await fir.evaluate(installTurns)
  const session = await page.context().newCDPSession(page)
  const send = (type, touchPoints = []) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints })
  async function gesture(kind, steps = 32, reverse = false) {
    const { x, y, id, slot } = await page.evaluate((k) => window.armGesture(k), kind)
    const dx = x > 195 ? -1 : 1
    const points = (t) => {
      if (kind === 'pinch') {
        const r = reverse ? 104 - t * 26 : 30 + t * 121
        return [
          { id: 1, x: x - r, y },
          { id: 2, x: x + r, y },
        ]
      }
      if (kind === 'pan') return [{ id: 1, x: x + 75 * t * dx, y: y + 60 * t }]
      return [{ id: 1, x: x + dx * (12 + 112 * t) * Math.min(1, t * steps), y }]
    }
    await send('touchStart', points(0))
    try {
      if (id)
        await fir.evaluate(
          (toy) => {
            self.testToy = toy
          },
          { id, slot },
        )
      // Input.dispatchTouchEvent waits for a browser acknowledgement. A
      // physical finger doesn't wait for a paint before moving again.
      const pending = []
      const t0 = performance.now()
      for (let i = 1; i <= steps; i++) {
        await sleep(Math.max(0, t0 + i * 21 - performance.now()))
        pending.push(send('touchMove', points(i / steps)))
      }
      await Promise.all(pending)
    } finally {
      await send('touchEnd')
    }
    await page.evaluate(
      () =>
        new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    await page.evaluate(() => window.armGesture(null))
  }
  let pending
  return {
    wave(round) {
      pending = (async () => {
        if (round === 1) {
          await sleep(175)
          await gesture('pinch', 36)
        }
        if (round === 2) {
          await gesture('pan', 26)
          await gesture('turn', 36)
          await gesture('pinch', 26, true)
          await gesture('turn', 34)
        }
        if (round === 3) await gesture('turn', 24)
      })().catch((error) => ({ error }))
    },
    async wait() {
      const result = await pending
      if (result?.error) throw result.error
    },
    async report() {
      const data = await page.evaluate(() => window.fingerSamples)
      const gl = await fir.evaluate(() => self.glassSwipes)
      const checks = []
      for (const [i, { kind, inputs, responses, id, initial, target, error }] of data.entries()) {
        const value = responses.map((a) => a[2])
        // Crossing north (e.g. 358° to 2°) is a four-degree motion.
        if (id) {
          for (let j = 1; j < value.length; j++) {
            value[j] += 360 * Math.round((value[j - 1] - value[j]) / 360)
          }
        }
        const range = Math.max(...value) - Math.min(...value)
        const received = new Map(inputs)
        const afterInput = []
        const drawn = []
        const gaps = []
        let last
        for (const [stamp, commit, angle] of responses) {
          const m = gl.find(
            ([item, yaw, time]) =>
              id === item && time >= stamp && time < commit + 300 && Math.round(yaw) % 360 === angle,
          )
          if (m) {
            drawn.push(m[2] - stamp)
            afterInput.push(m[2] - received.get(stamp))
            if (last) gaps.push(m[2] - last)
            last = m[2]
          }
        }
        console.log(
          'Touch',
          JSON.stringify({
            i,
            kind,
            ...(id ? { hit: id === target } : {}),
            range: Math.round(range),
            initial: Math.round(initial.width),
            alignmentPx: Number(error.toFixed(3)),
            handler: stats(inputs.map(([t, h]) => h - t)),
            commit: stats(responses.map(([t, h]) => h - t)),
            response: stats(responses.map(([t, h]) => h - received.get(t))),
            frame: stats(responses.filter((a) => a[3]).map((a) => a[3] - a[0])),
            ...(id ? { draw: stats(drawn), afterInput: stats(afterInput), gaps: stats(gaps) } : {}),
          }),
        )
        checks.push(() => {
          assert(error < 0.1, 'Misaligned camera after ' + kind + ': ' + error)
          assert(
            inputs.length >= 8 && responses.length >= 4 && range > 12,
            'Gesture did not move: ' + kind,
          )
          if (kind === 'pinch') {
            const delta = value.at(-1) - initial.width
            assert(i === 0 ? delta > 0 : delta < 0, 'Zoom travelled in the wrong direction')
          }
          if (id) {
            assert.equal(target === id, true, 'Touch reached a different toy')
            assert(drawn.length >= 3, 'Missing 3D turn on the fir')
          }
        })
      }
      assert.equal(data.length, 6)
      for (const verify of checks) verify()
    },
  }
}
