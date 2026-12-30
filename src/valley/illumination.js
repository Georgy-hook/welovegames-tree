import { Color, DirectionalLight, HemisphereLight, MeshLambertMaterial, Vector3, Vector4 } from 'three'
import { linear } from './solar.js'

const capacity = 24
const injection = /*glsl*/ `
  attribute vec2 finish;
  uniform vec4 lightsInSnow[${capacity}];
  uniform int litWindows;
  varying vec2 coat;
  varying float lamp;
  varying vec3 streetPosition;
  void joinStreet(vec3 p,vec3 n) {
    streetPosition=p;
    coat=finish;
    lamp=0.;
    // Inverse-square falloff for nearby lights only. A window on one
    // side of a house cannot illuminate the back of the same wall.
    if(p.z > -41.0 && p.y < 6.5) {
      for(int i=0;i<${capacity};i++){
        if(i>=litWindows) break;
        vec4 bulb=lightsInSnow[i];
        vec3 ray=bulb.xyz-p;
        float d2=dot(ray,ray);
        float power=bulb.w;
        if(d2 < power * 6.25) {
          float weight=max(0.,dot(n,ray)*inversesqrt(max(d2,.001)));
          float level=1.-d2/(power*6.25);
          lamp+=level*level*(.11+weight)*power/(d2+.16);
        }
      }
    }
  }`

const air = /*glsl*/ `
  varying vec2 coat;
  varying vec3 streetPosition;
  varying float lamp;
  uniform vec3 aerial;
  uniform vec3 sunTint;
  uniform vec3 keyDirection;
  uniform float warmLights;
  uniform float dayFraction;
  uniform float mist;

  vec3 airlight(vec3 light, vec3 base, vec3 normal){
    float depth=max(0.,-streetPosition.z);
    vec3 worldNormal=(vec4(normal,0.) * viewMatrix).xyz;
    vec3 eye=normalize(cameraPosition-streetPosition);
    float facing=clamp(dot(worldNormal,eye),0.,1.);
    float distanceFog=smoothstep(8.,74.,depth);
    float nearFog=smoothstep(5.,30.,depth);
    float cloud = mix(.19,.97,mist*mist);
    float snow=step(.49,base.b)*smoothstep(.42,.79,base.r);
    float altitude=smoothstep(.03,3.,streetPosition.y);
    // Warm glass, reflected light on lintels, low fog hugging the road.
    vec3 bounced = base * vec3(1.,.458,.155) * min(1.34,lamp*.66);
    light+=warmLights*bounced;
    light+=dayFraction*base*vec3(.205,.138,.073)*altitude*(1.-snow);
    light=mix(light,base*vec3(1.28,1.09,1.)*(.82+warmLights*1.14),coat.x);
    float edge=pow(1.-facing,3.);
    float sheen=clamp(dot(worldNormal,normalize(keyDirection+eye)),0.,1.);
    float glint=pow(sheen,52.)+.24*pow(sheen,11.);
    vec3 reflection=mix(vec3(.58,.72,1.),sunTint,dayFraction);
    light+=coat.y*(reflection*(edge*.14+glint*.81)*(1.-mist*.68)+base*.15);
    light+=altitude*snow*(reflection*(.105*edge+.116*glint)+vec3(.024,.038,.075));
    float airAmount = (distanceFog*.83+nearFog*.21)*cloud;
    airAmount+=nearFog*(1.-altitude)*(.018+.35*mist);
    airAmount+=smoothstep(8.,25.,depth)*mist*mist*.53;
    airAmount*=1.-coat.x*.25;
    // Snow shaded by low banks picks up a cool bounce. Keep the warm
    // tint of the setting sun on the ridges above that shadow.
    float valleyFloor = (1.-smoothstep(.0,.21,streetPosition.y))*snow;
    float shadowFromBank=smoothstep(.22,.62,abs(streetPosition.x)/max(.2,depth))*(1.-smoothstep(8.,16.,depth));
    light = mix(light,light*mix(vec3(.48,.62,.94),vec3(.62,.75,1.),dayFraction),.82*valleyFloor*shadowFromBank);
    light *= mix(vec3(1.),vec3(.94,.91,1.),valleyFloor*(1.-altitude));
    float drift=clamp(dot(worldNormal.xz,vec2(.73,-.84))*1.6,-.085,.085);
    light *= 1. + valleyFloor * drift;
    light=mix(light,aerial,clamp(airAmount,0.,.97));
    return light;
  }`
