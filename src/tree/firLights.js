import { DirectionalLight, HemisphereLight } from 'three'
import { fieldLight } from '../fieldLight.js'
import { pitch } from './presentLayout.js'

// Model-space Y is vertical on the screen. Snow falls away by tan(pitch)
// for each unit towards the viewer. Compensate for it so the same post
// produces the same shadow here, on the cabinets and on the visitor path.
export function sunVector({ castX, castY }) {
  return [-castX, 1 + castY, -castY / Math.tan(pitch)]
}

// Use the very same lights for the glass studio and the real hooks.
export function firLights(scene) {
  const key = new DirectionalLight()
  const fill = new DirectionalLight()
  const sky = new HemisphereLight()
  key.target.position.y = 40
  scene.add(key, key.target, fill, sky)
  let current
  function set(day) {
    const source = fieldLight(day)
    if (source === current) return
    current = source
    key.position.fromArray(sunVector(source)).normalize().multiplyScalar(118).add(key.target.position)
    key.color.setHex(source.keyColor)
    key.intensity = day ? 4.25 : 3.65
    fill.position.fromArray(source.fill)
    fill.color.setHex(source.fillColor)
    fill.intensity = day ? 2.45 : 2.05
    sky.color.setHex(source.sky)
    sky.groundColor.setHex(source.bounce)
    sky.intensity = day ? 1.53 : 1.62
    key.shadow.intensity = day ? 0.79 : 0.67
    key.shadow.radius = day ? 2.1 : 3.1
  }
  return { key, set }
}
