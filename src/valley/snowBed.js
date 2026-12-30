import {
  Color,
  InstancedMesh,
  Object3D,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from 'three'
import { webglOptions } from '../webglOptions.js'
import { loadModel } from '../packedModel.js'
import { ease } from '../parade/math.js'
import { windAt } from '../parade/wind.js'
import { depression, flight, maxGrains, maxTracks } from '../parade/snowPressure.js'

// Use the actual Blender shape key and its normals. Scaling only the vertical
// displacement varies the depth independently of the size of the sole.
// Composite a difference in lighting over the already shaded village, so the
// shadow of the tree and local lights are not erased by a flat patch of white.
const vertexShader = /* glsl */ `
  attribute vec3 pressed;
  attribute vec3 pressedNormal;
  varying vec3 slope;
  varying float change;
  varying float weight;
  void main() {
    mat3 m = mat3(instanceMatrix);
    vec3 n = normal + pressedNormal;
    slope = normalize(m * (n / vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]))));
    change = pressed.y;
    // Along a glide use only the cross section, blending the two ends of
    // adjacent stretches instead of building a row of separate toe ridges.
    weight = instanceColor.r * (1.-instanceColor.g*smoothstep(.22,.57,abs(position.x)));
    gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position + pressed,1.);
  }`
const fragmentShader = /* glsl */ `
  uniform vec3 lightDir, snow, shade;
  uniform float direct;
  varying vec3 slope;
  varying float change;
  varying float weight;
  void main() {
    float exposure = (dot(normalize(slope),lightDir)-lightDir.y)*direct;
    float cut = clamp(-change*2.,0.,1.);
    float lip = clamp(change*5.5,0.,1.);
    float contrast = .64*lip - .5*cut + exposure*.49;
    float alpha = min(.67,abs(contrast)) * weight * smoothstep(.001,.036,abs(change));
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
    maxTracks + 16,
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
  const options = { ...webglOptions, alpha: true, antialias: true }
  const context = canvas.getContext('webgl2', options)
  if (!context) return
  const renderer = new WebGLRenderer({ ...options, context, canvas })
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  const { tracks, chips, uniforms } = snowMeshes(model, scene)
  const wrapper = document.createElement('div')
  wrapper.className = 'snow-bed'
  wrapper.ariaHidden = 'true'
  wrapper.append(canvas)
  base.after(wrapper)
  wrapper.hidden = true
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
  let view, unit, light, top, owner, wind, viewWidth, stationary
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
    viewWidth = undefined
  }
  function emit(p, depth, opacity, age = 0) {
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
      if (p.seed) {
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
      const size = width * unit * (profile.spread ?? 1)
      dummy.position.copy(hit)
      // Compacted snow sinks below the sole, with the near lip remaining
      // visible above the toe. Limit the exposed wall under a standing foot.
      if (!p.seed) dummy.position.addScaledVector(normal, depth * unit * 0.55)
      dummy.quaternion.setFromUnitVectors(up, normal)
      dummy.rotateY(p.length ? p.yaw : p.direction < 0 ? Math.PI : 0)
      dummy.scale.set(p.length || size, depth * unit * 2, size * profile.across)
      dummy.updateMatrix()
      tracks.setMatrixAt(tracks.count, dummy.matrix)
      seeds[tracks.count] = p.seed
      tracks.setColorAt(tracks.count++, color.setRGB(opacity, p.length ? 1 : 0, 0))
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
  function hide(cast) {
    if (cast && owner !== cast) return
    if (!wrapper.hidden) wrapper.hidden = true
    tracks.count = chips.count = 0
    owner = undefined
    stationary = false
    prior.clear()
  }
  function reset() {
    hide()
  }
  canvas.addEventListener('webglcontextlost', reset)
  function paint(cast, stage, supports, serial, marks) {
    const ground = stage.game.snowGround
    if (
      !ground ||
      context.isContextLost() ||
      Math.abs(ground.width - stage.mapWidth) > 0.5 ||
      Math.abs(ground.height - stage.mapHeight) > 0.5 ||
      !stage.size
    ) {
      hide(cast)
      return false
    }
    if (owner !== cast || ground !== view || ground.light !== light) {
      prior.clear()
      stationary = false
    }
    if (ground !== view) resize(ground)
    if (stage.w !== viewWidth) {
      viewWidth = stage.w
      wrapper.style.clipPath = 'inset(0px ' + Math.max(0, ground.width - viewWidth) + 'px 0px 0px)'
    }
    if (ground.light !== light) {
      light = ground.light
      uniforms.lightDir.value.fromArray(light.key).normalize()
      uniforms.snow.value.set(light.snowSeat).multiplyScalar(1.32)
      uniforms.shade.value.set(light.shade)
      uniforms.direct.value = light.keyScale
    }
    owner = cast
    const lifetime = 2.45 - light.haze * 1.35
    const settled = !marks.length || stage.time - marks.at(-1).time >= lifetime
    if (settled && unchanged(supports, serial)) return true
    stationary = settled
    wind = windAt(stage.now)
    tracks.count = chips.count = 0
    for (const mark of marks) {
      const age = stage.time - mark.time
      if (age < 0 || age >= lifetime) continue
      const fade = 1 - ease((age - 0.22) / (lifetime - 0.22))
      const weight = fade * (mark.profile.trail ? 0.36 : 0.64) * (0.42 + mark.strength)
      emit(mark, depression(mark.profile, mark.width, 0, 0, 1) * fade, weight, age)
    }
    for (const { point: p, serial: frame } of supports.values()) {
      if (frame !== serial || !p.profile) continue
      const reach = depression(p.profile, p.width, 0, 0, 1)
      const depth = depression(p.profile, p.width, p.lift, p.impact, p.opacity)
      p.sink = (p.profile.sink ?? 0) * depth
      p.depth = reach
      p.packed = true
      emit(p, depth, Math.min(1, depth / reach) * 0.79)
    }
    if (!tracks.count && !chips.count) {
      hide(cast)
      return true
    }
    tracks.instanceMatrix.needsUpdate = true
    tracks.instanceColor.needsUpdate = true
    chips.instanceMatrix.needsUpdate = true
    if (wrapper.hidden) wrapper.hidden = false
    renderer.render(scene, camera)
    return true
  }
  function dispose() {
    canvas.removeEventListener('webglcontextlost', reset)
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
  return { paint, hide, dispose, tracks, chips, project }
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
        if (!disposed && !signal.aborted) bed = drawBed(canvas, scene)
      })
      .catch((error) => {
        if (!signal.aborted) console.warn('Snow contacts use the fallback', error)
      }))
  }
  return {
    warm,
    hide: (cast) => bed?.hide(cast),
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
    get impressions() {
      return bed?.tracks.count ?? 0
    },
    get grains() {
      return bed?.chips.count ?? 0
    },
  }
}
