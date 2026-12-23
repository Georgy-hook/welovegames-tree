// Measured from the bind pose in public/parade/georgy.glb. The geometry
// test compares these with Three's precise bounds after any asset update.
export const georgyHeight = 187.3748230401206
export const georgySoleY = 0.06143689528107643

// Each skinned part already has a sphere from its glTF accessor. Allow
// another half body length for the reach of the toast and the bank of
// the rider. The whole figure stays inside the same dedicated camera.
// Seed the template once so Three needn't skin every vertex on each
// clone's first frame just to decide whether to draw that part.
export function prepareGeorgyBounds(scene) {
  scene.traverse((part) => {
    if (!part.isSkinnedMesh || !part.geometry.boundingSphere) return
    part.boundingSphere = part.geometry.boundingSphere.clone()
    part.boundingSphere.radius += georgyHeight / 2
  })
}