export function illumination(scene) {
  const key = new DirectionalLight()
  const rim = new DirectionalLight()
  const sky = new HemisphereLight()
  const uniforms = {
    lightsInSnow: { value: Array.from({ length: capacity }, () => new Vector4()) },
    litWindows: { value: 0 },
    aerial: { value: new Color() },
    sunTint: { value: new Color() },
    keyDirection: { value: new Vector3() },
    dayFraction: { value: 0 },
    warmLights: { value: 0 },
    mist: { value: 0 },
  }
  const material = new MeshLambertMaterial({ vertexColors: true })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader =
      injection +
      '\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
   vec4 valleyPoint=vec4(transformed,1.);
   #ifdef USE_INSTANCING
     valleyPoint=instanceMatrix*valleyPoint;
   #endif
   joinStreet((modelMatrix*valleyPoint).xyz, inverseTransformDirection(normalize(transformedNormal),viewMatrix));`,
      )
    shader.fragmentShader =
      air +
      '\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `outgoingLight=airlight(outgoingLight,diffuseColor.rgb,normal);
   #include <opaque_fragment>`,
      )
  }
  key.castShadow = true
  key.shadow.mapSize.set(1536, 1536)
  key.shadow.radius = 2
  key.shadow.bias = -0.00022
  key.shadow.normalBias = 0.018
  key.shadow.camera.near = 0.25
  key.shadow.camera.far = 104
  key.target.position.set(0, 0, -21)
  rim.position.set(-5, 1.3, 3)
  scene.add(key, key.target, rim, sky)
  return {
    material,
    layout(aspect, lamps) {
      const cam = key.shadow.camera
      cam.top = 25
      cam.bottom = -25
      cam.right = Math.min(41, Math.max(14, aspect * 14))
      cam.left = -cam.right
      cam.updateProjectionMatrix()
      const selected = lamps
        .slice()
        .sort((a, b) => a[2] - b[2])
        .filter((l) => l[2] > -37)
        .slice(-capacity)
      uniforms.litWindows.value = selected.length
      selected.forEach((lamp, i) => uniforms.lightsInSnow.value[i].fromArray(lamp))
    },
    update({ light, daylight, dusk, haze, horizon }) {
      const storm = 1 - light.keyScale
      key.position.fromArray(light.key).multiplyScalar(36).add(key.target.position)
      key.color.setHex(light.keyColor)
      key.intensity = (1.13 + daylight * 1.35) * light.keyScale
      key.shadow.intensity = (0.8 + 0.1 * daylight) * light.keyScale
      rim.color.setHex(0x6187ff).lerp(new Color(0xffefd7), daylight).lerp(new Color(0xffa471), dusk)
      rim.intensity = 0.65 + 0.135 * daylight
      sky.color
        .setHex(0x5d7acf)
        .lerp(new Color(0xb4cdff), daylight)
        .lerp(new Color(0xffc7ba), dusk * 0.68)
      sky.groundColor
        .setHex(0x7480d1)
        .lerp(new Color(0x90a7d6), daylight)
        .lerp(new Color(0xce8dba), dusk * 0.55)
      sky.intensity = 1.09 + 0.35 * daylight + 0.57 * storm
      uniforms.aerial.value.fromArray(horizon)
      uniforms.sunTint.value.fromArray(linear(light.keyColor))
      uniforms.keyDirection.value.fromArray(light.key).normalize()
      uniforms.dayFraction.value = daylight

      uniforms.warmLights.value = 1 - 0.91 * daylight + dusk * 0.28
      uniforms.mist.value = haze
    },
    dispose() {
      key.shadow.dispose()
      material.dispose()
    },
  }
}
