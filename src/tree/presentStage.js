import { Group, PointLight } from 'three'
import { motionAllowed } from '../motion.js'
import {
  glintKey,
  maxPresents,
  pitch,
  packages,
  presentCount,
  presentLayout,
  presentSink,
  presentSpread,
  snowLine,
} from './presentLayout.js'
import { loadPresents, posePresent, presentLight, wrapPresent } from './presentModels.js'
import { createRock } from './presentMotion.js'
import { giftLayer, giftPass, lightPaper, wrappingLight } from './presentSpill.js'

// Keep the lowest few millimetres in contact shade as the lid rocks.
// The distance is measured perpendicular to the ground, in world space.
function seatShade(mesh, lighting, coat) {
  mesh.layers.enable(giftLayer)
  const mat = mesh.material
  const compile = mat.onBeforeCompile
  const cacheKey = mat.customProgramCacheKey()
  mat.customProgramCacheKey = () => 'under-fir-' + cacheKey
  mat.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    lightPaper(shader, lighting)
    Object.assign(shader.uniforms, coat)
    // The Blender meshes have split normals at the seams. Lift by height,
    // never along a vertex normal: the braid, knot and lid stay watertight.
    // The bow shelters the middle, so the outside lip fills a little faster.
    shader.vertexShader =
      `uniform float parcelSnow, parcelLid;
       varying vec4 parcelSurface;
       varying float clearance;
      ` +
      shader.vertexShader
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
        float rise = position.y - parcelLid;
        float exposure = smoothstep(.03, .20, dot(position.xz, position.xz));
        transformed.y += parcelSnow * (.019 + .021 * exposure) * smoothstep(-.045, .0, rise);
        parcelSurface = vec4(rise, normal.y, position.xz);`,
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
      vec3 basePosition = (modelMatrix * vec4(transformed, 1.)).xyz;
      clearance = dot(basePosition.yz - vec2(${snowLine},0.),vec2(${Math.cos(pitch)},${Math.sin(pitch)}));`,
        )
    shader.fragmentShader =
      `uniform float parcelSnow;
       uniform vec3 parcelIce;
       varying vec4 parcelSurface;
       varying float clearance;
      ` +
      shader.fragmentShader
        .replace(
          '#include <lights_physical_fragment>',
          `if (parcelSnow > .0 && parcelSurface.x > -.10) {
          // A shallow dusting clings to the upward folds. Once packed, it
          // rounds over the lid bevel but leaves the printed panels clear.
          float loop = smoothstep(.025, .12, parcelSurface.x);
          float exposure = smoothstep(.013, .21, dot(parcelSurface.zw,parcelSurface.zw));
          float drift = parcelSnow * (.89 + .24 * exposure - .18 * parcelSurface.z);
          float slope = parcelSurface.y + drift * (.86 - .65 * loop);
          float band = smoothstep(-.018 - .064 * drift, -.046 * drift, parcelSurface.x);
          float cover = smoothstep(.41, 1.07, slope) * band * drift;
          cover = min(cover * (.80 + .49 * exposure - .26 * loop), 1.);
          vec3 scatter = mix(vec3(.42,.54,.69),vec3(.67,.74,.87),exposure);
          diffuseColor.rgb = mix(diffuseColor.rgb, parcelIce * scatter, cover);
          roughnessFactor = mix(roughnessFactor, .89, cover);
          metalnessFactor *= 1. - cover;
          totalEmissiveRadiance *= 1. - cover;
        }
        #include <lights_physical_fragment>`,
        )
        .replace(
          '#include <opaque_fragment>',
          `if (clearance < -.07) discard;
      outgoingLight *= mix(vec3(.29,.33,.41), vec3(1.), smoothstep(-.25, 1.65, clearance));
      #include <opaque_fragment>`,
        )
  }
}

