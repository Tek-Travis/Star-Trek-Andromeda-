/**
 * Procedural Solar System Visuals (Graphics Beauty Pass)
 *
 * Pure GLSL + Three.js builders driven deterministically by each system/body seed.
 * Zero external textures or network assets.
 *
 * All shaders evaluate in linear space and include <tonemapping_fragment> +
 * <colorspace_fragment> so they share ACESFilmicToneMapping, SRGBColorSpace, and
 * UnrealBloomPass identically with the galaxy renderer and post-processing.
 */

import * as THREE from 'three';
import { orbitSpeed } from './solarSystemGenerator.js';
import { getQualityPresetConfig } from './proceduralVisualSettings.js';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Maps blackbody Kelvin temperature (2400K..22000K) to linear THREE.Color.
 * Uses Tanner Helland / Planckian approximation converted into Three linear space.
 */
export function kelvinToColor(kelvin) {
  const temp = clamp(kelvin, 1800, 28000) / 100;
  let r, g, b;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(Math.max(1, temp)) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  return new THREE.Color().setRGB(
    clamp(r / 255, 0, 1),
    clamp(g / 255, 0, 1),
    clamp(b / 255, 0, 1),
    THREE.SRGBColorSpace
  );
}

const STAR_TEMP_RANGES = Object.freeze({
  'red-dwarf': [2950, 3550],
  'orange': [4050, 4950],
  'yellow': [5450, 6100],
  'white': [7300, 9400],
  'blue-giant': [12500, 21000],
  'red-giant': [3150, 3850]
});

export function seededStarTemperature(star, seed = 1) {
  const random = rng((seed ^ 0x4b1d9c3f) >>> 0);
  const range = STAR_TEMP_RANGES[star?.type] || [5200, 6200];
  return Math.round(mix(range[0], range[1], random()));
}

/* ============================================================================
 * Shared GLSL Noise Library (3D Simplex, fBm, Ridged Multifractal, Worley 3D)
 * ========================================================================== */

const GLSL_NOISE = /* glsl */ `
vec4 _mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 _mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 _permute(vec4 x) { return _mod289(((x * 34.0) + 1.0) * x); }
vec4 _taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = _mod289(i);
  vec4 p = _permute(_permute(_permute(
    i.z + vec4(0.0, i1.z, i2.z, 1.0))
    + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = _taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}

float fbm(vec3 p, int octaves) {
  float val = 0.0;
  float amp = 0.5;
  float freq = 1.0;
  float norm = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= octaves) break;
    val += amp * (0.5 + 0.5 * snoise(p * freq));
    norm += amp;
    freq *= 2.06;
    amp *= 0.5;
  }
  return val / max(norm, 0.0001);
}

float ridgedFbm(vec3 p, int octaves) {
  float val = 0.0;
  float amp = 0.5;
  float freq = 1.0;
  float weight = 1.0;
  float norm = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= octaves) break;
    float signal = 1.0 - abs(snoise(p * freq));
    signal *= signal * weight;
    weight = clamp(signal * 1.8, 0.0, 1.0);
    val += signal * amp;
    norm += amp;
    freq *= 2.12;
    amp *= 0.5;
  }
  return val / max(norm, 0.0001);
}

vec3 hash33(vec3 p) {
  p = vec3(
    dot(p, vec3(127.1, 311.7, 74.7)),
    dot(p, vec3(269.5, 183.3, 246.1)),
    dot(p, vec3(113.5, 271.9, 124.6))
  );
  return fract(sin(p) * 43758.5453123);
}

float worleyF1(vec3 p) {
  vec3 n = floor(p);
  vec3 f = fract(p);
  float md = 4.0;
  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 o = hash33(n + g);
        vec3 r = g + o - f;
        md = min(md, dot(r, r));
      }
    }
  }
  return sqrt(md);
}
`;

/* ============================================================================
 * 1. Procedural Star (Temperature Color, Granulation, Sunspots, Corona, Flare)
 * ========================================================================== */

const STAR_VERT = /* glsl */ `
varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  vLocalDir = normalize(position);
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const STAR_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSeedOffset;
uniform vec3 uStarColor;
uniform vec3 uHotColor;
uniform vec3 uCoolColor;
uniform int uOctaves;
uniform float uSpotThreshold;
uniform float uRadiance;

varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

${GLSL_NOISE}

void main() {
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float ndotv = clamp(dot(normalize(vWorldNormal), viewDir), 0.0, 1.0);

  vec3 p = vLocalDir * 4.5 + uSeedOffset;
  vec3 warp = vec3(
    snoise(p * 1.1 + vec3(0.0, uTime * 0.04, 0.0)),
    snoise(p * 1.1 + vec3(5.2, -uTime * 0.03, 1.7)),
    snoise(p * 1.1 + vec3(2.4, 3.1, uTime * 0.035))
  );
  float gran = fbm(p * 2.2 + warp * 0.7 + vec3(uTime * 0.025), uOctaves);
  float flareCells = ridgedFbm(p * 1.35 - warp * 0.45 - vec3(uTime * 0.018), min(uOctaves, 4));
  float spotNoise = fbm(vLocalDir * 2.4 + uSeedOffset * 0.7 + vec3(uTime * 0.004), 3);

  float sunspot = smoothstep(uSpotThreshold - 0.08, uSpotThreshold + 0.05, spotNoise);
  float plasma = clamp(gran * 0.65 + flareCells * 0.48, 0.0, 1.2);

  vec3 surface = mix(uCoolColor, uStarColor, smoothstep(0.18, 0.58, plasma));
  surface = mix(surface, uHotColor, smoothstep(0.62, 1.08, plasma));
  surface = mix(uCoolColor * 0.16, surface, sunspot);

  float limbDark = pow(ndotv, 0.42);
  float limbRim = pow(1.0 - ndotv, 2.8);
  vec3 finalColor = surface * mix(0.68, 1.15, limbDark) * uRadiance + uHotColor * limbRim * (0.45 * uRadiance);

  gl_FragColor = vec4(finalColor, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const CORONA_SHELL = 9.0;

const CORONA_VERT = /* glsl */ `
varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vCenter;
varying float vShellR;

