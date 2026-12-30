import { BackSide, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three'

// Only the view rotation matters at this distance. Draw last among opaque
// meshes so early depth testing can skip the ground, houses and mountains.
const vertexShader = /* glsl */ `
  varying vec3 ray;
  void main() {
    ray = position;
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * ray, 1.);
    gl_Position = clip.xyww;
  }
`

const fragmentShader = /* glsl */ `
  varying vec3 ray;
  uniform vec3 horizon, sun, moon;
  uniform float day, dusk, haze, cover, drift;

  // Directional density field shared by the high cirrus and the aurora.
  vec3 hash(vec2 p) {
    vec3 n = fract(p.xyx * vec3(.1031, .1030, .0973));
    n += dot(n, n.yzx + 33.33);
    return fract((n.xxy + n.yxx) * n.zyx);
  }
  float density(vec2 p) {
    vec2 g = floor(p);
    vec2 f = fract(p);
    f *= f * (3. - 2. * f);
    return mix(mix(hash(g).x, hash(g + vec2(1.,0.)).x, f.x),
               mix(hash(g + vec2(0.,1.)).x,hash(g + 1.).x, f.x), f.y);
  }

  float cloud(vec2 p) {
    // Stretch along the high-altitude wind. Fine, wind-sheared ice
    // filaments pass in front of the light, casting a soft silver edge.
    vec2 q = vec2(p.x, p.y + .024 * sin(10. * p.x) + .075 * p.x);
    q *= vec2(5., 19.);
    float a = density(q);
    q.y += .5 * density(vec2(q.x*1.7,q.y));
    vec2 shear = vec2(a * 1.7, a * .7);
    return .52*a + .31*density(q*2.15 + shear) + .17*density(q*6.22 + 4.*shear);
  }

  vec3 aurora(vec2 p) {
    float x = p.x + drift * .2;
    float fold = density(vec2(x * 13., .82));
    float low = .117 + .039*sin(x*6.7+.85) + .027*sin(x*12.2+1.3) + .032*fold;
    float altitude = p.y - low;
    float rayHeight = smoothstep(-.008,.003,altitude) * exp2(-max(0.,altitude)*29.);
    float veil = exp2(-abs(altitude+.028+.028*fold)*63.);
    float ribbons = mix(.44, 1., density(vec2(x*214.+altitude*18., .4)));
    float ridge = exp2(-abs(altitude) * 148.);
    vec3 light = mix(vec3(.001,.61,.41), vec3(.26,.018,.745),smoothstep(.0,.072,altitude));
    return (light * (rayHeight * ribbons + .15 * ridge) + vec3(.016,.049,.11)*veil)*(.18 + fold*.72) * (1.-.72*smoothstep(.15,.43,x));
  }

  float stars(vec2 p, float footprint) {
    vec2 cell = floor(p);
    vec3 star = hash(cell);
    vec2 delta = fract(p) - (.19+.62*star.xy);
    float power = star.z*star.z;
    float w = clamp(footprint*.41, .011, .10);
    // Filter unresolved stars so resizing the view doesn't make them pop.
    float radius = .008 + .032 * pow(power, 5.);
    float spread = max(w,radius);
    float r2 = dot(delta,delta);
    float core = exp2(-r2/(spread*spread)) * (radius/spread);
    float halo = exp2(-r2*52.) * smoothstep(.83,1.,power);
    vec2 flare = exp2(-delta*delta/(.40*spread*spread));
    return (3.2*core+.21*halo+.68*halo*(flare.x+flare.y))*power;
  }

  vec4 crescent(vec3 view, float separation, float edge) {
    // Sphere normal inferred at the intersection of this ray with the
    // lunar disc. The unlit part retains only cool, faint earthshine.
    vec3 east = normalize(cross(moon,vec3(0.,1.,0.)));
    vec3 up = cross(east,moon);
    vec2 pos = vec2(dot(view,east),dot(view,up)) / .024;
    vec3 n = vec3(pos, sqrt(max(0.,1. - dot(pos,pos))));
    float exposure = smoothstep(-.04,.04,dot(n,vec3(.764,-.394,-.511)));
    float disk = 1. - smoothstep(.024-edge,.024+edge,separation);
    // The forward-scattered halo is in front of the Moon too.
    vec3 shade = vec3(.185,.174,.275) + .11 * (1.-n.z);
    return vec4(mix(shade,vec3(1.7,1.23,.73),exposure),disk);
  }

  void main() {
    vec3 v = normalize(ray);
    float edge = max(.00015,.5*length(fwidth(v)));
    float h = v.y;
    if (h <= 0.) {
      gl_FragColor = vec4(horizon,1.);
    } else {
      vec2 sky = vec2(atan(v.x,-v.z),h);
      float solar = length(v-sun);
      float lunar = length(v-moon);
      float solarPower = smoothstep(-.075,.045,sun.y);
      float lunarPower = smoothstep(.005,.048,moon.y) * (1.-day);
      float twilight = dusk * (1. - smoothstep(.018,.28,h));
      float night = (1.-day) * (1.-.94*dusk);

      // Optical depth increases towards the skyline. Colour the shorter
      // wavelengths in the upper sky; warm the low, sun-facing aerosol.
      vec3 zenith = mix(vec3(.0015,.0029,.062),vec3(.014,.205,.583),day);
      zenith = mix(zenith, vec3(.069,.057,.243), dusk);
      vec3 attenuation = exp2(-mix(vec3(39.,35.,21.),vec3(19.,15.,12.),day)*h);
      vec3 light = mix(zenith,horizon,attenuation);
      light += vec3(.006,.026,.097) * exp2(-abs(h-.076)*17.) * night;
      light += mix(vec3(.77,.21,.103),vec3(.88,.16,.068),.5-drift) * twilight * (.48+.52*exp2(-2.2*solar));

      vec2 air = vec2(sky.x + drift, sky.y);
      float ice = cloud(air);
      float vapour = smoothstep(.69-cover,.92-cover,ice);
      float clear = 1.-haze*.94;
      float transmission = 1.-smoothstep(.21,.76,haze);
      float sunVeil = .00135/(.00135+solar*solar);
      float moonVeil = .00135/(.00135+lunar*lunar);
      vec3 warmth = mix(vec3(1.,.89,.52),vec3(1.,.42,.09),dusk);
      if (night > .006) {
        // The slow apparent shift of the star field is periodic at midnight.
        vec2 constellation = sky - vec2(.23*drift,0.);
        float points = stars(constellation*37.,74.*edge);
        light += night*(aurora(sky)*clear*(1.-dusk) + vec3(.72,.86,1.)*points*clear*clear);
      }
      // Single forward-scattering lobe with shafts from breaks in the
      // illuminated layer. Use direction off-axis, never screen-space UV.
      if (solarPower > .0) {
        vec2 beam = (v.xy-sun.xy) / max(.002,solar);
        float scatter = .14*density(beam*12.+drift) + .038*density(beam*37.);
        float shafts = transmission * scatter * exp2(-solar*10.) * smoothstep(.015,.044,solar);
        light += solarPower * warmth * (sunVeil*.82 + .148*exp2(-solar*4.) + shafts);
      }
      light += lunarPower * vec3(.32,.276,.335) * moonVeil;
      light += transmission * solarPower * vec3(1.9,1.53,.94) * (1. - smoothstep(.015-edge,.015+edge,solar));
      if (lunarPower > 0. && lunar < .024+edge) {
        vec4 surface = crescent(v,lunar,edge);
        light = mix(light,surface.rgb,surface.a*transmission*lunarPower);
      }
      vec3 silver = mix(vec3(.009,.022,.109),vec3(.94,.97,1.),day);
      silver = mix(silver,vec3(.95,.33,.23),dusk);
      silver += solarPower * warmth * sunVeil * .76 + lunarPower * moonVeil * .32;
      silver *= 1. - .23 * vapour;
      light = mix(light,silver,vapour*.73);
      light = mix(light,horizon*(.86+.15*ice),haze*haze*.9);
      light = mix(horizon,light,smoothstep(.0,.047,h));
      gl_FragColor = vec4(light,1.);
    }
    #include <colorspace_fragment>
  }
`

// A low winter arc framed to the right of the fir, even in portrait.
// Positions are directions on the sky dome. The sun sets before the moon
// rises; the two centres never snap between the endpoints of the slider.
function direction(target, aspect, arc, x) {
  const horizontal = 0.788 * aspect * x
  const elevation = 0.149 * arc + 0.002
  return target.set(horizontal, elevation, -1).normalize()
}

const coverage = { clear: 0.065, snow: 0.181, blizzard: 0.375, fog: 0.26 }
export function createSky() {
  const uniforms = {
    horizon: { value: new Vector3() },
    sun: { value: new Vector3() },
    moon: { value: new Vector3() },
    day: { value: 0 },
    dusk: { value: 0 },
    haze: { value: 0 },
    cover: { value: 0 },
    drift: { value: 0 },
  }
  const geometry = new SphereGeometry(1, 24, 12)
  const material = new ShaderMaterial({
    name: 'Alpine atmosphere',
    vertexShader,
    fragmentShader,
    uniforms,
    side: BackSide,
    depthWrite: false,
    toneMapped: false,
  })
  const mesh = new Mesh(geometry, material)
  mesh.name = 'Winter sky'
  mesh.frustumCulled = false
  mesh.renderOrder = 1000
  return {
    mesh,
    update({ minute, daylight, dusk, weather, haze, horizon }, aspect) {
      const theta = (minute * Math.PI) / 720
      const latitude = Math.cos(theta)
      const passage = Math.sin(theta)
      direction(uniforms.sun.value, aspect, -latitude, 0.259 - 0.073 * passage)
      direction(uniforms.moon.value, aspect, latitude, 0.259 + 0.073 * passage)
      uniforms.horizon.value.fromArray(horizon)
      uniforms.day.value = daylight
      uniforms.dusk.value = dusk
      uniforms.cover.value = Object.hasOwn(coverage, weather) ? coverage[weather] : coverage.snow
      uniforms.haze.value = haze
      uniforms.drift.value = 0.32 * passage
    },
    dispose() {
      material.dispose()
      geometry.dispose()
    },
  }
}
