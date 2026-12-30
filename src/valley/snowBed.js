import {
  BufferAttribute,
  Color,
  InstancedMesh,
  Object3D,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from 'three'
import { snowSources, trailLimit, clearTraces, prune, recoverTracks } from './snowContact.js'
import { snowFill, snowPressure } from './snowFill.js'
import { webglOptions } from '../webglOptions.js'
import { loadModel } from '../packedModel.js'
import { windAt } from '../parade/wind.js'
import { depression, flight, maxGrains, maxTracks } from '../parade/snowPressure.js'

// Use the actual Blender shape key and its normals. Scaling only the vertical
// displacement varies the depth independently of the size of the sole.
// Composite a difference in lighting over the already shaded village, so the
// shadow of the tree and local lights are not erased by a flat patch of white.
const vertexShader = /* glsl */ `
  attribute vec3 pressed;
  attribute vec3 pressedNormal;
  attribute vec4 furrow;
  varying vec3 slope;
  varying float change;
  varying float weight;
  varying float longitudinal;
  varying float startFade;
  void main() {
    mat3 m = mat3(instanceMatrix);
    vec3 n = normal + pressedNormal;
    vec3 pos = position + pressed;
    weight = instanceColor.r;
    longitudinal = instanceColor.g * position.x;
    startFade = instanceColor.b;
    change = pressed.y;
    if (instanceColor.g > .5) {
      // Slide the base along the snow instead of stamping its toes again.
      // Neighbouring samples are 1/1.26 local units apart. The two
      // smoothsteps in the overlap sum to one on a straight stretch.
      pos.yz = furrow.xy;
      change = pos.y;
      n = vec3(0., furrow.zw);
    }
    slope = normalize(m * (n / vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]))));
    gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(pos,1.);
  }`
const fragmentShader = /* glsl */ `
  uniform vec3 lightDir, snow, shade;
  uniform float direct;
  varying vec3 slope;
  varying float change;
  varying float weight;
  varying float longitudinal;
  varying float startFade;
  void main() {
    float exposure = (dot(normalize(slope),lightDir)-lightDir.y)*direct;
    float cut = clamp(-change*2.,0.,1.);
    float lip = clamp(change*5.5,0.,1.);
    float contrast = .64*lip - .5*cut + exposure*.49;
    float alpha = min(.67,abs(contrast)) * weight * smoothstep(.001,.036,abs(change));
    // Blend in optical depth. Two 50% overlaps must attenuate exactly
    // as much light as a single pass in the centre of a segment.
    if (abs(longitudinal) > .23) {
      float t = 1.-smoothstep(.23,1./1.26-.23,abs(longitudinal));
      alpha = 1.-pow(max(1.-alpha,.01),t);
    }
    alpha *= mix(1., smoothstep(-.49,.12,longitudinal),startFade);
    gl_FragColor = vec4(contrast < 0. ? shade : snow,alpha);
    #include <colorspace_fragment>
  }`

function snowMeshes(model, scene) {
  const patch = model.getObjectByName('Patch')
  const crumb = model.getObjectByName('Crumb')
  const surface = patch.geometry
  const { position, normal } = surface.morphAttributes
  surface.setAttribute('pressed', position[0])
  surface.setAttribute('pressedNormal', normal[0])
  // Sweep one cross-section of the actual Press key along a slide. Its
  // floor and both raised shoulders stay continuous between samples.
  const rest = surface.attributes.position
  const cut = new BufferAttribute(new Float32Array(rest.count * 4), 4)
  // The sculpt has a 0.1 unit lattice with a small jitter in both axes.
  // Read each row once, independent of vertex reordering by mesh packing.
  const sections = new Map()
  for (let i = 0; i < rest.count; i++) {
    const row = Math.round(rest.getZ(i) * 10)
    const old = sections.get(row)
    if (old == null || Math.abs(rest.getX(i) - 0.2) < Math.abs(rest.getX(old) - 0.2))
      sections.set(row, i)
  }
  for (let i = 0; i < rest.count; i++) {
    const section = sections.get(Math.round(rest.getZ(i) * 10))
    cut.setXYZW(
      i,
      position[0].getY(section),
      rest.getZ(section),
      1 + normal[0].getY(section),
      normal[0].getZ(section),
    )
  }
  surface.setAttribute('furrow', cut)
  surface.morphAttributes = {}
  patch.material.dispose()
  crumb.material.dispose()
  const uniforms = {
    lightDir: { value: new Vector3() },
    snow: { value: new Color() },
    shade: { value: new Color() },
    direct: { value: 1 },
  }
  function batch(geometry, material, capacity) {
    const mesh = new InstancedMesh(geometry, material, capacity)
    mesh.frustumCulled = false
    mesh.count = 0
    scene.add(mesh)
    return mesh
  }
  const tracks = batch(
    surface,
    new ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false }),
    // Actor contacts plus the 5 cabinet, 3 lantern, up to 5 parcel
    // and 15 ceramic bases can all be visible during one slide.
    2 * maxTracks + 16 + 32 + trailLimit,
  )
  tracks.setColorAt(0, new Color())
  const chips = batch(
    crumb.geometry,
    new ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
      varying vec3 slope;
      void main(){
        slope = normalize(mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position,1.);
      }`,
      fragmentShader: /* glsl */ `
      uniform vec3 snow, shade, lightDir;
      uniform float direct;
      varying vec3 slope;
      void main(){
        vec3 n=normalize(slope);
        float lit=max(dot(n,lightDir),0.);
        float bounce = smoothstep(-.74,.3,n.y);
        vec3 crystal=mix(shade,snow,.22+.56*bounce) + vec3(.38,.47,.58)*lit*direct;
        gl_FragColor = vec4(crystal,1.);
        #include <colorspace_fragment>
      }`,
    }),
    maxGrains,
  )
  return { tracks, chips, uniforms }
}

// A cropped view of the same perspective camera. Only the two dynamic batches
// need drawing during a scene. The village, sky and shadow map can stay idle.
function drawBed(base, model) {
  const canvas = document.createElement('canvas')
  const wrapper = document.createElement('div')
  wrapper.className = 'snow-bed'
  wrapper.ariaHidden = 'true'
  wrapper.hidden = true
  wrapper.append(canvas)
  base.after(wrapper)
  // Attach before requesting a context so the snow is sized and owned
  // by the valley from the start, even during the player's warm-up.
  const options = { ...webglOptions, alpha: true, antialias: true }
  const context = canvas.getContext('webgl2', options)
  if (!context) {
    wrapper.remove()
    return
  }
  const renderer = new WebGLRenderer({ ...options, context, canvas })
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  const { tracks, chips, uniforms } = snowMeshes(model, scene)
  const dummy = new Object3D()
  const color = new Color()
  const hit = new Vector3()
  const eye = new Vector3()
  const tangent = new Vector3()
  const up = new Vector3(0, 1, 0)
  const normal = new Vector3()
  const footprints = []
  const seeds = []
  const dust = {}
  const game = base.closest('.game')
  const sources = snowSources(game)
  const fill = snowFill(game)
  const submitted = []
  let view, unit, light, top, actors, wind, stationary
  let fading = false,
    renderedAt = -1
  let dirty = true,
    request = 0,
    timer = 0,
    impressions = 0,
    residual = 0,
    trail = 0
  // Only the tree and its gifts stay visible in the compact placement UI.
  const compact = matchMedia('(orientation: landscape) and (max-height: 500px) and (max-width: 1040px)')
  const tree = game.querySelector(':scope > .view')
  const placing = new MutationObserver(invalidate)
  if (tree) placing.observe(tree, { attributeFilter: ['data-placing'] })
  compact.addEventListener('change', invalidate)
  document.addEventListener('visibilitychange', invalidate)
  // Keep the last composite for a planted pose. A turn of the head or
  // a blink doesn't move the soles or require clearing a full GPU buffer.
  const prior = new Map()
  function unchanged(supports, serial) {
    let same = stationary,
      count = 0
    for (const [key, { point: p, serial: frame }] of supports) {
      if (frame !== serial || !p.profile) continue
      ++count
      const old = prior.get(key)
      if (
        !old ||
        old.x !== p.x ||
        old.y !== p.y ||
        old.width !== p.width ||
        old.lift !== p.lift ||
        old.opacity !== p.opacity ||
        old.impact !== p.impact
      ) {
        same = false
        prior.set(key, p)
      } else {
        p.sink = old.sink
        p.depth = old.depth
        p.packed = true
      }
    }
    if (count !== prior.size) {
      prior.clear()
      return false
    }
    return same
  }
  function resize(ground) {
    const { width, height } = ground
    top = Math.floor(height * 0.33)
    const span = height - top
    const ratio = Math.min(Math.max(1.4, devicePixelRatio), 2, Math.sqrt(1000000 / (width * span)))
    renderer.setSize(Math.ceil(width * ratio), Math.ceil(span * ratio), false)
    canvas.style.height = (100 * span) / height + '%'
    camera.copy(ground.camera)
    camera.setViewOffset(width, height, 0, top, width, span)
    view = ground
  }
  function emit(p, depth, opacity, age = 0, pressure = 1) {
    const { x, y, width, profile } = p
    if (
      !profile ||
      !(depth > 0.01 && opacity > 0.01) ||
      x < -width * 2 ||
      x > view.width + width * 2 ||
      y < top - width ||
      y > view.height + width
    )
      return
    // Cache stationary marks in world coordinates. Rotating a phone replaces
    // the camera binding and moving the HUD/camera never shifts a footprint.
    if (p.view === view) {
      hit.copy(p.anchor)
      normal.copy(p.normal)
      unit = p.unit
    } else {
      if (!view.sample(x / view.width, y / view.height, hit, normal)) return
      unit =
        (-2 * eye.copy(hit).applyMatrix4(view.camera.matrixWorldInverse).z) /
        (view.width * view.camera.projectionMatrix.elements[0])
      if (p.seed || p.kind) {
        p.view = view
        p.unit = unit
        p.anchor ??= new Vector3()
        p.anchor.copy(hit)
        p.normal ??= new Vector3()
        p.normal.copy(normal)
        p.length = 0
        if (
          (p.dx || p.dy) &&
          view.sample((x + 0.5 * p.dx) / view.width, (y + 0.5 * p.dy) / view.height, tangent)
        ) {
          tangent.sub(hit)
          p.length = Math.min(width * unit * 4, 2.52 * Math.hypot(tangent.x, tangent.z))
          p.yaw = -Math.atan2(tangent.z, tangent.x)
        }
      }
    }
    if (!(unit > 0)) return
    if (!(p.spray && profile.trail) && tracks.count < tracks.instanceMatrix.count) {
      // Snow settles from the banks inward. Preserve the longitudinal
      // overlap of a continuous track as it gets narrower and shallower.
      const size = width * unit * (profile.spread ?? 1) * (0.65 + 0.35 * Math.sqrt(pressure))
      dummy.position.copy(hit)
      // Compacted snow sinks below the sole, with the near lip remaining
      // visible above the toe. Limit the exposed wall under a standing foot.
      if (!p.seed && !p.kind) dummy.position.addScaledVector(normal, depth * unit * 0.55)
      dummy.quaternion.setFromUnitVectors(up, normal)
      dummy.rotateY(p.length ? p.yaw : p.direction < 0 ? Math.PI : 0)
      dummy.scale.set(p.length || size, depth * unit * 2, size * profile.across)
      dummy.updateMatrix()
      tracks.setMatrixAt(tracks.count, dummy.matrix)
      seeds[tracks.count] = p.kind ? undefined : p.seed
      tracks.setColorAt(tracks.count++, color.setRGB(opacity, p.length ? 1 : 0, p.head ? 1 : 0))
    }
    if (!p.spray || age > 0.49) return
    for (let i = 0; i < profile.grains && chips.count < maxGrains; i++) {
      if (!flight(dust, p, i, age, wind) || dust.radius < 0.08) continue
      // Measure height from the tangent plane, including on the near bank.
      const rise = -(normal.x * dust.x + normal.z * dust.z) / Math.max(0.5, normal.y)
      dummy.position
        .set(dust.x, dust.y + rise, dust.z)
        .multiplyScalar(unit)
        .add(hit)
      dummy.rotation.set(dust.angle, age * 8, dust.angle * 0.6)
      dummy.scale.setScalar(unit * dust.radius)
      dummy.updateMatrix()
      chips.setMatrixAt(chips.count++, dummy.matrix)
    }
  }
  function schedule() {
    if (request || timer || document.hidden) return
    // A clear night can leave a track for twelve seconds. Let the browser
    // sleep between small changes in relief, waking immediately for input.
    if (!dirty && !chips.count) {
      const remaining = renderedAt + Math.min(100, fill.duration * 16) - performance.now()
      if (remaining > 18) {
        timer = setTimeout(() => {
          timer = 0
          if (!document.hidden && fading) request = requestAnimationFrame(advance)
        }, remaining - 12)
        return
      }
    }
    request = requestAnimationFrame(advance)
  }
  function stop() {
    clearTimeout(timer)
    cancelAnimationFrame(request)
    request = timer = 0
  }
  function advance(time) {
    request = 0
    // An actor may have refreshed the same instanced mesh on this tick.
    // Throttle just the settling phase, never the player's drag.
    if (dirty || (fading && time - renderedAt >= 1000 / 45)) flush()
    else if (fading) schedule()
  }
  function invalidate() {
    if (timer || document.hidden) stop()
    dirty = true
    schedule()
  }
  function hide(cast) {
    if (cast && actors?.cast !== cast) return
    actors = undefined
    stationary = false
    prior.clear()
    if (cast) {
      // Drop the live supports and render the retained tracks in the same frame.
      dirty = true
      flush()
    } else {
      stop()
      wrapper.hidden = true
      fading = false
      submitted.length = tracks.count = chips.count = impressions = residual = trail = 0
    }
  }
  function reset() {
    hide()
    recoverTracks(game)
  }
  canvas.addEventListener('webglcontextlost', reset)
  canvas.addEventListener('webglcontextrestored', invalidate)
  function paint(cast, stage, supports, serial, marks) {
    const ground = game.snowGround
    if (
      !ground?.light ||
      context.isContextLost() ||
      !stage.size ||
      Math.abs(ground.width - stage.mapWidth) > 0.5 ||
      Math.abs(ground.height - stage.mapHeight) > 0.5
    ) {
      hide(cast)
      return false
    }
    if (actors?.cast !== cast) {
      prior.clear()
      stationary = false
      actors = { cast }
    }
    actors.stage = stage
    actors.supports = supports
    actors.serial = serial
    actors.marks = marks
    actors.revision = fill.revision
    flush()
    return true
  }
  function drawTracks(marks, cover, stage) {
    for (const mark of marks) {
      mark.remove?.()
      const age = stage ? stage.time - mark.time : Infinity
      const pressure = snowPressure(cover - mark.cover)
      if (age < 0 || !pressure) continue
      const weight = pressure * (mark.profile.trail ? 0.36 : 0.64) * (0.42 + mark.strength)
      emit(mark, depression(mark.profile, mark.width, 0, 0, 1) * pressure, weight, age, pressure)
    }
  }
  function drawParade({ stage, supports, serial, marks, revision }, cover) {
    if (revision !== fill.revision) return
    drawTracks(marks, cover, stage)
    for (const { point: p, serial: frame } of supports.values()) {
      if (frame !== serial || !p.profile) continue
      const reach = depression(p.profile, p.width, 0, 0, 1)
      const depth = depression(p.profile, p.width, p.lift, p.impact, p.opacity)
      p.sink = (p.profile.sink ?? 0) * depth
      p.depth = reach
      p.packed = true
      emit(p, depth, Math.min(1, depth / reach) * 0.79)
    }
  }

  function drawProps(now, cover) {
    const hidden = compact.matches && tree?.hasAttribute('data-placing')
    submitted.length = trail = 0
    for (const source of sources) {
      if (hidden && source.kind !== 'gift') continue
      for (const point of source.points) {
        const before = tracks.count
        emit(point, point.depth, 0.74)
        if (tracks.count !== before) submitted.push(point)
      }
      const path = source.trail
      prune(path, cover)
      if (path.length) path[0].head = true
      for (const mark of path) {
        mark.remove?.()
        const age = Math.max(0, now - mark.time)
        const pressure = snowPressure(cover - mark.cover)
        const before = tracks.count
        emit(mark, mark.depth * pressure, 0.68 * pressure, age, pressure)
        if (tracks.count !== before) ++trail
      }
      // A resting prop needs no frame loop. Only the sliding powder
      // continues after release, even when the last actor has gone.
      fading ||= path.length > 0
    }
    if (fading && !actors) schedule()
  }
  function flush() {
    const ground = game.snowGround
    if (!ground?.light || context.isContextLost()) {
      hide()
      return
    }
    if (view !== ground || light !== ground.light) {
      prior.clear()
      stationary = false
    }
    if (ground !== view) resize(ground)
    if (ground.light !== light) {
      light = ground.light
      uniforms.lightDir.value.fromArray(light.key).normalize()
      uniforms.snow.value.set(light.snowSeat).multiplyScalar(1.32)
      uniforms.shade.value.set(light.shade)
      uniforms.direct.value = light.keyScale
    }
    const now = performance.now()
    const cover = fill.total(now / 1000)
    const settled = !actors?.marks.length || cover - actors.marks.at(-1).cover >= 1
    if (settled && !dirty && actors && unchanged(actors.supports, actors.serial)) {
      if (!fading || now - renderedAt < Math.min(100, fill.duration * 16)) return
    }
    dirty = false
    stationary = settled
    renderedAt = document.timeline.currentTime ?? now
    wind = windAt(actors?.stage.now ?? now)
    tracks.count = chips.count = 0
    if (actors) drawParade(actors, cover)
    impressions = tracks.count
    prune(fill.residual, cover)
    drawTracks(fill.residual, cover)
    residual = tracks.count - impressions
    fading = fill.residual.length > 0
    drawProps(now / 1000, cover)
    if (!tracks.count && !chips.count) {
      wrapper.hidden = true
      return
    }
    tracks.instanceMatrix.needsUpdate = true
    tracks.instanceColor.needsUpdate = true
    chips.instanceMatrix.needsUpdate = true
    if (wrapper.hidden) wrapper.hidden = false
    renderer.render(scene, camera)
  }
  function dispose() {
    stop()
    placing.disconnect()
    compact.removeEventListener('change', invalidate)
    document.removeEventListener('visibilitychange', invalidate)
    canvas.removeEventListener('webglcontextlost', reset)
    canvas.removeEventListener('webglcontextrestored', invalidate)
    wrapper.remove()
    for (const mesh of [tracks, chips]) {
      mesh.geometry.dispose()
      mesh.material.dispose()
      mesh.dispose()
    }
    renderer.dispose()
    if (!context.isContextLost()) renderer.forceContextLoss()
  }
  // Inspect the submitted instance transforms, including the view offset.
  function project() {
    footprints.length = 0
    for (let i = 0; i < tracks.count; i++) {
      if (!seeds[i]) continue
      tracks.getMatrixAt(i, dummy.matrix)
      const p = eye.setFromMatrixPosition(dummy.matrix).project(camera)
      footprints.push({ seed: seeds[i], u: (1 + p.x) * 0.5, v: (1 - p.y) * 0.5 })
    }
    return footprints
  }
  return {
    paint,
    hide,
    dispose,
    invalidate,
    chips,
    project,
    contacts: () =>
      submitted.map(({ kind, id, x, y, width, depth }) => ({ kind, id, x, y, width, depth })),
    get available() {
      return !!game.snowGround?.light && !context.isContextLost()
    },
    clearTraces() {
      clearTraces(game)
      dirty = true
      flush()
    },
    get residual() {
      return residual
    },
    get impressions() {
      return impressions
    },
    get trail() {
      return trail
    },
  }
}

// At most one cast uses the ground lane. A companion in the sky or a
// gust of wind must not steal it or clear the footprints on departure.
export function snowBed(canvas, signal) {
  let pending,
    bed,
    disposed = false
  function warm() {
    if (disposed || signal.aborted || pending) return pending
    return (pending = loadModel('/valley/pressure', signal)
      .then(({ scene }) => {
        if (!disposed && !signal.aborted) {
          bed = drawBed(canvas, scene)
          bed?.invalidate()
        }
      })
      .catch((error) => {
        if (!signal.aborted) console.warn('Snow contacts use the fallback', error)
      }))
  }
  return {
    warm,
    invalidate() {
      if (!pending) warm()
      bed?.invalidate()
    },
    hide(cast) {
      bed?.hide(cast)
      if (!cast && !signal.aborted) recoverTracks(canvas.closest('.game'))
    },
    paint(...args) {
      // The backdrop may have finished loading after the first character.
      if (!pending) warm()
      return bed?.paint(...args)
    },
    dispose() {
      disposed = true
      bed?.dispose()
    },
    project: () => bed?.project() ?? [],
    contacts: () => bed?.contacts() ?? [],
    get available() {
      return bed?.available ?? false
    },
    get trail() {
      return bed?.trail ?? 0
    },
    clearTraces: () => bed?.clearTraces(),
    get residual() {
      return bed?.residual ?? 0
    },
    get impressions() {
      return bed?.impressions ?? 0
    },
    get grains() {
      return bed?.chips.count ?? 0
    },
  }
}