void main() {
  vLocalDir = normalize(position);
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  vCenter = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vShellR = length(modelMatrix[0].xyz);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const CORONA_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSeedOffset;
uniform vec3 uCoronaColor;
uniform vec3 uHotColor;
uniform float uIntensity;
uniform float uShell;

varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying vec3 vCenter;
varying float vShellR;

${GLSL_NOISE}

void main() {
  float R = uShell;
  float starR = vShellR / R;
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWorldPos - ro);
  vec3 oc = (vCenter - ro) / starR;
  float tc = dot(oc, rd);
  float b = max(sqrt(max(dot(oc, oc) - tc * tc, 0.0)), 1.0);
  float h = sqrt(max(R * R - b * b, 0.0));
  float s0 = max(-tc, -h);
  // Fraction of the full chord that lies in front of the camera.
  float seg = max(0.5 * (h / R - s0 / sqrt(b * b + s0 * s0)), 0.0);

  float halo = 0.8 * seg / (b * b);
  float inner = exp(-(b - 1.0) * 5.0) * seg;
  float fade = 1.0 - smoothstep(0.55 * R, R, b);
  float falloff = (halo + 0.9 * inner) * fade;

  vec3 q = vLocalDir * 3.4 + uSeedOffset + vec3(uTime * 0.05, -uTime * 0.03, uTime * 0.04);
  float wisps = fbm(q, 3);
  float k = falloff * mix(0.7, 1.25, wisps) * uIntensity;

  vec3 col = mix(uCoronaColor, uHotColor, clamp(inner + 0.25, 0.0, 1.0));
  gl_FragColor = vec4(col * k, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function buildLensFlareTextures(createCanvas) {
  const mk = (w, h, draw) => {
    const c = createCanvas();
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    draw(ctx, w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const streak = mk(256, 64, (ctx, w, h) => {
    ctx.translate(w / 2, h / 2);
    ctx.scale(1, h / w);
    const r = w / 2;
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.12, 'rgba(255,255,255,0.55)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.14)');
    grad.addColorStop(0.7, 'rgba(255,255,255,0.03)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(-r, -r, w, w);
  });

  const ring = mk(128, 128, (ctx, w, h) => {
    const cx = w / 2;
    const grad = ctx.createRadialGradient(cx, cx, cx * 0.35, cx, cx, cx);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.62, 'rgba(255,255,255,0.16)');
    grad.addColorStop(0.8, 'rgba(255,255,255,0.42)');
    grad.addColorStop(0.92, 'rgba(255,255,255,0.08)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  });

  return { streak, ring };
}

export function buildProceduralStar({
  star,
  seed = 1,
  quality = 'high',
  lensFlare = true,
  glowTexture,
  createCanvas = () => document.createElement('canvas')
}) {
  const preset = getQualityPresetConfig(quality);
  const random = rng((seed ^ 0xa3c59ac3) >>> 0);
  const kelvin = seededStarTemperature(star, seed);

  const blackbody = kelvinToColor(kelvin);
  const baseHex = new THREE.Color(star.color);
  const starColor = baseHex.clone().lerp(blackbody, 0.58);
  const hotColor = starColor.clone().lerp(new THREE.Color(0xffffff), 0.62);
  const coolColor = starColor.clone().multiplyScalar(0.45);
  const seedOffset = new THREE.Vector3(random() * 40 - 20, random() * 40 - 20, random() * 40 - 20);

  const group = new THREE.Group();
  group.name = 'Star';

  const sphereGeom = new THREE.SphereGeometry(1, preset.starSegW, preset.starSegH);
  const starMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSeedOffset: { value: seedOffset },
      uStarColor: { value: starColor },
      uHotColor: { value: hotColor },
      uCoolColor: { value: coolColor },
      uOctaves: { value: Math.min(5, preset.octaves) },
      uSpotThreshold: { value: star.type === 'blue-giant' ? 0.24 : 0.31 },
      uRadiance: { value: clamp(1.25 + star.luminosity * 0.2, 1.2, 1.95) }
    },
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG
  });

  const body = new THREE.Mesh(sphereGeom, starMat);
  body.scale.setScalar(star.radius);
  group.add(body);

  // Inner turbulent Fresnel corona shell (Medium/High) or crisp sprite glow
  let coronaMat = null;
  if (quality !== 'low') {
    coronaMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSeedOffset: { value: seedOffset.clone().multiplyScalar(1.3) },
        uCoronaColor: { value: starColor },
        uHotColor: { value: hotColor },
        uIntensity: { value: clamp(0.85 + star.luminosity * 0.15, 0.75, 1.3) },
        uShell: { value: CORONA_SHELL }
      },
      vertexShader: CORONA_VERT,
      fragmentShader: CORONA_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.BackSide
    });
    const coronaShell = new THREE.Mesh(sphereGeom, coronaMat);
    coronaShell.scale.setScalar(star.radius * CORONA_SHELL);
    coronaShell.raycast = () => {};
    coronaShell.renderOrder = 2;
    group.add(coronaShell);
  }

  // Far-distance radial corona glow sprite
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture,
    color: starColor.clone().multiplyScalar(1.15),
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false
  }));
  glow.scale.setScalar(star.radius * 6.8);
  glow.raycast = () => {};
  if (!coronaMat) group.add(glow); // sprite only on Low; Medium/High use the analytic corona

  // Star illumination light (decay 0 illuminates entire solar system & ship)
  const lightColor = starColor.clone().lerp(new THREE.Color(0xffffff), 0.25);
  const light = new THREE.PointLight(lightColor, 5.4 * star.luminosity, 0, 0);
  group.add(light);

  // Optional Optical Lens Flare (streak + iris ghosts along star->camera center)
  let flareGroup = null;
  let flareTextures = null;
  let flareNodes = [];
  const _ndc = new THREE.Vector3();
  const _camFwd = new THREE.Vector3();
  const _camRight = new THREE.Vector3();
  const _camUp = new THREE.Vector3();
  const _anchor = new THREE.Vector3();

  if (lensFlare) {
    flareTextures = buildLensFlareTextures(createCanvas);
    flareGroup = new THREE.Group();
    flareGroup.name = 'StarLensFlare';
    flareGroup.visible = false;

    const specs = [
      { map: flareTextures.streak, offset: 0.0, sx: 0.85, sy: 0.07, color: hotColor, opacity: 0.30 },
      { map: glowTexture, offset: 0.0, sx: 0.30, sy: 0.30, color: starColor, opacity: 0.12 },
      { map: flareTextures.ring, offset: -0.45, sx: 0.18, sy: 0.18, color: new THREE.Color('#77b8ff'), opacity: 0.12 },
      { map: flareTextures.ring, offset: -0.92, sx: 0.26, sy: 0.26, color: starColor, opacity: 0.08 },
      { map: glowTexture, offset: -1.35, sx: 0.14, sy: 0.14, color: new THREE.Color('#ffd3a8'), opacity: 0.12 }
    ];

    flareNodes = specs.map(spec => {
      const mat = new THREE.SpriteMaterial({
        map: spec.map,
        color: spec.color,
        transparent: true,
        opacity: spec.opacity,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        toneMapped: false
      });
      const sp = new THREE.Sprite(mat);
      sp.renderOrder = 60;
      sp.frustumCulled = false;
      sp.raycast = () => {};
      flareGroup.add(sp);
      return { sprite: sp, mat, ...spec };
    });

    group.add(flareGroup);
  }

  return {
    group,
    update(dt, elapsed, camera) {
      starMat.uniforms.uTime.value = elapsed;
      if (coronaMat) coronaMat.uniforms.uTime.value = elapsed;

      if (flareGroup && camera) {
        _ndc.set(0, 0, 0).project(camera);
        const camDist = camera.position.length();
        // Only visible when star is in front of the camera and reasonably near viewport
        if (_ndc.z < 1 && Math.abs(_ndc.x) < 1.35 && Math.abs(_ndc.y) < 1.35 && camDist > star.radius * 1.05) {
          const edgeFade = clamp(1 - Math.max(Math.abs(_ndc.x), Math.abs(_ndc.y)) * 0.72, 0, 1);
          const distFade = clamp((star.radius * 8) / Math.max(camDist, star.radius * 2), 0, 1);
          const fade = edgeFade * distFade;

          if (fade > 0.02) {
            flareGroup.visible = true;
            // Place flare sprites safely inside current projection range near the camera
            const placeDist = Math.max((camera.near || 10) * 6, Math.min(camDist * 0.5, star.radius * 0.8));
            camera.getWorldDirection(_camFwd);
            _camRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
            _camUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();

            const halfH = placeDist * Math.tan(THREE.MathUtils.degToRad((camera.fov || 45) * 0.5));
            const halfW = halfH * (camera.aspect || 1);
            const baseScale = placeDist * 0.55;
            group.updateWorldMatrix(true, false);

            for (const node of flareNodes) {
              const nx = _ndc.x * (1 + node.offset);
              const ny = _ndc.y * (1 + node.offset);
              _anchor.copy(camera.position)
                .addScaledVector(_camFwd, placeDist)
                .addScaledVector(_camRight, nx * halfW)
                .addScaledVector(_camUp, ny * halfH);
              group.worldToLocal(_anchor);
              node.sprite.position.copy(_anchor);
              node.sprite.scale.set(baseScale * node.sx, baseScale * node.sy, 1);
              node.mat.opacity = node.opacity * fade;
            }
          } else {
            flareGroup.visible = false;
          }
        } else {
          flareGroup.visible = false;
        }
      }
    },
    disposeExtras() {
      if (flareTextures) {
        flareTextures.streak.dispose();
        flareTextures.ring.dispose();
        flareTextures = null;
      }
    }
  };
}

