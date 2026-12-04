// solarSystemGenerator.js  (schema 2: cinematic scale)
// Pure data module: no THREE, no DOM, no storage. Safe to import anywhere.
//
// SCALE: the ship model is 20 scene units long (80-unit model x 0.25 ship
// scale), and the ship is about 235 m. So 1 unit is about 11.75 m.
// Sizes below are written in ship lengths and converted with SHIP_LENGTH.
// They are cinematic, not real: planets are backdrops sized to fill a frame
// the way they do in the TNG / DS9 / Voyager orbit shots.
//
// A system is plain JSON. Planet rings and moons store sizes as multiples of
// the planet radius, so editing a planet's radius never needs a rebuild.

export const SOLAR_SYSTEM_SCHEMA = 2;
export const WORLD_SYSTEM_SEED = 194726;

export const SHIP_LENGTH = 20;
const L = n => n * SHIP_LENGTH;

export const LIMITS = Object.freeze({
  starSize: Object.freeze({ min: 0.3, max: 3 }),
  planetCount: Object.freeze({ min: 0, max: 12 }),
  planetSize: Object.freeze({ min: 0.4, max: 2.5 }),
  planetTypeCount: Object.freeze({ min: 1, max: 8 }),
  asteroidFields: Object.freeze({ min: 0, max: 5 })
});

const MAX_PLANETS = 12;
const MAX_MOONS = 6;
const MAX_FIELDS = 5;
const TAU = Math.PI * 2;

// Orbital angular speed (rad/s) at ORBIT_REFERENCE units from the star.
// Speed falls off as distance^-1.5. At 100,000 units a planet takes about
// 52 minutes per orbit. This keeps planets nearly still during a shot.
const ORBIT_REFERENCE = 100000;
const ORBIT_SPEED_AT_REFERENCE = 0.002;

// Hard limits used by editing and validation.
const STAR_RADIUS_MIN = L(50);
const STAR_RADIUS_MAX = L(30000);
const PLANET_RADIUS_MAX = L(10000);
const ORBIT_RADIUS_MAX = 20000000;

// Star radius in ship lengths: [min, max].
export const STAR_TYPES = Object.freeze({
  'red-dwarf':  Object.freeze({ label: 'Red dwarf',    radius: [L(2000), L(2750)], color: '#ff6a3d', luminosity: 0.35 }),
  'orange':     Object.freeze({ label: 'Orange dwarf', radius: [L(2500), L(3500)], color: '#ffa24a', luminosity: 0.7 }),
  'yellow':     Object.freeze({ label: 'Yellow star',  radius: [L(3000), L(4000)], color: '#ffe08a', luminosity: 1 }),
  'white':      Object.freeze({ label: 'White star',   radius: [L(3500), L(4750)], color: '#f4f7ff', luminosity: 1.6 }),
  'blue-giant': Object.freeze({ label: 'Blue giant',   radius: [L(5000), L(7500)], color: '#8fb8ff', luminosity: 3 }),
  'red-giant':  Object.freeze({ label: 'Red giant',    radius: [L(6000), L(9000)], color: '#ff5b2e', luminosity: 2.2 })
});

