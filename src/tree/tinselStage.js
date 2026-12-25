import * as THREE from 'three'
import { DEFAULT_TINSEL, tinselByKey } from '../../shared/tinsels.mjs'
import { foilScale, tinselPath } from './tinselPath.js'
import { createStrand } from './tinselPhysics.js'
import { createThreadContact } from './tinselContact.js'
import { nudge } from './sway.js'
import { tinselMaterial } from './tinselMaterials.js'

const capacity = 1024
function upload(attribute, count) {
  attribute.clearUpdateRanges()
  attribute.addUpdateRange(0, attribute.itemSize * count)
  attribute.needsUpdate = true
}

// Unlike the fluffy braid, a flat ribbon cannot hide a gap at a sharp bend.
// Give successive Blender repeats the exact same cross-section at each seam.
// The shader only skins the existing mesh; no per-vertex CPU work on a pull.
function ribbon({ geometry, material }) {
  const shape = new THREE.InstancedBufferGeometry()
  shape.setIndex(geometry.index)
  for (const [name, attr] of Object.entries(geometry.attributes)) shape.setAttribute(name, attr)
  geometry.dispose()
  const mesh = new THREE.Mesh(shape, material)
  const section = (name) => {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(16 * capacity), 16).setUsage(
      THREE.DynamicDrawUsage,
    )
    shape.setAttribute(name, attr)
    return attr
  }
  const start = section('ribbonStart'),
    end = section('ribbonEnd')
  // Three interior samples let the centreline clear the same sprays as
  // foil and beads without multiplying the number of stripes or GLB copies.
  const bends = ['bendA', 'bendB', 'bendC'].map((name) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(3 * capacity), 3).setUsage(
      THREE.DynamicDrawUsage,
    )
    shape.setAttribute(name, a)
    return a
  })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute mat4 ribbonStart;\nattribute mat4 ribbonEnd;\nattribute vec3 bendA,bendB,bendC;\n' +
      shader.vertexShader
        .replace(
          '#include <beginnormal_vertex>',
          `
        float alongCord = clamp(.5 + position.x / 2.036, 0., 1.);
        mat4 seam = ribbonStart * (1. - alongCord) + ribbonEnd * alongCord;
        vec3 objectNormal = mat3(seam) * normal;
      `,
        )
        .replace(
          '#include <begin_vertex>',
          `
          float t = alongCord * 4.;
          vec3 correction = bendA * max(0., 1. - abs(t-1.))
                          + bendB * max(0., 1. - abs(t-2.))
                          + bendC * max(0., 1. - abs(t-3.));
          vec3 transformed = (seam * vec4(0.,position.yz,1.)).xyz + correction;
        `,
        )
  }
  const axis = new THREE.Vector3(),
    widthAxis = new THREE.Vector3(),
    normal = new THREE.Vector3()
  const prior = new THREE.Vector3(),
    matrix = new THREE.Matrix4()
  function wrap(points, width, stops) {
    const count = points.length - 1
    prior.set(0, 1, 0)
    axis.set(1, 0, 0)
    // Four samples per Blender repeat. Keep a seam on every real hook,
    // distributing any remaining steps evenly across the adjoining span.
    let previous = 0,
      section = 0,
      span = 0,
      from = 0,
      steps = 0,
      parts = 1,
      next = 0
    for (let i = 0; i <= count; i++) {
      const a = points[Math.max(0, i - 1)],
        b = points[Math.min(count, i + 1)]
      const dx = b.x - a.x,
        dy = b.y - a.y,
        dz = b.z - a.z
      if (dx * dx + dy * dy + dz * dz > 1e-8) axis.set(dx, dy, dz).normalize()
      // Transport the last upright axis, easing it back towards vertical
      // along gentle stretches. Never flip a hem when the tangent goes up.
      widthAxis.copy(prior).addScaledVector(axis, -prior.dot(axis))
      if (widthAxis.lengthSq() < 1e-6) widthAxis.set(0, 0, 1)
      widthAxis.y += 0.22
      normal.crossVectors(axis, widthAxis).normalize()
      prior.crossVectors(normal, axis).normalize()
      if (i !== next) continue
      if (i < count) {
        if (i === 0 || i === stops[span]) {
          if (i) span++
          from = i
          steps = 0
          parts = Math.max(1, Math.round((stops[span] - i) / 4))
        }
        next = from + Math.round((++steps * (stops[span] - from)) / parts)
      }
      matrix
        .makeBasis(axis, prior, normal)
        .multiplyScalar(width)
        .setPosition(points[i].x, points[i].y, points[i].z)
      matrix.elements[15] = 1
      if (i > 0) {
        matrix.toArray(end.array, (section - 1) * 16)
        const left = points[previous],
          right = points[i]
        for (let j = 0; j < 3; j++) {
          const t = (j + 1) * 0.25
          const u = previous + (i - previous) * t
          const k = Math.floor(u),
            f = u - k
          const p = points[k],
            q = points[k + 1]
          bends[j].setXYZ(
            section - 1,
            p.x + (q.x - p.x) * f - left.x - (right.x - left.x) * t,
            p.y + (q.y - p.y) * f - left.y - (right.y - left.y) * t,
            p.z + (q.z - p.z) * f - left.z - (right.z - left.z) * t,
          )
        }
      }
      previous = i
      if (i < count) matrix.toArray(start.array, section++ * 16)
    }
    shape.instanceCount = section
    upload(start, section)
    upload(end, section)
    for (const attr of bends) upload(attr, section)
  }
  return { mesh, wrap }
}

