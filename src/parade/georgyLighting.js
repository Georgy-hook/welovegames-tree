// The warm key and snow bounce both brighten the cloth. Use the same ink
// black in all three flights with a slightly lighter thread and a darker rib.
// Keep the small cool highlight on the shoulder folds, clear of the pocket.
const fabric = new Map([
  ['Hoodie  /  ink black heavyweight cotton', 0x121619],
  ['Hoodie  /  cuffs', 0x0d1011],
  ['Hoodie  /  stitching', 0x181c1e],
])

export function dressGeorgy(scene) {
  scene.traverse(({ material }) => {
    if (!material?.isMeshPhysicalMaterial || !fabric.has(material.name)) return
    material.color.set(fabric.get(material.name))
    if (material.name.endsWith('cotton')) {
      material.roughness = 0.62
      material.specularIntensity = 0.33
      material.specularColor.set(0xcce0ff)
    }
  })
}