/* ============================================================================
 * 2. Procedural Terrestrial / Ocean / Ice / Lava / Desert / Barren Planets
 * ========================================================================== */

const PLANET_SURFACE_VERT = /* glsl */ `
varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  vLocalDir = normalize(position);
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const PLANET_SURFACE_FRAG = /* glsl */ `
uniform mat4 modelMatrix;
uniform int uMode; // 0=rocky, 1=ocean, 2=ice, 3=desert, 4=barren, 5=lava
uniform int uOctaves;
uniform int uUseBump;
uniform vec3 uSeedOffset;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uStarColor;
uniform vec3 uAmbientColor;
uniform float uSeaLevel;
uniform float uSpinTime;

varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

${GLSL_NOISE}

float sampleHeight(vec3 dir) {
  vec3 p = dir * 2.4 + uSeedOffset;
  float base = fbm(p, uOctaves);
  float ridge = ridgedFbm(p * 1.45 + vec3(4.1, 1.9, -2.7), min(uOctaves, 5));

  if (uMode == 1) {
    // Ocean: continental shelves + mountain chains
    return mix(base, ridge, 0.34);
  } else if (uMode == 2) {
    // Ice: smooth shelves fractured by pressure ridges
    return mix(base * 0.7 + 0.15, ridge, 0.45);
  } else if (uMode == 3) {
    // Desert: wind-swept dunes + ridged mesas
    float dunes = 0.5 + 0.5 * sin(dir.x * 26.0 + dir.z * 14.0 + base * 12.0);
    return mix(base, ridge, 0.38) * 0.88 + dunes * 0.12;
  } else if (uMode == 4) {
    // Barren: heavily cratered highlands
    float crater = smoothstep(0.18, 0.58, worleyF1(dir * 7.5 + uSeedOffset));
    return base * 0.55 + crater * 0.45;
  } else if (uMode == 5) {
    // Lava: fractured crust over magma veins
    return ridge;
  }
  // Rocky: strong fBm + ridged peaks
  return mix(base, ridge, 0.48);
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(-vWorldPos); // Star sits at system origin (0,0,0)

  vec3 dir = normalize(vLocalDir);
  float h = sampleHeight(dir);
  float moist = fbm(dir * 3.1 + uSeedOffset * 1.7 + vec3(9.3, -4.1, 2.2), min(uOctaves, 4));
  float lat = abs(dir.y);

  // Finite-difference slope bump in local object space projected into world normal
  vec3 bumpN = N;
  if (uUseBump == 1) {
    float eps = 0.012;
    vec3 t1 = normalize(abs(dir.y) < 0.9 ? cross(dir, vec3(0.0, 1.0, 0.0)) : cross(dir, vec3(1.0, 0.0, 0.0)));
    vec3 t2 = normalize(cross(dir, t1));
    float hx = sampleHeight(normalize(dir + t1 * eps));
    float hy = sampleHeight(normalize(dir + t2 * eps));
    vec3 wt1 = normalize(mat3(modelMatrix) * t1);
    vec3 wt2 = normalize(mat3(modelMatrix) * t2);
    float bumpStrength = (uMode == 1 && h < uSeaLevel) ? 0.35 : 3.2;
    bumpN = normalize(N - (wt1 * (hx - h) + wt2 * (hy - h)) / eps * (0.04 * bumpStrength));
  }

  vec3 albedo = uColorA;
  float roughness = 0.85;
  vec3 emissive = vec3(0.0);

  if (uMode == 1) {
    // Ocean biome ramp: abyss -> shelf -> beach -> forest -> steppe -> alpine -> polar ice
    if (h < uSeaLevel) {
      float depth = clamp(h / max(uSeaLevel, 0.01), 0.0, 1.0);
      albedo = mix(uColorA * 0.45, uColorB, smoothstep(0.2, 1.0, depth));
      roughness = 0.16;
      bumpN = mix(N, bumpN, 0.18); // calmer water normals for specular glint
    } else {
      float elev = clamp((h - uSeaLevel) / (1.0 - uSeaLevel), 0.0, 1.0);
      vec3 sand = vec3(0.76, 0.67, 0.48);
      vec3 forest = vec3(0.14, 0.31, 0.11);
      vec3 steppe = vec3(0.42, 0.39, 0.22);
      vec3 rock = vec3(0.32, 0.29, 0.27);
      vec3 snow = vec3(0.92, 0.96, 1.0);
      vec3 veg = mix(steppe, forest, smoothstep(0.32, 0.68, moist));
      albedo = mix(sand, veg, smoothstep(0.0, 0.08, elev));
      albedo = mix(albedo, rock, smoothstep(0.38, 0.72, elev));
      albedo = mix(albedo, snow, smoothstep(0.72, 0.92, elev));
      roughness = 0.88;
    }
    float iceCap = smoothstep(0.74, 0.9, lat + (moist - 0.5) * 0.14);
    albedo = mix(albedo, vec3(0.9, 0.95, 1.0), iceCap);
    roughness = mix(roughness, 0.45, iceCap);
  } else if (uMode == 2) {
    // Ice world: deep cobalt fissures + frosted plains + sparkling ridges
    vec3 abyssIce = uColorA * 0.38;
    vec3 frost = mix(uColorA, uColorB, smoothstep(0.25, 0.78, h));
    float crack = 1.0 - smoothstep(0.0, 0.09, abs(moist - 0.5));
    albedo = mix(frost, abyssIce, crack * 0.65);
    roughness = mix(0.36, 0.22, crack);
  } else if (uMode == 3) {
    // Desert world: terracotta canyons -> ochre dunes -> pale salt flats
    albedo = mix(uColorA * 0.68, uColorB, smoothstep(0.24, 0.82, h));
    albedo = mix(albedo, vec3(0.86, 0.82, 0.75), smoothstep(0.72, 0.92, moist) * 0.45);
    roughness = 0.92;
  } else if (uMode == 4) {
    // Barren rock: dark regolith + crater rim highlights
    float ejecta = smoothstep(0.22, 0.5, h);
    albedo = mix(uColorA * 0.62, uColorB, ejecta);
    roughness = 0.95;
  } else if (uMode == 5) {
    // Lava world: charred obsidian crust + HDR magma veins
    float magma = smoothstep(0.68, 0.92, h);
    albedo = mix(uColorA * 0.22, uColorB * 0.6, smoothstep(0.35, 0.75, h));
    emissive = mix(vec3(0.95, 0.22, 0.03), vec3(1.5, 0.68, 0.12), magma) * magma * 1.65;
    roughness = mix(0.88, 0.35, magma);
  } else {
    // Rocky biome ramp: lowlands -> vegetated valleys -> highlands -> alpine peaks -> snow
    vec3 basin = mix(uColorA * 0.75, uColorB, smoothstep(0.22, 0.58, h));
    vec3 peaks = mix(vec3(0.38, 0.33, 0.30), vec3(0.86, 0.88, 0.92), smoothstep(0.74, 0.95, h));
    albedo = mix(basin, peaks, smoothstep(0.55, 0.82, h));
    float snowCap = smoothstep(0.76, 0.92, lat + h * 0.2);
    albedo = mix(albedo, vec3(0.9, 0.94, 0.98), snowCap * 0.75);
    roughness = 0.88;
  }

  float ndotl = dot(bumpN, L);
  float diff = clamp(ndotl, 0.0, 1.0);
  // Warm atmospheric terminator twilight tint on air-bearing worlds
  float twilight = (uMode == 4) ? 0.0 : exp(-abs(ndotl) * 14.0) * 0.22;
  vec3 terminatorTint = mix(vec3(1.0, 0.42, 0.16), vec3(0.45, 0.68, 1.0), float(uMode == 2));

  vec3 H = normalize(L + V);
  float shininess = mix(90.0, 8.0, roughness);
  float specPow = pow(clamp(dot(bumpN, H), 0.0, 1.0), shininess) * (1.0 - roughness) * smoothstep(0.0, 0.12, dot(N, L));

  vec3 lit = albedo * (uAmbientColor * 0.25 + uStarColor * diff * 1.18 + twilight * terminatorTint)
    + uStarColor * specPow * 0.75;
  // Keep lit surfaces under the bloom threshold so only the star and emissive lava glow.
  vec3 ov = max(lit - 0.62, 0.0);
  lit = min(lit, vec3(0.62)) + 0.26 * (1.0 - exp(-ov / 0.26));
  lit += emissive;

  gl_FragColor = vec4(lit, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const CLOUDS_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSeedOffset;
uniform vec3 uCloudColor;
uniform vec3 uStarColor;
uniform float uCoverage;
uniform int uOctaves;

varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

${GLSL_NOISE}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(-vWorldPos);
  float ndotl = dot(N, L);
  float dayMask = smoothstep(-0.14, 0.28, ndotl);

  vec3 dir = normalize(vLocalDir);
  vec3 swirl = vec3(
    snoise(dir * 2.2 + vec3(uTime * 0.012, 0.0, 0.0)),
    snoise(dir * 2.2 + vec3(0.0, -uTime * 0.008, 3.1)),
    snoise(dir * 2.2 + vec3(2.1, 4.4, uTime * 0.01))
  );
  float n = fbm(dir * 3.1 + uSeedOffset + swirl * 0.55 + vec3(uTime * 0.008, 0.0, 0.0), min(uOctaves, 5));
  float alpha = smoothstep(uCoverage, uCoverage + 0.28, n) * 0.78;
  if (alpha < 0.01) discard;

  vec3 col = uCloudColor * uStarColor * mix(0.04, 0.85, dayMask);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const ATMOS_FRAG = /* glsl */ `
uniform vec3 uDayColor;
uniform vec3 uSunsetColor;
uniform vec3 uStarColor;
uniform float uDensity;
uniform int uScattering;

varying vec3 vWorldNormal;
varying vec3 vWorldPos;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(-vWorldPos);

  // BackSide outer atmosphere shell: normal points outward, V points toward camera
  float viewAlign = dot(-N, V);
  float rim = pow(clamp(1.0 - max(0.0, viewAlign), 0.0, 1.0), 3.2);

  float ndotl = dot(N, L);
  float day = smoothstep(-0.28, 0.38, ndotl);
  float sunsetBand = exp(-abs(ndotl) * 6.5);
  float mieForward = (uScattering == 1) ? pow(clamp(dot(-V, L), 0.0, 1.0), 5.0) * 0.45 : 0.0;

  vec3 col = mix(uDayColor, uSunsetColor, sunsetBand * 0.65) * uStarColor;
  float alpha = rim * (0.14 + day * 0.85 + mieForward) * uDensity;

  gl_FragColor = vec4(col * (0.85 + mieForward), clamp(alpha, 0.0, 0.85));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const PLANET_MODE_MAP = Object.freeze({
  'rocky': 0,
  'ocean': 1,
  'ice': 2,
  'desert': 3,
  'barren': 4,
  'lava': 5
});

const ATMO_PALETTE = Object.freeze({
  'ocean': { day: '#4ea4ff', sunset: '#ff7a3b', density: 0.92, clouds: true, coverage: 0.48 },
  'rocky': { day: '#7db8f2', sunset: '#ff8a4c', density: 0.66, clouds: true, coverage: 0.56 },
  'ice': { day: '#9ee8ff', sunset: '#d9d0ff', density: 0.58, clouds: false, coverage: 0.7 },
  'desert': { day: '#e8b97a', sunset: '#ff6a2e', density: 0.48, clouds: true, coverage: 0.68 },
  'lava': { day: '#ff5d28', sunset: '#ff2b0a', density: 0.75, clouds: false, coverage: 0.8 },
  'barren': null,
  'gas-giant': { day: '#9ac6ff', sunset: '#ffaf6b', density: 0.52, clouds: false, coverage: 1.0 },
  'ice-giant': { day: '#74d6ff', sunset: '#a6c6ff', density: 0.64, clouds: false, coverage: 1.0 }
});

/* ============================================================================
 * 3. Procedural Gas & Ice Giants (Banding, Turbulence, Great Spot, Shadowed Rings)
 * ========================================================================== */

const GIANT_FRAG = /* glsl */ `
uniform float uTime;
uniform int uOctaves;
uniform int uIsIceGiant;
uniform vec3 uSeedOffset;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uStormColor;
uniform vec3 uStormDir;
uniform float uStormSize;
uniform float uBandFreq;
uniform vec3 uStarColor;
uniform vec3 uAmbientColor;

varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

${GLSL_NOISE}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(-vWorldPos);

  vec3 dir = normalize(vLocalDir);
  float lat = dir.y;
  float lon = atan(dir.z, dir.x);

  vec3 turbPos = dir * 3.2 + uSeedOffset + vec3(uTime * 0.01, 0.0, -uTime * 0.008);
  float turb = fbm(turbPos, uOctaves);
  float fine = snoise(dir * 9.0 + uSeedOffset * 1.4 + vec3(uTime * 0.02, 0.0, 0.0));

  float warpLat = lat + (turb - 0.5) * (uIsIceGiant == 1 ? 0.14 : 0.22) + fine * 0.03;
  float bands = 0.5 + 0.5 * sin(warpLat * uBandFreq * 3.14159265);
  float zone = 0.5 + 0.5 * cos(warpLat * (uBandFreq * 0.55) * 3.14159265);

  vec3 col = mix(uColorA, uColorB, clamp(bands * 0.72 + zone * 0.28, 0.0, 1.0));
  vec3 highlight = mix(uColorA, vec3(1.0), 0.35);
  col = mix(col, highlight, smoothstep(0.62, 0.96, turb) * 0.32);

  // Seeded Anticyclonic Storm Vortex ("Great Spot")
  vec3 dStorm = dir - normalize(uStormDir);
  // Elliptical distortion stretched longitudinally along equator
  float dLat = dir.y - uStormDir.y;
  float dLon = atan(sin(lon - atan(uStormDir.z, uStormDir.x)), cos(lon - atan(uStormDir.z, uStormDir.x)));
  float distEll = sqrt((dLat / uStormSize) * (dLat / uStormSize) + (dLon / (uStormSize * 1.85)) * (dLon / (uStormSize * 1.85)));
  if (distEll < 1.35) {
    float swirl = 1.0 - smoothstep(0.15, 1.05, distEll);
    float eye = 1.0 - smoothstep(0.0, 0.45, distEll);
    float vortexNoise = fbm(dir * 11.0 + vec3(sin(distEll * 8.0), cos(distEll * 8.0), uTime * 0.04), 3);
    vec3 stormTone = mix(uStormColor, uColorB * 1.15, eye * 0.35 + vortexNoise * 0.25);
    col = mix(col, stormTone, swirl * 0.88);
  }

  float diff = clamp(dot(N, L), 0.0, 1.0);
  float fresnel = pow(clamp(1.0 - max(0.0, dot(N, V)), 0.0, 1.0), 3.5);
  vec3 rimTint = mix(uColorB, vec3(0.65, 0.84, 1.0), 0.45);

  vec3 lit = col * (uAmbientColor * 0.24 + uStarColor * (diff * 1.15 + fresnel * diff * 0.35))
    + rimTint * fresnel * diff * 0.28;
  { vec3 ov = max(lit - 0.62, 0.0); lit = min(lit, vec3(0.62)) + 0.26 * (1.0 - exp(-ov / 0.26)); }

  gl_FragColor = vec4(lit, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const RING_SHADOW_VERT = /* glsl */ `
varying vec3 vLocalRingPos;
varying vec3 vWorldPos;
varying vec3 vPlanetCenter;

void main() {
  vLocalRingPos = position;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorldPos = world.xyz;
  vPlanetCenter = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const RING_SHADOW_FRAG = /* glsl */ `
uniform float uInner;
uniform float uOuter;
uniform float uPlanetRadius;
uniform float uOpacity;
uniform float uSeed;
uniform vec3 uRingColor;
uniform vec3 uStarColor;

varying vec3 vLocalRingPos;
varying vec3 vWorldPos;
varying vec3 vPlanetCenter;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

void main() {
  float r = length(vLocalRingPos.xy);
  float t = clamp((r - uInner) / max(uOuter - uInner, 0.001), 0.0, 1.0);

  // Soft outer/inner ring taper + procedural Cassini/Encke divisions
  float edgeFade = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.92, 1.0, t));
  float bands = 0.55 + 0.45 * sin(t * (42.0 + uSeed * 19.0)) * cos(t * (13.0 + uSeed * 7.0));
  float fine = 0.72 + 0.28 * sin(t * 140.0 + uSeed * 31.0);
  float cassini = 1.0 - 0.82 * exp(-pow((t - 0.61) * 26.0, 2.0));
  float gap2 = 1.0 - 0.55 * exp(-pow((t - 0.31) * 34.0, 2.0));
  float grain = 0.85 + 0.15 * hash11(floor(t * 240.0) + uSeed * 17.0);

  float alpha = edgeFade * bands * fine * cassini * gap2 * uOpacity;
  if (alpha < 0.01) discard;

  // Analytic planetary shadow cast onto ring plane from star at (0,0,0)
  vec3 toStar = normalize(-vWorldPos);
  vec3 rel = vWorldPos - vPlanetCenter;
  float proj = dot(rel, toStar);
  float shadow = 1.0;
  if (proj < 0.0) {
    float perp = length(rel - toStar * proj);
    shadow = smoothstep(uPlanetRadius * 0.93, uPlanetRadius * 1.05, perp);
  }

  vec3 tint = uRingColor * mix(0.82, 1.18, grain) * uStarColor * mix(0.05, 0.82, shadow);
  gl_FragColor = vec4(tint, clamp(alpha, 0.0, 0.95));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function buildProceduralRing({ planet, starColor, quality = 'high' }) {
  const preset = getQualityPresetConfig(quality);
  const inner = planet.radius * planet.ring.innerScale;
  const outer = planet.radius * planet.ring.outerScale;
  const geometry = new THREE.RingGeometry(inner, outer, preset.ringSeg, 2);

  const random = rng((planet.seed ^ 0x51ed270b) >>> 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uInner: { value: inner },
      uOuter: { value: outer },
      uPlanetRadius: { value: planet.radius },
      uOpacity: { value: clamp(planet.ring.opacity * 1.15, 0.25, 0.92) },
      uSeed: { value: random() },
      uRingColor: { value: new THREE.Color(planet.ring.color) },
      uStarColor: { value: starColor.clone() }
    },
    vertexShader: RING_SHADOW_VERT,
    fragmentShader: RING_SHADOW_FRAG,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false
  });

  const mesh = new THREE.Mesh(geometry, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 3;
  return mesh;
}

export function buildProceduralPlanet({
  planet,
  star,
  starSeed = 1,
  quality = 'high'
}) {
  const preset = getQualityPresetConfig(quality);
  const random = rng((planet.seed ^ 0x9e3779b9) >>> 0);
  const starKelvin = seededStarTemperature(star, starSeed);
  const starColor = new THREE.Color(star.color).lerp(kelvinToColor(starKelvin), 0.45);
  const ambientColor = new THREE.Color('#23324a');

  const seedOffset = new THREE.Vector3(
    random() * 60 - 30,
    random() * 60 - 30,
    random() * 60 - 30
  );

  const sphereGeom = new THREE.SphereGeometry(1, preset.planetSegW, preset.planetSegH);
  const isGiant = planet.type === 'gas-giant' || planet.type === 'ice-giant';
  const colorA = new THREE.Color(planet.colorA);
  const colorB = new THREE.Color(planet.colorB);

  let bodyMat;
  let updateBody = null;

  if (isGiant) {
    const isIce = planet.type === 'ice-giant';
    const stormAngle = random() * TAU;
    const stormLat = (random() - 0.5) * 0.72;
    const stormDir = new THREE.Vector3(
      Math.cos(stormAngle) * Math.sqrt(1 - stormLat * stormLat),
      stormLat,
      Math.sin(stormAngle) * Math.sqrt(1 - stormLat * stormLat)
    );
    const stormColor = isIce
      ? colorA.clone().lerp(new THREE.Color('#193a70'), 0.55)
      : colorB.clone().lerp(new THREE.Color('#d95b2b'), 0.62);

    bodyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uOctaves: { value: Math.min(5, preset.octaves) },
        uIsIceGiant: { value: isIce ? 1 : 0 },
        uSeedOffset: { value: seedOffset },
        uColorA: { value: colorA },
        uColorB: { value: colorB },
        uStormColor: { value: stormColor },
        uStormDir: { value: stormDir },
        uStormSize: { value: 0.14 + random() * 0.08 },
        uBandFreq: { value: 6 + Math.floor(random() * 7) },
        uStarColor: { value: starColor },
        uAmbientColor: { value: ambientColor }
      },
      vertexShader: PLANET_SURFACE_VERT,
      fragmentShader: GIANT_FRAG
    });
    updateBody = elapsed => {
      bodyMat.uniforms.uTime.value = elapsed;
    };
  } else {
    const mode = PLANET_MODE_MAP[planet.type] ?? 0;
    bodyMat = new THREE.ShaderMaterial({
      uniforms: {
        uMode: { value: mode },
        uOctaves: { value: preset.octaves },
        uUseBump: { value: preset.useBump ? 1 : 0 },
        uSeedOffset: { value: seedOffset },
        uColorA: { value: colorA },
        uColorB: { value: colorB },
        uStarColor: { value: starColor },
        uAmbientColor: { value: ambientColor },
        uSeaLevel: { value: 0.49 + (random() - 0.5) * 0.06 },
        uSpinTime: { value: 0 }
      },
      vertexShader: PLANET_SURFACE_VERT,
      fragmentShader: PLANET_SURFACE_FRAG
    });
  }

  const body = new THREE.Mesh(sphereGeom, bodyMat);
  body.scale.setScalar(planet.radius);

  const extras = new THREE.Group();
  const atmoSpec = ATMO_PALETTE[planet.type] || null;
  let cloudMesh = null;
  let cloudMat = null;

  if (atmoSpec?.clouds && preset.useClouds) {
    cloudMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSeedOffset: { value: seedOffset.clone().addScalar(13.7) },
        uCloudColor: { value: new THREE.Color(planet.type === 'desert' ? '#f2dfc2' : '#f4f8ff') },
        uStarColor: { value: starColor },
        uCoverage: { value: atmoSpec.coverage },
        uOctaves: { value: preset.octaves }
      },
      vertexShader: PLANET_SURFACE_VERT,
      fragmentShader: CLOUDS_FRAG,
      transparent: true,
      depthWrite: false
    });
    cloudMesh = new THREE.Mesh(sphereGeom, cloudMat);
    cloudMesh.scale.setScalar(planet.radius * 1.016);
    cloudMesh.renderOrder = 1;
    extras.add(cloudMesh);
  }

  if (atmoSpec) {
    const atmoMat = new THREE.ShaderMaterial({
      uniforms: {
        uDayColor: { value: new THREE.Color(atmoSpec.day) },
        uSunsetColor: { value: new THREE.Color(atmoSpec.sunset) },
        uStarColor: { value: starColor },
        uDensity: { value: atmoSpec.density },
        uScattering: { value: preset.useAtmoScattering ? 1 : 0 }
      },
      vertexShader: PLANET_SURFACE_VERT,
      fragmentShader: ATMOS_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.BackSide
    });
    const atmoMesh = new THREE.Mesh(sphereGeom, atmoMat);
    atmoMesh.scale.setScalar(planet.radius * 1.065);
    atmoMesh.renderOrder = 2;
    extras.add(atmoMesh);
  }

  const ringMesh = planet.ring
    ? buildProceduralRing({ planet, starColor, quality })
    : null;

  return {
    body,
    extras,
    ringMesh,
    starColor,
    update(dt, elapsed) {
      if (updateBody) updateBody(elapsed);
      if (cloudMat) cloudMat.uniforms.uTime.value = elapsed;
      if (cloudMesh) cloudMesh.rotation.y += (planet.rotationSpeed * 1.25 + 0.004) * dt;
    }
  };
}