// Equal arc spacing avoids squashing the pearls wherever a pin creates a
// short edge. Keep one stable count and twist order throughout each gesture.
function repeats({ geometry, material, length, kind }) {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  const x = new THREE.Vector3(1, 0, 0)
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    direction = new THREE.Vector3()
  const axis = new THREE.Quaternion(),
    twist = new THREE.Quaternion()
  const scale = new THREE.Vector3(),
    matrix = new THREE.Matrix4()
  const arc = new Float64Array(capacity + 1)
  const repeatsBySpan = new Map()
  const beads = kind === 'beads'
  function wrap(points, width, stops, transient) {
    // Hysteresis is useful during a pull, but the final spacing must depend
    // only on the current span. A late viewer has no previous wrap history.
    if (!transient) repeatsBySpan.clear()
    // Restart the arc measure at each hook. Pulling on one span cannot slide
    // beads or shift the twist phase of foil beyond the neighbouring pins.
    let count = 0,
      from = 0
    for (const end of stops) {
      arc[from] = 0
      for (let i = from + 1; i <= end; i++) {
        const p = points[i - 1],
          q = points[i]
        arc[i] = arc[i - 1] + Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)
      }
      const target = arc[end] / (beads ? 1.96 * width : 2.05)
      let pieces = repeatsBySpan.get(end)
      if (!pieces || target > pieces * 1.16 || target < pieces * 0.84) {
        pieces = Math.max(1, Math.round(target))
        repeatsBySpan.set(end, pieces)
      }
      pieces = Math.min(pieces, capacity - count)
      const pitch = arc[end] / pieces
      let j = from + 1
      a.copy(points[from])
      for (let i = 0; i < pieces; i++) {
        const distance = Math.min(arc[end], (i + 1) * pitch)
        while (j < end && arc[j] < distance) j++
        const alpha = (distance - arc[j - 1]) / Math.max(1e-6, arc[j] - arc[j - 1])
        b.copy(points[j - 1]).lerp(points[j], alpha)
        direction.subVectors(b, a)
        const span = direction.length()
        if (span > 1e-6) axis.setFromUnitVectors(x, direction.normalize())
        if (beads) {
          scale.setScalar(pitch / length)
          twist.copy(axis)
        } else {
          twist.setFromAxisAngle(x, (from + i) * 2.4).premultiply(axis)
          scale.set(span / length + 0.115, width, width)
        }
        a.lerp(b, 0.5)
        mesh.setMatrixAt(count++, matrix.compose(a, twist, scale))
        a.copy(b)
      }
      from = end
    }
    mesh.count = count
    upload(mesh.instanceMatrix, count)
  }
  return { mesh, wrap }
}

