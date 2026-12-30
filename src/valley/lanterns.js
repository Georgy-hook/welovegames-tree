import { AdditiveBlending, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial } from 'three'
import { lampHeight } from './street.js'

export function lanterns(scene) {
  const intensity = { value: 0 }
  const material = new ShaderMaterial({
    uniforms: { intensity },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: `
      varying vec2 radius;
      void main() {
        radius = position.xy;
        vec4 eye = modelViewMatrix * instanceMatrix[3];
        eye.xyz += vec3(radius * 1.31, .31) * instanceMatrix[0].x;
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: `
      varying vec2 radius;
      uniform float intensity;
      void main() {
        float r2 = dot(radius, radius);
        float glow = .55 * exp(-21. * r2) + .24 * exp(-5. * r2);
        gl_FragColor = vec4(1., .58, .21, glow * intensity);
      }`,
  })
  const mesh = new InstancedMesh(new PlaneGeometry(2, 2), material, 4)
  const matrix = new Matrix4()
  mesh.frustumCulled = false
  scene.add(mesh)
  return {
    layout(set) {
      mesh.count = 0
      for (const { name, x, y, z, scale } of set) {
        if (name !== 'Lamp') continue
        matrix.makeScale(scale, scale, scale).setPosition(x, y + lampHeight * scale, z)
        mesh.setMatrixAt(mesh.count++, matrix)
      }
      mesh.instanceMatrix.needsUpdate = true
    },
    update({ daylight, haze, dusk }) {
      intensity.value = (1 - daylight + 0.28 * dusk) * (0.67 + 0.23 * haze)
      mesh.visible = intensity.value > 0
    },
    dispose() {
      mesh.dispose()
      mesh.geometry.dispose()
      material.dispose()
    },
  }
}
