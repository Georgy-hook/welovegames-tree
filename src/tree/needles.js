// EZ Tree chooses each shoot orientation and its attachment on the branch.
// The vertex stage lights the exposed upper needles and applies snow once per corner.
export const vertexShader = `
attribute mat4 shoot;
attribute vec4 bough;
attribute vec3 tint;
uniform float daylight;
uniform vec3 snow;
uniform vec3 shade;
varying vec3 lightColor;
varying vec2 texcoord;
void main() {
  vec4 p = shoot * vec4(position,1.);
  float r = length(p.xz);
  float reach = r * bough.w;
  float exposure = (p.y - bough.x - bough.y * r) * bough.z;
  float sun = .88 - .23 * p.x / (r+1.) + daylight;
  vec3 lit = tint * (max(.05, reach * .93 + exposure * .95) * sun);
  lightColor = mix(lit, snow, smoothstep(.63,1.02,exposure + reach * .22)) + shade;
  texcoord = uv;
  gl_Position = projectionMatrix * modelViewMatrix * p;
}`

export const fragmentShader = `
uniform sampler2D pineMap;
varying vec3 lightColor;
varying vec2 texcoord;
void main() {
  vec4 needle = texture2D(pineMap, texcoord);
  if (needle.a < .26) discard;
  gl_FragColor = vec4(lightColor * clamp(.47 + 2.45 * needle.g,.47,1.65),1.);
  #include <colorspace_fragment>
}`