function discard(part) {
  if (!part) return
  const { mesh } = part
  mesh.removeFromParent()
  mesh.geometry.dispose()
  mesh.material.dispose()
  mesh.dispose?.()
}

function sameFit(a, b) {
  if (a === b) return true
  if (a?.turns !== b.turns || a.phase !== b.phase || a.sag !== b.sag) return false
  const p = a.pins || [],
    q = b.pins || []
  return (
    p === q ||
    (p.length === q.length &&
      p.every(({ slot, x, y }, i) => slot === q[i].slot && x === q[i].x && y === q[i].y))
  )
}

export function createTinsel(scene, canvas, schedule, pendants) {
  const contact = createThreadContact()
  let lastBodies, stroke, impulseUntil
  function brush(body, hit) {
    if (!hit.held) nudge(body.node, -hit.side * (0.68 + hit.force * 0.67), { kind: 'swing' })
    strand.brush(hit)
  }
  let part, model, surface, preview, settings, lastPull, strand, stops
  let oldPath, target, rest, oldWidth, width
  let disposed = false,
    dirty = false,
    drawing = false,
    failed,
    request
  const data = canvas.dataset

  function load(key) {
    if (request?.key === key || failed === key) return
    const ticket = (request = { key })
    tinselMaterial(key)
      .then((section) => {
        if (disposed || request !== ticket) {
          section.geometry.dispose()
          section.material.dispose()
          return
        }
        ticket.part = {
          ...(section.kind === 'ribbon' ? ribbon(section) : repeats(section)),
          key,
          width: section.width,
          kind: section.kind,
        }
        schedule()
      })
      .catch(() => {
        if (disposed || request !== ticket) return
        request = undefined
        failed = key
        data.tinselError = key
      })
  }
  function retry() {
    if (!failed) return
    failed = undefined
    delete data.tinselError
    schedule()
  }
  function shift(e) {
    if (e.detail && model && model.treeKey !== 'my') return
    if (preview === e.detail) return
    stroke = !!(e.detail?.pull || preview?.pull || (preview && e.detail && !sameFit(preview, e.detail)))
    preview = e.detail
    schedule()
  }
  function clear() {
    discard(request?.part)
    strand = lastPull = settings = request = failed = undefined
    drawing = false
    lastBodies = stroke = impulseUntil = undefined
    contact.reset()
    oldPath = target = rest = oldWidth = width = undefined
    delete data.tinselFitted
    if (part) part.mesh.visible = false
    delete canvas.tinselPath
    delete data.tinsel
    delete data.tinselKey
    delete data.tinselPhysics
    delete data.tinselError
  }
  canvas.addEventListener('fir-thread', shift)
  window.addEventListener('online', retry)
  return {
    measure(map) {
      if (map.model !== model || surface === map) return
      surface = map
      dirty = true
      if (preview?.turns || model?.tinsel?.turns) schedule()
    },
    impulse(cue) {
      if (drawing && strand.impulse(cue)) schedule()
    },
    update(next, day, now, animate, growth = 1, measured) {
      if (model !== next) {
        const ownerChanged = model && (model.treeKey !== next.treeKey || model.seed !== next.seed)
        if (ownerChanged || next.treeKey !== 'my') preview = null
        if (ownerChanged) clear()
        // The needle-only depth map is still valid after changing colour,
        // winding or material. Avoid a one-frame jump through the foliage.
        if (
          ownerChanged ||
          model?.height !== next.height ||
          model?.species !== next.species ||
          model?.crown !== next.crown
        ) {
          // On an interrupted feed the scene finishes the previous branch
          // extension before starting another. Use that same last target.
          oldPath = growth < 1 ? (target ?? rest) : null
          oldWidth = oldPath ? foilScale(model, settings.turns) : width
          surface = null
          delete data.tinselFitted
          dirty = true
        }
        model = next
        if (ownerChanged && model.treeKey === 'my')
          canvas.dispatchEvent(new CustomEvent('fir-thread-ready'))
      }
      if (measured?.model === model && measured !== surface) {
        surface = measured
        dirty = true
      }
      const style = preview || model.tinsel
      if (!style?.turns || model.treeKey === 'world') {
        if (drawing || request || failed) clear()
        return false
      }
      const name = style.key ?? model.tinselKey
      const key = tinselByKey.has(name) ? name : DEFAULT_TINSEL
      if (failed && failed !== key) {
        failed = undefined
        delete data.tinselError
      }
      if (request && request.key !== key) {
        discard(request.part)
        request = undefined
      }
      // Only a committed frame knows which owner and preview are still on
      // screen. Do not mount an out-of-order network result in a promise.
      if (request?.part) {
        discard(part)
        part = request.part
        request = undefined
        part.mesh.frustumCulled = false
        part.mesh.visible = false
        scene.add(part.mesh)
      }
      if (part?.key !== key) {
        load(key)
        if (!drawing) return false
      }
      const { mesh, wrap } = part
      mesh.material.emissiveIntensity = day ? 0.28 : 0.68
      if (!strand) strand = createStrand()
      const edited = !sameFit(settings, style)
      const fit = dirty || edited || oldPath != null
      if (dirty || edited) {
        if (edited) oldPath = null
        target = tinselPath(model, style, surface)
        if (oldPath?.length !== target.length) oldPath = null
        stops = [
          ...(style.pins || [])
            .map((p) => p.slot)
            .filter((n) => n > 0 && n < target.length - 1)
            .sort((a, b) => a - b),
          target.length - 1,
        ]
        settings = style
      }
      if (fit) {
        // Sample both final canopies only once. The existing branch growth
        // clock drives XYZ, including the contact of each pinned knot.
        width = foilScale(model, style.turns)
        if (oldPath && growth < 1) {
          const t = surface ? growth : 0
          width = oldWidth + (width - oldWidth) * t
          rest = target.map((p, i) => {
            const q = oldPath[i]
            return {
              x: q.x + (p.x - q.x) * t,
              y: q.y + (p.y - q.y) * t,
              z: q.z + (p.z - q.z) * t,
              front: p.front,
            }
          })
        } else {
          rest = target
          oldPath = null
        }
        strand.fit(rest, style.pins, animate && (drawing || !!preview), dirty || !edited)
        dirty = false
        if (surface && !oldPath) data.tinselFitted = String(model.height)
      }
      const pull = style.pull
      if (pull !== lastPull || (pull && fit)) {
        strand.pull(pull)
        lastPull = pull
      }
      const bodies = pendants?.()
      // Allow the short trailing wave to make contact after release. A
      // pointer resting on the branch does not keep exciting the pendulum.
      if (stroke || (edited && preview && drawing)) impulseUntil = now + 180
      stroke = false
      if (!strand.active && drawing && mesh.visible && bodies === lastBodies) return false
      strand.step(now, animate)
      const fitted = contact.fit(
        strand.points,
        bodies,
        part.kind,
        width,
        now,
        now <= impulseUntil,
        animate && model.treeKey === 'my' && !oldPath ? brush : null,
      )
      lastBodies = bodies
      const moving = strand.active
      wrap(fitted, width * part.width, stops, moving || !!pull || !!oldPath)
      drawing = mesh.visible = true
      canvas.tinselPath = fitted
      if (data.tinsel !== String(style.turns)) data.tinsel = String(style.turns)
      if (data.tinselKey !== part.key) data.tinselKey = part.key
      if (moving) {
        if (data.tinselPhysics == null) data.tinselPhysics = ''
      } else if (data.tinselPhysics != null) delete data.tinselPhysics
      return moving
    },
    hide(hidden) {
      if (part) part.mesh.visible = !hidden && drawing
    },
    dispose() {
      disposed = true
      window.removeEventListener('online', retry)
      canvas.removeEventListener('fir-thread', shift)
      clear()
      discard(part)
      part = surface = model = preview = undefined
    },
  }
}