// Match the base ring to the same snow plane as the parcels. Only the
// exposed wood below the first whorl changes. Graft points stay untouched.
export function seatTrunk(tree) {
  const wood = tree.branchesMesh.geometry.attributes.position
  const { sections, segments } = tree.options.branch
  const end = (sections[0] + 1) * (segments[0] + 1)
  for (let i = 0; i < end; i++) {
    const y = wood.getY(i)
    if (y >= 15) continue
    const base = (1 - y / 15) ** 2
    const z = wood.getZ(i) * (1 + 0.1 * base)
    wood.setXYZ(i, wood.getX(i) * (1 + 0.1 * base), y + base * (snowLine - z * Math.tan(pitch)), z)
  }
}

export function createPresentStage(scene, plant, schedule, onReady, host, renderer) {
  const lighting = wrappingLight()
  const send =
    host?.giftLight ??
    (plant && ((detail) => plant.dispatchEvent(new CustomEvent('gift-light', { detail }))))
  const glint = renderer && send ? giftPass(renderer, scene, lighting, send) : null
  let depth, key, strand, leader, rocking
  const animateHere = host?.animate ?? motionAllowed
  const group = new Group()
  group.rotation.x = pitch
  group.position.y = snowLine
  scene.add(group)
  // Snow bounces the warm light of the lowest bulbs onto the satin.
  const glow = new PointLight(0xffdfae, 0, 29, 2)
  glow.position.set(0, 0.6, 24.3)
  scene.add(glow)
  let template, current, daylight, spread, ready
  let loading = false,
    failed = false,
    disposed = false
  const row = []
  // Keep levels even while the mesh is loading. Changes to one parcel
  // update a single uniform shared by its five materials, never the GLB.
  const snow = Array.from({ length: maxPresents }, () => ({ value: 0 }))
  function cover(levels = []) {
    let changed = false
    for (let i = 0; i < snow.length; ++i) {
      const next = Number.isFinite(levels[i]) ? Math.min(1, Math.max(0, levels[i])) : 0
      if (snow[i].value === next) continue
      snow[i].value = next
      if (row[i]) changed = true
    }
    return changed
  }

  function report(value) {
    if (ready === value) return
    ready = value
    onReady(value)
  }

  // Wait until a parcel can actually be seen. A slow response must not
  // reinsert a previous owner's powder patches after switching trees.
  function request() {
    loading = true
    loadPresents()
      .then((models) => {
        if (disposed) return
        template = models
        schedule()
      })
      .catch(() => {
        if (disposed) return
        failed = true
        schedule()
      })
  }

  function release(from = 0) {
    for (const { gift, stopRock } of row.splice(from)) {
      stopRock?.()
      gift.removeFromParent()
      for (const mesh of gift.children) {
        mesh.geometry.dispose()
        mesh.material.map?.dispose()
        mesh.material.dispose()
      }
    }
  }

  function tap({ index, direction }, button) {
    const item = row[index]
    if (!item || !animateHere()) {
      if (!button) host?.releaseGift(index)
      return
    }
    if (button) button.dataset.rocking = ''
    item.stopRock = button ? () => button.removeAttribute('data-rocking') : () => host.releaseGift(index)
    item.rock.tap(performance.now(), direction)
    schedule()
  }

  function rock(event) {
    tap(event.detail, event.target)
  }

  function reset() {
    for (const item of row) item.rock.reset()
    schedule()
  }

  plant?.addEventListener('fir-present', rock)
  function clearSupports(uniforms) {
    for (const support of uniforms.parcels.value) support.setScalar(0)
    uniforms.parcelRoll.value.setScalar(0)
    uniforms.parcelSides.value.setScalar(0)
  }

  function reflect() {
    glint?.update(!daylight && !rocking && row.length && depth?.model === current ? key : null, depth)
  }

  function update(now, model, day, uniforms, palette, topper) {
    const { seed, height, treeKey } = model
    const count = presentCount(height)
    // A Three.js Vector4 starts with w=1. Clear the unused sockets even
    // before the first mesh arrives so saplings never inherit a false lid.
    if (!current) clearSupports(uniforms)
    if (!count || failed) {
      if (row.length) {
        release()
        clearSupports(uniforms)
      }
      glow.intensity = 0
      glint?.update(null)
      current = model
      report(!count)
      return false
    }
    if (!template) {
      if (!loading) request()
      report(undefined)
      return false
    }
    if (model !== current || daylight !== day || strand !== palette || leader !== topper) {
      lighting.set(model, day, palette, topper)
      strand = palette
      leader = topper
      key = glintKey(model)
    }
    const animate = animateHere()
    const supports = uniforms.parcels.value
    if (current !== model) {
      const sameOwner = current && current.seed === seed && current.treeKey === treeKey
      const next = presentSpread(model)
      if (!sameOwner || row.length !== count || spread !== next) {
        if (!sameOwner) release()
        else if (count < row.length) release(count)
        clearSupports(uniforms)
        const parcels = presentLayout(seed, count, next)
        try {
          for (const [i, spec] of parcels.entries()) {
            if (row[i]) {
              row[i].spec = spec
              row[i].gift.scale.setScalar(spec.width)
              continue
            }
            const gift = wrapPresent(template, spec, day)
            const coat = {
              parcelSnow: snow[i],
              parcelLid: { value: packages[spec.shape].lid },
              parcelIce: uniforms.snow,
            }
            gift.children.forEach((mesh) => seatShade(mesh, lighting, coat))
            gift.scale.setScalar(spec.width)
            const bow = gift.getObjectByName(spec.shape + '_Bow')
            const rock = createRock()
            if (sameOwner && animate && current.height < height) rock.tap(now, -spec.x)
            group.add(gift)
            row.push({ gift, bow, spec, rock })
          }
          report(true)
        } catch {
          release()
          failed = true
          glow.intensity = 0
          report(false)
          return false
        }
      }
      current = model
      spread = next
    }
    let moving = false,
      energy = 0
    for (const [i, item] of row.entries()) {
      const { spec, gift, bow, rock } = item
      const { shape, width, yaw, x, z, lid } = spec
      const dims = packages[shape]
      if (daylight !== day) presentLight(gift, day)
      if (!animate) rock.reset()
      const pose = rock.sample(now, yaw, dims.depth / 0.95, shape === 'Round')
      if (!pose.active && item.stopRock) {
        item.stopRock()
        item.stopRock = null
      }
      moving ||= pose.active
      energy = Math.max(energy, Math.abs(pose.angle))
      posePresent(gift, bow, spec, dims, pose)
      // Roll along the compacted floor. The front edge of the snow remains
      // still while the opposite corner and the needles on the lid lift.
      gift.position.y -= width * presentSink
      // Reach of the lifted lid in world space, including its forward tilt.
      const shift = width * (0.95 * pose.x - dims.lid * Math.sin(pose.angle))
      const rise = gift.position.y + width * dims.lid * (Math.cos(pose.angle) - 1)
      supports[i].set(
        x + shift,
        lid + rise * Math.cos(pitch),
        z * Math.cos(pitch) + (width * dims.lid + rise) * Math.sin(pitch),
        width,
      )
      const tilt = Math.tan(pose.angle) * Math.cos(pitch)
      if (i < 3) uniforms.parcelRoll.value.setComponent(i, tilt)
      else uniforms.parcelSides.value.setComponent(i - 3, tilt)
    }
    glow.intensity = (day ? 96 : 88) + energy * 405
    daylight = day
    rocking = moving
    reflect()
    return moving
  }
  return {
    group,
    cover,
    prepare(model) {
      if (!row.length && !failed && presentCount(model.height)) report(undefined)
    },
    update,
    surface(sample) {
      depth = sample
      reflect()
    },
    reset,
    tap,
    dispose() {
      disposed = true
      glint?.dispose()
      plant?.removeEventListener('fir-present', rock)
      release()
      glow.removeFromParent()
      group.removeFromParent()
    },
  }
}
