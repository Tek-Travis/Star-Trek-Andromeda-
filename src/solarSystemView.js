// solarSystemView.js  (view v2: cinematic scale)
// Draws one solar system in 3D from the plain data made by
// solarSystemGenerator.js: star with light and glow, textured planets,
// rings, moons, asteroid fields, and orbit lines.
//
// It does not own the scene, camera, ship, saving, or input. main.js decides
// when to show it and where to put it.
//
// Layout: orbits lie flat in the X/Z plane (Y is up), matching the galaxy
// map, where ship.x -> scene x and ship.y -> scene z.
//
// SCALE (matches generator schema 2): the ship is 20 units long; planets are
// thousands of units in radius and a system is about a million units across.
// The look constants below are first-pass values that have NOT been checked
// in a browser; expect to tune them.
//
// Added in v2:
//   - planet textures are larger (768 x 384) with finer detail, since a
//     planet can fill the screen in orbit,
//   - asteroid fields also draw a faint haze band so a belt reads from far
//     away (the rocks alone are too sparse at this scale),
//   - the star body and glow ignore tone mapping so the star stays bright,
//   - setMarkersVisible() hides the selection ring (for orbit shots),
//   - planetReach(planet) is exported for the camera and radar.

import * as THREE from 'three';
import { validateSystem, systemExtent, orbitSpeed } from './solarSystemGenerator.js';
import { getProceduralVisualSettings } from './proceduralVisualSettings.js';
import {
  buildProceduralStar,
  buildProceduralPlanet,
  buildProceduralMoon,
  buildProceduralAsteroidField
} from './proceduralSolarVisuals.js';

export const SOLAR_VIEW_VERSION = 2;