// Planet radius in ship lengths: rocky about 150-600, giants 600-1500.
// zone: preferred orbit position, 0 = innermost, 1 = outermost.
export const PLANET_TYPES = Object.freeze({
  'lava':       Object.freeze({ label: 'Lava world', radius: [L(150), L(275)],  zone: 0.05, ringChance: 0,    moonMax: 1,
    palettes: [['#2a0f0a', '#ff5a1f'], ['#1a0a08', '#ff8c2a'], ['#3b1410', '#e63b1a']] }),
  'barren':     Object.freeze({ label: 'Barren rock', radius: [L(125), L(250)], zone: 0.2,  ringChance: 0.02, moonMax: 2,
    palettes: [['#6e6a66', '#9a948c'], ['#5a5551', '#8a8178'], ['#4d4a48', '#7d7771']] }),
  'desert':     Object.freeze({ label: 'Desert world', radius: [L(175), L(350)], zone: 0.3,  ringChance: 0.03, moonMax: 2,
    palettes: [['#c99a5b', '#e6c48a'], ['#b8763f', '#dba66a'], ['#d2b07a', '#f0d9a5']] }),
  'rocky':      Object.freeze({ label: 'Rocky world', radius: [L(200), L(425)], zone: 0.45, ringChance: 0.03, moonMax: 2,
    palettes: [['#4f7a4a', '#8aa56b'], ['#5b6f52', '#a39a77'], ['#6a5a4a', '#8f8a6e']] }),
  'ocean':      Object.freeze({ label: 'Ocean world', radius: [L(225), L(450)], zone: 0.5,  ringChance: 0.02, moonMax: 3,
    palettes: [['#1d4f91', '#3f8fd2'], ['#14407a', '#4aa3c7'], ['#1f5f8a', '#6cb7d9']] }),
  'ice':        Object.freeze({ label: 'Ice world', radius: [L(150), L(350)],   zone: 0.8,  ringChance: 0.05, moonMax: 2,
    palettes: [['#cfe8f2', '#ffffff'], ['#b7d3e6', '#e9f5fb'], ['#a9c5d8', '#dfeef6']] }),
  'gas-giant':  Object.freeze({ label: 'Gas giant', radius: [L(1000), L(1500)], zone: 0.7,  ringChance: 0.35, moonMax: 4,
    palettes: [['#c89f6a', '#8c5a3c'], ['#d9c08a', '#a86a4a'], ['#9fb4c8', '#5d7fa3']] }),
  'ice-giant':  Object.freeze({ label: 'Ice giant', radius: [L(600), L(1000)],  zone: 0.85, ringChance: 0.5,  moonMax: 3,
    palettes: [['#6fb7d8', '#3a78b5'], ['#7fd0cf', '#3f8fa8'], ['#8aa0e0', '#4a58b0']] })
});

const PLANET_TYPE_IDS = Object.freeze(Object.keys(PLANET_TYPES));
const STAR_TYPE_IDS = Object.freeze(Object.keys(STAR_TYPES));

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r3 = v => Math.round(v * 1000) / 1000;
const r6 = v => Math.round(v * 1e6) / 1e6;
const r9 = v => Math.round(v * 1e9) / 1e9;
const finite = v => typeof v === 'number' && Number.isFinite(v);
const HEX = /^#[0-9a-fA-F]{6}$/;

export function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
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

const between = (random, lo, hi) => lo + (hi - lo) * random();
const range = (random, pair) => between(random, pair[0], pair[1]);
const pick = (random, list) => list[Math.floor(random() * list.length) % list.length];

export function defaultSeed(systemID) {
  return (hashString(String(systemID)) ^ WORLD_SYSTEM_SEED) >>> 0;
}

export function defaultParams() {
  return {
    starType: 'random',
    starSize: 1,
    planetCount: 6,
    planetSize: 1,
    planetTypeCount: 5,
    asteroidFields: 1
  };
}

export function sanitizeParams(input = {}) {
  const d = defaultParams();
  const num = (key, integer) => {
    const raw = finite(input[key]) ? input[key] : d[key];
    const value = clamp(raw, LIMITS[key].min, LIMITS[key].max);
    return integer ? Math.round(value) : r3(value);
  };
  return {
    starType: input.starType === 'random' || STAR_TYPE_IDS.includes(input.starType)
      ? input.starType : 'random',
    starSize: num('starSize', false),
    planetCount: num('planetCount', true),
    planetSize: num('planetSize', false),
    planetTypeCount: num('planetTypeCount', true),
    asteroidFields: num('asteroidFields', true)
  };
}

function choosePool(random, count) {
  const list = PLANET_TYPE_IDS.slice();
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list.slice(0, clamp(count, 1, list.length));
}