/* ============================================================================
 * 4. Procedural Cratered Moons (Airless, Worley Crater Bowls & Ridged Highlands)
 * ========================================================================== */

const MOON_FRAG = /* glsl */ `
uniform mat4 modelMatrix;
uniform int uOctaves;
uniform int uUseBump;
uniform vec3 uSeedOffset;
uniform vec3 uMoonColor;
uniform vec3 uStarColor;
uniform vec3 uAmbientColor;

varying vec3 vLocalDir;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;

${GLSL_NOISE}

float moonHeight(vec3 dir) {
  float maria = fbm(dir * 2.2 + uSeedOffset, min(uOctaves, 4));
  float ridge = ridgedFbm(dir * 3.8 + uSeedOffset * 1.3, min(uOctaves, 4));

  float c1 = worleyF1(dir * 5.2 + uSeedOffset);
  float c2 = worleyF1(dir * 12.0 + uSeedOffset * 2.1);

  float bowl1 = smoothstep(0.14, 0.42, c1);
  float rim1 = exp(-pow((c1 - 0.42) * 14.0, 2.0)) * 0.25;
  float bowl2 = smoothstep(0.12, 0.36, c2) * 0.35;

  return maria * 0.42 + ridge * 0.22 + bowl1 * 0.28 + rim1 + bowl2;
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(-vWorldPos);
  vec3 dir = normalize(vLocalDir);

  float h = moonHeight(dir);
  vec3 bumpN = N;
  if (uUseBump == 1) {
    float eps = 0.015;
    vec3 t1 = normalize(abs(dir.y) < 0.9 ? cross(dir, vec3(0.0, 1.0, 0.0)) : cross(dir, vec3(1.0, 0.0, 0.0)));
    vec3 t2 = normalize(cross(dir, t1));
    float hx = moonHeight(normalize(dir + t1 * eps));
    float hy = moonHeight(normalize(dir + t2 * eps));
    vec3 wt1 = normalize(mat3(modelMatrix) * t1);
    vec3 wt2 = normalize(mat3(modelMatrix) * t2);
    bumpN = normalize(N - (wt1 * (hx - h) + wt2 * (hy - h)) / eps * 0.11);
  }

  vec3 darkBasalt = uMoonColor * 0.46;
  vec3 brightRegolith = uMoonColor * 1.18;
  vec3 albedo = mix(darkBasalt, brightRegolith, smoothstep(0.32, 0.88, h));

  float diff = clamp(dot(bumpN, L), 0.0, 1.0);
  vec3 lit = albedo * (uAmbientColor * 0.16 + uStarColor * diff * 1.15);

  gl_FragColor = vec4(lit, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function buildProceduralMoon({
  moon,
  planetRadius,
  planetSeed = 1,
  starColor,
  quality = 'high'
}) {
  const preset = getQualityPresetConfig(quality);
  const random = rng((planetSeed ^ (moon.id.charCodeAt(moon.id.length - 1) * 2654435761)) >>> 0);
  const geom = new THREE.SphereGeometry(1, preset.moonSegW, preset.moonSegH);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uOctaves: { value: Math.min(4, preset.octaves) },
      uUseBump: { value: preset.useBump ? 1 : 0 },
      uSeedOffset: { value: new THREE.Vector3(random() * 50, random() * 50, random() * 50) },
      uMoonColor: { value: new THREE.Color(moon.color) },
      uStarColor: { value: starColor.clone() },
      uAmbientColor: { value: new THREE.Color('#1d2738') }
    },
    vertexShader: PLANET_SURFACE_VERT,
    fragmentShader: MOON_FRAG
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.scale.setScalar(planetRadius * moon.radiusScale);
  mesh.position.x = planetRadius * moon.orbitScale;
  return mesh;
}

/* ============================================================================
 * 5. Displaced-Sphere InstancedMesh Asteroid Belt
 * ========================================================================== */

function hash3JS(ix, iy, iz, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647) ^ seed) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise3JS(x, y, z, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const c000 = hash3JS(ix, iy, iz, seed);
  const c100 = hash3JS(ix + 1, iy, iz, seed);
  const c010 = hash3JS(ix, iy + 1, iz, seed);
  const c110 = hash3JS(ix + 1, iy + 1, iz, seed);
  const c001 = hash3JS(ix, iy, iz + 1, seed);
  const c101 = hash3JS(ix + 1, iy, iz + 1, seed);
  const c011 = hash3JS(ix, iy + 1, iz + 1, seed);
  const c111 = hash3JS(ix + 1, iy + 1, iz + 1, seed);

  const x00 = mix(c000, c100, ux);
  const x10 = mix(c010, c110, ux);
  const x01 = mix(c001, c101, ux);
  const x11 = mix(c011, c111, ux);
  return mix(mix(x00, x10, uy), mix(x01, x11, uy), uz);
}

export function createDisplacedRockGeometry(seed, segW = 18, segH = 12) {
  const geom = new THREE.SphereGeometry(1, segW, segH);
  const pos = geom.attributes.position;
  const random = rng(seed >>> 0);
  const sx = 0.78 + random() * 0.44;
  const sy = 0.65 + random() * 0.42;
  const sz = 0.78 + random() * 0.44;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;

    const n1 = valueNoise3JS(nx * 2.1 + 11.3, ny * 2.1 - 5.7, nz * 2.1 + 3.1, seed);
    const n2 = valueNoise3JS(nx * 4.8 - 2.9, ny * 4.8 + 7.4, nz * 4.8 - 6.2, seed ^ 0x55555555);
    const crater = Math.max(0, 0.45 - Math.abs(n2 - 0.5) * 2.2) * 0.25;
    const r = (0.76 + n1 * 0.38 + n2 * 0.14 - crater);

    pos.setXYZ(i, nx * r * sx, ny * r * sy, nz * r * sz);
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

export function buildProceduralAsteroidField({ field, hazeTexture, remapRingUV, quality = 'high' }) {
  const preset = getQualityPresetConfig(quality);
  const random = rng(field.seed);
  const count = Math.max(120, Math.round(field.count * preset.rockDensityScale));
  const rockGeometry = createDisplacedRockGeometry(field.seed ^ 0x9e3779b9, preset.rockSegW, preset.rockSegH);

  const mesh = new THREE.InstancedMesh(
    rockGeometry,
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.08,
      flatShading: quality === 'low'
    }),
    count
  );

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const inner2 = field.innerRadius * field.innerRadius;
  const outer2 = field.outerRadius * field.outerRadius;

  for (let i = 0; i < count; i++) {
    const r = Math.sqrt(mix(inner2, outer2, random()));
    const a = random() * TAU;
    const y = (random() + random() - 1) * field.thickness * 0.5;
    const size = field.rockSize * (0.45 + random() * random() * 1.7);
    dummy.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
    dummy.rotation.set(random() * TAU, random() * TAU, random() * TAU);
    dummy.scale.set(
      size * (0.72 + random() * 0.62),
      size * (0.62 + random() * 0.58),
      size * (0.72 + random() * 0.62)
    );
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    color.set(field.color).multiplyScalar(0.65 + random() * 0.58);
    mesh.setColorAt(i, color);
  }

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.frustumCulled = false;
  mesh.name = field.name || field.id;

  const hazeGeometry = new THREE.RingGeometry(field.innerRadius, field.outerRadius, 192, 1);
  remapRingUV(hazeGeometry, field.innerRadius, field.outerRadius);
  const haze = new THREE.Mesh(hazeGeometry, new THREE.MeshBasicMaterial({
    map: hazeTexture,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false
  }));
  haze.rotation.x = -Math.PI / 2;
  haze.frustumCulled = false;

  const middle = (field.innerRadius + field.outerRadius) / 2;
  const group = new THREE.Group();
  group.add(haze, mesh);

  return {
    data: field,
    group,
    speed: orbitSpeed(middle)
  };
}