// Look and feel (tunable).
const LIGHT_SCALE = 5;            // star light intensity per unit luminosity
const GLOW_SCALE = 7;             // star glow size, in star radii
const ORBIT_LINE_COLOR = 0x6f8fb0;
const ORBIT_LINE_OPACITY = 0.22;
const ORBIT_LINE_SELECTED = 0.75;
const HIGHLIGHT_COLOR = 0x7fd0ff;
const PICK_MIN_EXTENT_FRACTION = 0.01;
const ORBIT_SEGMENTS = 360;
const TEXTURE_WIDTH = 768;
const TEXTURE_HEIGHT = 384;
const HAZE_OPACITY = 0.3;
const TAU = Math.PI * 2;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Distance from a planet's center that its rings and moons extend to.
// Used for the camera's near plane and the radar.
export function planetReach(planet) {
  let reach = planet.radius * 1.3;

  if (planet.ring) reach = Math.max(reach, planet.radius * planet.ring.outerScale);

  for (const moon of planet.moons) {
    reach = Math.max(
      reach,
      planet.radius * (moon.orbitScale + moon.radiusScale)
    );
  }

  return reach;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function hexRGB(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Tileable-in-x value noise, so planet textures have no seam.
function makeNoise(random, cellsX, cellsY) {
  const grid = new Float32Array(cellsX * cellsY);
  for (let i = 0; i < grid.length; i++) grid[i] = random();
  return (u, v) => {
    const x = (u - Math.floor(u)) * cellsX;
    const y = clamp(v, 0, 1) * (cellsY - 1);
    const x0 = Math.floor(x) % cellsX;
    const x1 = (x0 + 1) % cellsX;
    const y0 = Math.floor(y);
    const y1 = Math.min(y0 + 1, cellsY - 1);
    const fx = smooth(0, 1, x - Math.floor(x));
    const fy = smooth(0, 1, y - y0);
    const top = mix(grid[y0 * cellsX + x0], grid[y0 * cellsX + x1], fx);
    const bottom = mix(grid[y1 * cellsX + x0], grid[y1 * cellsX + x1], fx);
    return mix(top, bottom, fy);
  };
}

function makeFbm(random, octaves = 5) {
  const layers = [];
  for (let i = 0; i < octaves; i++) {
    layers.push([makeNoise(random, 8 * 2 ** i, 4 * 2 ** i), 0.5 ** i]);
  }
  const total = layers.reduce((sum, layer) => sum + layer[1], 0);
  return (u, v) => layers.reduce((sum, [noise, amp]) => sum + noise(u, v) * amp, 0) / total;
}

function mixRGB(a, b, t) {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

export function createSolarSystemView({
  parent = null,
  createCanvas = () => document.createElement('canvas')
} = {}) {
  const root = new THREE.Group();
  root.name = 'Solar system';

  const content = new THREE.Group();
  content.name = 'Solar system content';
  root.add(content);

  const sphereGeometry = new THREE.SphereGeometry(1, 64, 32);
  const rockGeometry = new THREE.IcosahedronGeometry(1, 0);
  sphereGeometry.userData.shared = true;
  rockGeometry.userData.shared = true;

  const textureCache = new Map();
  let usedKeys = new Set();
  let glowTexture = null;
  let highlightTexture = null;

  let current = null;
  let currentSystemData = null;
  let time = 0;
  let selectedID = null;
  let markersVisible = true;
  let extent = 0;
  let disposed = false;

  let planets = [];
  let fields = [];
  let starGroup = null;
  let starController = null;

  if (parent) parent.add(root);

  function canvas(width, height) {
    const c = createCanvas();
    c.width = width;
    c.height = height;
    return c;
  }

  function cached(key, build) {
    usedKeys.add(key);
    if (!textureCache.has(key)) textureCache.set(key, build());
    return textureCache.get(key);
  }

  function finishTexture(c, repeat = false) {
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    if (repeat) texture.wrapS = THREE.RepeatWrapping;
    texture.needsUpdate = true;
    return texture;
  }

  function radialTexture(stops, size = 128) {
    const c = canvas(size, size);
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [at, color] of stops) g.addColorStop(at, color);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return finishTexture(c);
  }

  function getGlowTexture() {
    if (!glowTexture) {
      glowTexture = radialTexture(Array.from({ length: 49 }, (_, i) => {
        const t = i / 48;
        const fade = 1 - THREE.MathUtils.smoothstep(t, 0.5, 1);
        const a = Math.min(1, (0.85 * Math.exp(-9 * t) + 0.3 * Math.exp(-3.4 * t)) * fade);
        return [t, 'rgba(255,255,255,' + a.toFixed(4) + ')'];
      }), 256);
    }
    return glowTexture;
  }

  function getHighlightTexture() {
    if (!highlightTexture) {
      const size = 128;
      const c = canvas(size, size);
      const ctx = c.getContext('2d');
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size / 2 - 6, 0, TAU);
      ctx.stroke();
      highlightTexture = finishTexture(c);
    }
    return highlightTexture;
  }

  function planetTexture(planet) {
    const key = `planet|${planet.type}|${planet.seed}|${planet.colorA}|${planet.colorB}`;
    return cached(key, () => {
      const c = canvas(TEXTURE_WIDTH, TEXTURE_HEIGHT);
      const ctx = c.getContext('2d');
      const image = ctx.createImageData(TEXTURE_WIDTH, TEXTURE_HEIGHT);
      const random = rng((planet.seed ^ 0x9e3779b9) >>> 0);
      const fbm = makeFbm(random, 6);
      const detail = makeFbm(random, 4);
      const a = hexRGB(planet.colorA);
      const b = hexRGB(planet.colorB);
      const bands = 6 + Math.floor(random() * 7);
      const gas = planet.type === 'gas-giant' || planet.type === 'ice-giant';

      for (let y = 0; y < TEXTURE_HEIGHT; y++) {
        const v = y / (TEXTURE_HEIGHT - 1);
        for (let x = 0; x < TEXTURE_WIDTH; x++) {
          const u = x / TEXTURE_WIDTH;
          const n = fbm(u, v);
          let rgb;

          if (gas) {
            const warped = v + (n - 0.5) * 0.14;
            const band = 0.5 + 0.5 * Math.sin(warped * TAU * bands);
            rgb = mixRGB(a, b, clamp(band * 0.75 + detail(u, v) * 0.25, 0, 1));
          } else if (planet.type === 'ocean') {
            const sea = 0.54;
            if (n > sea) {
              const land = smooth(sea, sea + 0.25, n);
              rgb = mixRGB([88, 138, 74], [150, 132, 92], land);
              const coast = smooth(sea, sea + 0.03, n);
              rgb = mixRGB(mixRGB(a, b, 0.6), rgb, coast);
            } else {
              rgb = mixRGB(a, b, clamp(n / sea, 0, 1) * 0.7);
            }
            if (v < 0.07 || v > 0.93) rgb = mixRGB(rgb, [240, 246, 250], 0.8);
          } else if (planet.type === 'ice') {
            rgb = mixRGB(a, b, smooth(0.25, 0.75, n));
            if (Math.abs(detail(u, v) - 0.5) < 0.012) rgb = mixRGB(rgb, [70, 100, 130], 0.5);
          } else if (planet.type === 'lava') {
            const ridge = 1 - Math.abs(n * 2 - 1);
            rgb = mixRGB(a, b, smooth(0.8, 0.95, ridge));
          } else {
            rgb = mixRGB(a, b, smooth(0.2, 0.8, n));
            rgb = mixRGB(rgb, [rgb[0] * 0.75, rgb[1] * 0.75, rgb[2] * 0.75], smooth(0.4, 0.9, detail(u, v)) * 0.5);
          }

          const i = (y * TEXTURE_WIDTH + x) * 4;
          image.data[i] = clamp(Math.round(rgb[0]), 0, 255);
          image.data[i + 1] = clamp(Math.round(rgb[1]), 0, 255);
          image.data[i + 2] = clamp(Math.round(rgb[2]), 0, 255);
          image.data[i + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
      return finishTexture(c, true);
    });
  }

  function ringTexture(planet) {
    const key = `ring|${planet.seed}|${planet.ring.color}`;
    return cached(key, () => {
      const width = 256;
      const c = canvas(width, 4);
      const ctx = c.getContext('2d');
      const image = ctx.createImageData(width, 4);
      const random = rng((planet.seed ^ 0x51ed270b) >>> 0);
      const noise = makeNoise(random, 48, 2);
      const [r, g, bl] = hexRGB(planet.ring.color);
      for (let x = 0; x < width; x++) {
        const u = x / (width - 1);
        const density = clamp(0.35 + noise(u, 0) * 0.9, 0, 1)
          * smooth(0, 0.06, u) * (1 - smooth(0.94, 1, u));
        const shade = 0.75 + noise(u * 3, 0) * 0.5;
        for (let y = 0; y < 4; y++) {
          const i = (y * width + x) * 4;
          image.data[i] = clamp(Math.round(r * shade), 0, 255);
          image.data[i + 1] = clamp(Math.round(g * shade), 0, 255);
          image.data[i + 2] = clamp(Math.round(bl * shade), 0, 255);
          image.data[i + 3] = Math.round(density * 255);
        }
      }
      ctx.putImageData(image, 0, 0);
      return finishTexture(c);
    });
  }

  // Soft banded density across a belt, inner edge to outer edge.
  function hazeTexture(field) {
    const key = `haze|${field.seed}|${field.color}`;
    return cached(key, () => {
      const width = 256;
      const c = canvas(width, 4);
      const ctx = c.getContext('2d');
      const image = ctx.createImageData(width, 4);
      const random = rng((field.seed ^ 0x2c1b3c6d) >>> 0);
      const noise = makeNoise(random, 24, 2);
      const [r, g, bl] = hexRGB(field.color);
      for (let x = 0; x < width; x++) {
        const u = x / (width - 1);
        const density = (0.45 + noise(u, 0) * 0.55)
          * smooth(0, 0.25, u) * (1 - smooth(0.75, 1, u));
        for (let y = 0; y < 4; y++) {
          const i = (y * width + x) * 4;
          image.data[i] = r;
          image.data[i + 1] = g;
          image.data[i + 2] = bl;
          image.data[i + 3] = Math.round(clamp(density, 0, 1) * 255);
        }
      }
      ctx.putImageData(image, 0, 0);
      return finishTexture(c);
    });
  }

  function disposeTree(object) {
    object.traverse(child => {
      if (child.geometry && !child.geometry.userData.shared) child.geometry.dispose();
      const materials = Array.isArray(child.material) ? child.material : child.material ? [child.material] : [];
      for (const material of materials) material.dispose();
      if (typeof child.dispose === 'function' && child.isInstancedMesh) child.dispose();
    });
  }

  function clearContent() {
    starController?.disposeExtras?.();
    starController = null;
    for (const child of [...content.children]) {
      content.remove(child);
      disposeTree(child);
    }
    planets = [];
    fields = [];
    starGroup = null;
  }

  function buildStar(star) {
    const group = new THREE.Group();
    group.name = 'Star';

    const color = new THREE.Color(star.color);
    const body = new THREE.Mesh(
      sphereGeometry,
      new THREE.MeshBasicMaterial({ color, toneMapped: false })
    );
    body.scale.setScalar(star.radius);
    group.add(body);

    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false
    }));
    glow.scale.setScalar(star.radius * GLOW_SCALE);
    group.add(glow);

    // decay 0 keeps the whole system lit regardless of distance.
    const light = new THREE.PointLight(color, LIGHT_SCALE * star.luminosity, 0, 0);
    group.add(light);

    content.add(group);
    return group;
  }

  function buildOrbitLine(radius) {
    const points = new Float32Array(ORBIT_SEGMENTS * 3);
    for (let i = 0; i < ORBIT_SEGMENTS; i++) {
      const a = (i / ORBIT_SEGMENTS) * TAU;
      points[i * 3] = Math.cos(a) * radius;
      points[i * 3 + 2] = Math.sin(a) * radius;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
    const line = new THREE.LineLoop(geometry, new THREE.LineBasicMaterial({
      color: ORBIT_LINE_COLOR,
      transparent: true,
      opacity: ORBIT_LINE_OPACITY,
      depthWrite: false
    }));
    line.frustumCulled = false;
    return line;
  }

  // RingGeometry's UVs are planar; remap so u runs inner -> outer.
  function remapRingUV(geometry, inner, outer) {
    const position = geometry.attributes.position;
    const uv = geometry.attributes.uv;
    for (let i = 0; i < position.count; i++) {
      const r = Math.hypot(position.getX(i), position.getY(i));
      uv.setXY(i, (r - inner) / (outer - inner), 0.5);
    }
    uv.needsUpdate = true;
  }

  function buildRing(planet) {
    const inner = planet.radius * planet.ring.innerScale;
    const outer = planet.radius * planet.ring.outerScale;
    const geometry = new THREE.RingGeometry(inner, outer, 128, 1);
    remapRingUV(geometry, inner, outer);

    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      map: ringTexture(planet),
      transparent: true,
      opacity: planet.ring.opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
      roughness: 1,
      metalness: 0
    }));
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  }

  function buildPlanet(planet, visualSettings, starInfo, systemSeed) {
    const carrier = new THREE.Group();
    carrier.name = planet.name;

    const tilt = new THREE.Group();
    tilt.rotation.z = planet.axialTilt;
    carrier.add(tilt);

    let body;
    let proceduralCtrl = null;
    let moons;

    if (visualSettings?.enabled) {
      const built = buildProceduralPlanet({
        planet,
        star: starInfo,
        starSeed: systemSeed,
        quality: visualSettings.quality
      });
      body = built.body;
      proceduralCtrl = built;
      tilt.add(body, built.extras);
      if (built.ringMesh) tilt.add(built.ringMesh);

      moons = planet.moons.map(moon => {
        const pivot = new THREE.Group();
        const mesh = buildProceduralMoon({
          moon,
          planetRadius: planet.radius,
          planetSeed: planet.seed,
          starColor: built.starColor,
          quality: visualSettings.quality
        });
        pivot.add(mesh);
        tilt.add(pivot);
        return { data: moon, pivot };
      });
    } else {
      const material = new THREE.MeshStandardMaterial({
        map: planetTexture(planet),
        roughness: 1,
        metalness: 0
      });
      if (planet.type === 'lava') {
        material.emissive = new THREE.Color('#ff5a1f');
        material.emissiveMap = material.map;
        material.emissiveIntensity = 0.9;
      }

      body = new THREE.Mesh(sphereGeometry, material);
      body.scale.setScalar(planet.radius);
      tilt.add(body);

      if (planet.ring) tilt.add(buildRing(planet));

      moons = planet.moons.map(moon => {
        const pivot = new THREE.Group();
        const mesh = new THREE.Mesh(sphereGeometry, new THREE.MeshStandardMaterial({
          color: moon.color,
          roughness: 1,
          metalness: 0
        }));
        mesh.scale.setScalar(planet.radius * moon.radiusScale);
        mesh.position.x = planet.radius * moon.orbitScale;
        pivot.add(mesh);
        tilt.add(pivot);
        return { data: moon, pivot };
      });
    }

    const reach = Math.max(planet.radius * 1.3, extent * PICK_MIN_EXTENT_FRACTION);
    const pick = new THREE.Mesh(sphereGeometry, new THREE.MeshBasicMaterial({ visible: false }));
    pick.scale.setScalar(reach);
    pick.userData.planetID = planet.id;
    carrier.add(pick);

    const outerReach = planet.ring ? planet.ring.outerScale : 1.6;
    const highlight = new THREE.Sprite(new THREE.SpriteMaterial({
      map: getHighlightTexture(),
      color: HIGHLIGHT_COLOR,
      transparent: true,
      depthTest: false,
      depthWrite: false
    }));
    highlight.scale.setScalar(Math.max(planet.radius * outerReach * 2.2, reach * 1.6));
    highlight.renderOrder = 10;
    highlight.visible = false;
    carrier.add(highlight);

    const orbit = buildOrbitLine(planet.orbitRadius);

    content.add(orbit, carrier);
    return { data: planet, carrier, body, proceduralCtrl, pick, highlight, orbit, moons };
  }

  function buildField(field, visualSettings) {
    if (visualSettings?.enabled) {
      const built = buildProceduralAsteroidField({
        field,
        hazeTexture: hazeTexture(field),
        remapRingUV,
        quality: visualSettings.quality
      });
      content.add(built.group);
      return built;
    }

    const random = rng(field.seed);
    const mesh = new THREE.InstancedMesh(
      rockGeometry,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, flatShading: true }),
      field.count
    );
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const inner2 = field.innerRadius * field.innerRadius;
    const outer2 = field.outerRadius * field.outerRadius;

    for (let i = 0; i < field.count; i++) {
      const r = Math.sqrt(mix(inner2, outer2, random()));
      const a = random() * TAU;
      const y = (random() + random() - 1) * field.thickness * 0.5;
      const size = field.rockSize * (0.4 + random() * random() * 1.6);
      dummy.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      dummy.rotation.set(random() * TAU, random() * TAU, random() * TAU);
      dummy.scale.set(size * (0.7 + random() * 0.6), size * (0.6 + random() * 0.6), size * (0.7 + random() * 0.6));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.set(field.color).multiplyScalar(0.7 + random() * 0.5);
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.name = field.name || field.id;

    // At this scale the rocks alone are far too sparse to read as a belt, so
    // a faint flat band is drawn under them.
    const hazeGeometry = new THREE.RingGeometry(field.innerRadius, field.outerRadius, 192, 1);
    remapRingUV(hazeGeometry, field.innerRadius, field.outerRadius);
    const haze = new THREE.Mesh(hazeGeometry, new THREE.MeshBasicMaterial({
      map: hazeTexture(field),
      transparent: true,
      opacity: HAZE_OPACITY,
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
    content.add(group);
    return { data: field, group, speed: orbitSpeed(middle) };
  }

  function positionPlanets() {
    for (const p of planets) {
      const angle = p.data.phase + time * p.data.orbitSpeed;
      p.carrier.position.set(Math.cos(angle) * p.data.orbitRadius, 0, Math.sin(angle) * p.data.orbitRadius);
      for (const m of p.moons) m.pivot.rotation.y = m.data.phase + time * m.data.orbitSpeed;
    }
    for (const f of fields) f.group.rotation.y = time * f.speed;
  }

  function applyHighlight() {
    for (const p of planets) {
      const on = p.data.id === selectedID;
      p.highlight.visible = on && markersVisible;
      p.orbit.material.opacity = on ? ORBIT_LINE_SELECTED : ORBIT_LINE_OPACITY;
    }
  }

  function pruneCache() {
    for (const [key, texture] of textureCache) {
      if (!usedKeys.has(key)) {
        texture.dispose();
        textureCache.delete(key);
      }
    }
  }

  function requireAlive() {
    if (disposed) throw new Error('This solar system view has been disposed.');
  }

  return {
    root,

    show(system) {
      requireAlive();
      const valid = validateSystem(system);
      if (valid !== true) throw new Error(`Cannot show solar system: ${valid}`);

      clearContent();
      usedKeys = new Set();
      current = system.id;
      currentSystemData = system;
      extent = systemExtent(system);

      const visualSettings = getProceduralVisualSettings();
      if (visualSettings.enabled) {
        starController = buildProceduralStar({
          star: system.star,
          seed: system.seed,
          quality: visualSettings.quality,
          lensFlare: visualSettings.lensFlare,
          glowTexture: getGlowTexture(),
          createCanvas
        });
        starGroup = starController.group;
        content.add(starGroup);
      } else {
        starGroup = buildStar(system.star);
      }

      planets = system.planets.map(p => buildPlanet(p, visualSettings, system.star, system.seed));
      fields = system.asteroidFields.map(f => buildField(f, visualSettings));

      pruneCache();
      if (!planets.some(p => p.data.id === selectedID)) selectedID = null;
      positionPlanets();
      applyHighlight();
      return this;
    },

    refreshVisuals() {
      requireAlive();
      if (!currentSystemData) return this;
      const savedSelected = selectedID;
      const savedTime = time;
      const savedMarkers = markersVisible;
      this.show(currentSystemData);
      selectedID = planets.some(p => p.data.id === savedSelected) ? savedSelected : null;
      markersVisible = savedMarkers;
      time = savedTime;
      positionPlanets();
      applyHighlight();
      return this;
    },

    clear() {
      requireAlive();
      clearContent();
      usedKeys = new Set();
      pruneCache();
      current = null;
      currentSystemData = null;
      selectedID = null;
      extent = 0;
      return this;
    },

    update(dt, camera = null) {
      requireAlive();
      if (!Number.isFinite(dt) || dt < 0) return;
      time += dt;
      for (const p of planets) {
        p.body.rotation.y += p.data.rotationSpeed * dt;
        p.proceduralCtrl?.update(dt, time);
      }
      if (starGroup) starGroup.rotation.y += 0.02 * dt;
      starController?.update(dt, time, camera);
      positionPlanets();
    },

    setTime(seconds) {
      requireAlive();
      if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Time must be a non-negative number.');
      time = seconds;
      positionPlanets();
    },

    getTime() { return time; },

    setSelected(planetID) {
      requireAlive();
      selectedID = planets.some(p => p.data.id === planetID) ? planetID : null;
      applyHighlight();
      return selectedID;
    },

    getSelected() { return selectedID; },

    // Hides or shows the selection ring (the orbit line still highlights).
    setMarkersVisible(visible) {
      requireAlive();
      markersVisible = Boolean(visible);
      applyHighlight();
    },

    // Returns the planet ID under the raycaster, or null.
    pick(raycaster) {
      requireAlive();
      root.updateMatrixWorld(true);
      const hits = raycaster.intersectObjects(planets.map(p => p.pick), false);
      return hits.length ? hits[0].object.userData.planetID : null;
    },

    getPlanetWorldPosition(planetID, target = new THREE.Vector3()) {
      requireAlive();
      const p = planets.find(item => item.data.id === planetID);
      if (!p) return null;
      p.carrier.updateWorldMatrix(true, false);
      return p.carrier.getWorldPosition(target);
    },

    getInfo() {
      return {
        systemID: current,
        extent,
        planetIDs: planets.map(p => p.data.id),
        fieldIDs: fields.map(f => f.data.id)
      };
    },

    dispose() {
      if (disposed) return;
      clearContent();
      for (const texture of textureCache.values()) texture.dispose();
      textureCache.clear();
      glowTexture?.dispose();
      highlightTexture?.dispose();
      sphereGeometry.dispose();
      rockGeometry.dispose();
      root.removeFromParent();
      disposed = true;
    }
  };
}
