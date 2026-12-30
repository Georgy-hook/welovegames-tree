import { Color, DirectionalLight, HemisphereLight, Vector3 } from 'three'
import { fieldLight } from '../fieldLight.js'
import { stormDensity } from '../valley/air.js'

// Keep the same two sources for the rigid costumes and for the rider's
// physical materials. All shader values are linear, including snow bounce.
function rig(day) {
  const light = fieldLight(day)
  const key = new Vector3(...light.key).normalize()
  const fill = new Vector3(...light.fill).normalize()
  const half = fill
    .clone()
    .add(new Vector3(0, 0, 1))
    .normalize()
  const uniforms = {
    keyDir: { value: key },
    lampDir: { value: fill },
    gleamDir: { value: half },
    keyTint: { value: new Color(light.keyColor).multiplyScalar(day ? 1.06 : 1.36) },
    lampTint: { value: new Color(light.fillColor).multiplyScalar(day ? 0.81 : 0.51) },
    skyTint: { value: new Color(light.sky).multiplyScalar(day ? 0.6 : 0.68) },
    snowTint: { value: new Color(light.bounce).multiplyScalar(day ? 0.55 : 0.63) },
  }
  return { light, uniforms }
}

const sun = rig(true)
const moon = rig(false)

// Bind only after graphicsStage has cloned each material. The next actor may
// already be preparing on another canvas. Never relight a shared template.
export function actorLight(scene, rider) {
  let sky, key, fill
  if (rider) {
    sky = new HemisphereLight()
    key = new DirectionalLight()
    fill = new DirectionalLight()
    scene.add(sky, key, fill)
  }
  const shade = { value: 0 }
  const mist = { value: 0 }
  const snowAir = { value: new Color() }
  const lamp = new Vector3()
  const color = new Color(0)
  const half = new Vector3()
  const eye = new Vector3(0, 0, 1)
  const glint = new Vector3()
  const spill = { spillTint: { value: color }, spillDir: { value: lamp }, spillHalf: { value: half } }
  let previous
  return (day, facing, shelter = 0, incident, distance = 0) => {
    const current = day ? sun : moon
    const { uniforms, light } = current
    if (previous !== current) {
      if (rider) {
        sky.color.set(light.sky)
        sky.groundColor.set(light.bounce)
        sky.intensity = day ? 1.74 : 2.12
        key.color.set(light.keyColor)
        key.intensity = day ? 3.9 : 4.5
        fill.intensity = day ? 3.2 : 2.66
      } else {
        scene.traverse((part) => {
          if (part.isMesh)
            Object.assign(part.material.uniforms, uniforms, spill, { shelter: shade, mist, snowAir })
        })
      }
    }
    const energy = !day && incident ? Math.max(incident.r, incident.g, incident.b) : 0
    if (energy) {
      // The window, tree and lamps have already been summed in world space.
      // Keep just the dominant direction and the combined linear irradiance.
      lamp.set(incident.side, 0.34, 0.57).normalize()
      half.copy(lamp).add(eye).normalize()
      color.setRGB(incident.r, incident.g, incident.b)
    } else color.setRGB(0, 0, 0)

    if (rider) {
      // Reuse the rider's existing softbox for the cloud and skinned
      // clothes. Avoid compiling a second PBR variant at the first light.
      key.position.copy(uniforms.keyDir.value)
      fill.position.copy(uniforms.lampDir.value)
      fill.color.set(light.fillColor)
      if (!day) {
        fill.color.multiplyScalar(0.79).add(color)
        fill.position.lerp(lamp, (1.35 * energy) / (0.65 + energy)).normalize()
      }
      // The physical lights live in the mirrored rig. The costume shader
      // works directly in camera space and doesn't need this reversal.
      key.position.x *= facing
      fill.position.x *= facing
    }
    previous = current
    shade.value = shelter
    // Only the walk out of the village crosses the distant fog bank.
    mist.value = 0
    if (distance > 0) {
      const weather = fieldLight(day)
      if (weather.air != null) {
        snowAir.value.setHex(weather.air)
        mist.value = distance * stormDensity(weather.haze)
      }
    }
    return energy
      ? glint.copy(uniforms.gleamDir.value).lerp(half, energy).normalize()
      : uniforms.gleamDir.value
  }
}