function pickType(random, pool, fraction) {
  const weights = pool.map(id => {
    const d = fraction - PLANET_TYPES[id].zone;
    return Math.exp(-(d * d) / (2 * 0.3 * 0.3)) + 0.02;
  });
  let roll = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

// Radians per second for a planet at this distance from its star.
export function orbitSpeed(orbitRadius) {
  return r9(
    ORBIT_SPEED_AT_REFERENCE
    / Math.pow(Math.max(orbitRadius, 1) / ORBIT_REFERENCE, 1.5)
  );
}

function appearance(type, seed) {
  const def = PLANET_TYPES[type];
  const random = rng(seed);
  const [colorA, colorB] = pick(random, def.palettes);

  const ring = random() < def.ringChance ? {
    innerScale: r3(between(random, 1.4, 1.7)),
    outerScale: r3(between(random, 2, 2.8)),
    color: pick(random, ['#cdb89a', '#b8c4cc', '#d8c9a8']),
    opacity: r3(between(random, 0.35, 0.75))
  } : null;

  const moonCount = Math.min(MAX_MOONS, Math.floor(random() * (def.moonMax + 1)));
  const moons = [];
  let scale = Math.max(2.2, ring ? ring.outerScale + 0.6 : 2.2) + between(random, 0, 1);
  for (let i = 0; i < moonCount; i++) {
    scale += between(random, 0.8, 1.6);
    moons.push({
      id: `m${i + 1}`,
      radiusScale: r3(between(random, 0.08, 0.22)),
      orbitScale: r3(scale),
      // Slow, stately drift: about 1 to 3.5 hours per orbit.
      orbitSpeed: r6(between(random, 0.0005, 0.0018) * (random() < 0.15 ? -1 : 1)),
      phase: r3(random() * TAU),
      color: pick(random, ['#b9b4ac', '#9b9690', '#cfc8bd'])
    });
  }
  return { colorA, colorB, ring, moons };
}

function buildPlanet(systemID, index, type, radius, orbitRadius, random) {
  const seed = Math.imul(hashString(`${systemID}:planet:${index}`) ^ Math.floor(random() * 4294967296), 2654435761) >>> 0;
  return {
    id: `p${index + 1}`,
    name: `${systemID} ${String.fromCharCode(98 + index)}`,
    type,
    seed,
    radius: r3(radius),
    orbitRadius: r3(orbitRadius),
    orbitSpeed: orbitSpeed(orbitRadius),
    phase: r3(random() * TAU),
    axialTilt: r3(between(random, -0.5, 0.5)),
    // Spin in radians per second: a slow, stately rotation.
    rotationSpeed: r6(between(random, 0.01, 0.06) * (random() < 0.1 ? -1 : 1)),
    ...appearance(type, seed)
  };
}

const MIN_FIELD_GAP = L(1000);

function buildFields(random, star, planets, count) {
  const gaps = [];
  if (!planets.length) {
    const lo = star.radius * 2.5;
    gaps.push([lo, lo + L(20000)]);
  } else {
    for (let k = 0; k <= planets.length; k++) {
      const lo = k === 0 ? star.radius * 2
        : planets[k - 1].orbitRadius + planets[k - 1].radius * 1.5;
      const hi = k < planets.length
        ? planets[k].orbitRadius - planets[k].radius * 1.5
        : planets[planets.length - 1].orbitRadius + L(7500);
      if (hi - lo >= MIN_FIELD_GAP) gaps.push([lo, hi]);
    }
  }
  for (let i = gaps.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [gaps[i], gaps[j]] = [gaps[j], gaps[i]];
  }
  const fields = [];
  for (const [lo, hi] of gaps.slice(0, Math.min(count, MAX_FIELDS))) {
    const width = (hi - lo) * between(random, 0.35, 0.6);
    const inner = between(random, lo, hi - width);
    fields.push({
      name: '',
      innerRadius: r3(inner),
      outerRadius: r3(inner + width),
      thickness: r3(clamp(width * 0.08, L(25), L(300))),
      count: Math.round(clamp(width / 40, 800, 3000)),
      // Rocks are 1 to 4 ship lengths wide.
      rockSize: r3(between(random, L(1), L(4))),
      seed: Math.floor(random() * 4294967296) >>> 0,
      color: pick(random, ['#8a8178', '#7b756e', '#9a8f80'])
    });
  }
  fields.sort((a, b) => a.innerRadius - b.innerRadius);
  fields.forEach((f, i) => { f.id = `a${i + 1}`; f.name = `Asteroid field ${i + 1}`; });
  return fields;
}

export function generateSystem(systemID, { seed = defaultSeed(systemID), params = {} } = {}) {
  if (typeof systemID !== 'string' || !systemID.trim()) {
    throw new Error('generateSystem needs a nonempty system ID.');
  }
  const p = sanitizeParams(params);
  const random = rng(seed);

  const starType = p.starType === 'random' ? pick(random, STAR_TYPE_IDS) : p.starType;
  const starDef = STAR_TYPES[starType];
  const star = {
    type: starType,
    radius: r3(range(random, starDef.radius) * p.starSize),
    color: starDef.color,
    luminosity: starDef.luminosity
  };

  const pool = choosePool(random, p.planetTypeCount);
  const planets = [];
  // The first planet starts well clear of the star's surface.
  let orbit = star.radius * 2.4 + between(random, L(1000), L(3000));
  let previousRadius = 0;

  for (let i = 0; i < p.planetCount; i++) {
    const fraction = p.planetCount > 1 ? i / (p.planetCount - 1) : 0.5;
    const type = pickType(random, pool, fraction);
    const radius = range(random, PLANET_TYPES[type].radius) * p.planetSize;
    // Neighbors are separated by at least several planet radii.
    orbit += i === 0 ? radius : previousRadius + radius + between(random, L(2000), L(7000));
    planets.push(buildPlanet(systemID, i, type, radius, orbit, random));
    previousRadius = radius;
  }

  return {
    schema: SOLAR_SYSTEM_SCHEMA,
    id: systemID,
    name: systemID,
    seed: seed >>> 0,
    locked: false,
    params: p,
    star,
    planets,
    asteroidFields: buildFields(random, star, planets, p.asteroidFields)
  };
}

const clone = value => JSON.parse(JSON.stringify(value));

export function editStar(system, changes = {}) {
  if (system.locked) return { ok: false, message: 'This system is locked.' };
  const next = clone(system);
  if (changes.type !== undefined) {
    if (!STAR_TYPE_IDS.includes(changes.type)) return { ok: false, message: 'Unknown star type.' };
    const def = STAR_TYPES[changes.type];
    next.star.type = changes.type;
    next.star.color = def.color;
    next.star.luminosity = def.luminosity;
  }
  if (changes.radius !== undefined) {
    if (!finite(changes.radius)) return { ok: false, message: 'Star radius must be a number.' };
    next.star.radius = r3(clamp(changes.radius, STAR_RADIUS_MIN, STAR_RADIUS_MAX));
  }
  const minOrbit = next.star.radius * 1.6;
  for (const planet of next.planets) {
    if (planet.orbitRadius < minOrbit) {
      planet.orbitRadius = r3(minOrbit);
      planet.orbitSpeed = orbitSpeed(planet.orbitRadius);
    }
  }
  return { ok: true, system: next };
}

export function editPlanet(system, planetID, changes = {}) {
  if (system.locked) return { ok: false, message: 'This system is locked.' };
  const next = clone(system);
  const planet = next.planets.find(p => p.id === planetID);
  if (!planet) return { ok: false, message: `Unknown planet ${planetID}.` };

  if (changes.type !== undefined) {
    if (!PLANET_TYPE_IDS.includes(changes.type)) return { ok: false, message: 'Unknown planet type.' };
    if (changes.type !== planet.type) {
      planet.type = changes.type;
      Object.assign(planet, appearance(planet.type, planet.seed));
    }
  }
  if (changes.radius !== undefined) {
    if (!finite(changes.radius)) return { ok: false, message: 'Planet radius must be a number.' };
    const def = PLANET_TYPES[planet.type];
    planet.radius = r3(clamp(changes.radius, def.radius[0] * LIMITS.planetSize.min, def.radius[1] * LIMITS.planetSize.max));
  }
  if (changes.orbitRadius !== undefined) {
    if (!finite(changes.orbitRadius)) return { ok: false, message: 'Orbit radius must be a number.' };
    planet.orbitRadius = r3(clamp(changes.orbitRadius, next.star.radius * 1.6, ORBIT_RADIUS_MAX));
    planet.orbitSpeed = orbitSpeed(planet.orbitRadius);
  }
  next.planets.sort((a, b) => a.orbitRadius - b.orbitRadius);
  return { ok: true, system: next };
}

export function systemExtent(system) {
  let extent = system.star.radius * 3;
  for (const p of system.planets) {
    const moonReach = p.moons.reduce((m, moon) => Math.max(m, moon.orbitScale), p.ring ? p.ring.outerScale : 1.5);
    extent = Math.max(extent, p.orbitRadius + p.radius * moonReach);
  }
  for (const f of system.asteroidFields) extent = Math.max(extent, f.outerRadius + f.thickness);
  return r3(extent);
}

// Returns true, or an error string. Never mutates.
export function validateSystem(system) {
  const bad = message => message;
  if (!system || typeof system !== 'object' || Array.isArray(system)) return bad('System must be an object.');
  if (system.schema !== SOLAR_SYSTEM_SCHEMA) return bad('Unsupported solar system schema.');
  if (typeof system.id !== 'string' || !system.id.trim()) return bad('System ID is missing.');
  if (typeof system.name !== 'string') return bad('System name is missing.');
  if (!Number.isInteger(system.seed) || system.seed < 0 || system.seed > 4294967295) return bad('Invalid system seed.');
  if (typeof system.locked !== 'boolean') return bad('System lock flag is missing.');

  const s = system.star;
  if (!s || !STAR_TYPE_IDS.includes(s.type) || !finite(s.radius) || s.radius < STAR_RADIUS_MIN || s.radius > STAR_RADIUS_MAX
    || !HEX.test(s.color) || !finite(s.luminosity) || s.luminosity <= 0 || s.luminosity > 20) return bad('Invalid star.');

  if (!Array.isArray(system.planets) || system.planets.length > MAX_PLANETS) return bad('Invalid planet list.');
  const ids = new Set();
  for (const p of system.planets) {
    if (!p || typeof p.id !== 'string' || ids.has(p.id)) return bad('Planet IDs must be unique strings.');
    ids.add(p.id);
    if (typeof p.name !== 'string' || !PLANET_TYPE_IDS.includes(p.type)) return bad(`Invalid planet ${p.id}.`);
    for (const key of ['radius', 'orbitRadius', 'orbitSpeed', 'phase', 'axialTilt', 'rotationSpeed']) {
      if (!finite(p[key])) return bad(`Planet ${p.id} field ${key} is invalid.`);
    }
    if (p.radius <= 0 || p.radius > PLANET_RADIUS_MAX || p.orbitRadius < s.radius || p.orbitRadius > ORBIT_RADIUS_MAX) return bad(`Planet ${p.id} size or orbit is out of range.`);
    if (!Number.isInteger(p.seed) || !HEX.test(p.colorA) || !HEX.test(p.colorB)) return bad(`Planet ${p.id} appearance is invalid.`);
    if (p.ring !== null) {
      const r = p.ring;
      if (!r || !finite(r.innerScale) || !finite(r.outerScale) || r.innerScale < 1 || r.outerScale <= r.innerScale
        || r.outerScale > 6 || !HEX.test(r.color) || !finite(r.opacity) || r.opacity < 0 || r.opacity > 1) return bad(`Planet ${p.id} ring is invalid.`);
    }
    if (!Array.isArray(p.moons) || p.moons.length > MAX_MOONS) return bad(`Planet ${p.id} moon list is invalid.`);
    for (const m of p.moons) {
      if (!m || typeof m.id !== 'string' || !finite(m.radiusScale) || m.radiusScale <= 0 || m.radiusScale > 0.5
        || !finite(m.orbitScale) || m.orbitScale < 1.5 || m.orbitScale > 20 || !finite(m.orbitSpeed)
        || !finite(m.phase) || !HEX.test(m.color)) return bad(`Planet ${p.id} has an invalid moon.`);
    }
  }

  if (!Array.isArray(system.asteroidFields) || system.asteroidFields.length > MAX_FIELDS) return bad('Invalid asteroid field list.');
  for (const f of system.asteroidFields) {
    if (!f || typeof f.id !== 'string' || !finite(f.innerRadius) || !finite(f.outerRadius) || f.innerRadius <= 0
      || f.outerRadius <= f.innerRadius || !finite(f.thickness) || f.thickness <= 0
      || !Number.isInteger(f.count) || f.count < 0 || f.count > 5000 || !finite(f.rockSize) || f.rockSize <= 0
      || !Number.isInteger(f.seed) || !HEX.test(f.color)) return bad('An asteroid field is invalid.');
  }

  const p = system.params;
  if (!p || sanitizeParams(p).planetCount === undefined) return bad('Generation parameters are missing.');
  return true;
}
