/**
 * Deterministic Andromeda Galaxy Lore, 10 Races, & Science Sensor Tags.
 * Pure data module (no THREE, no DOM, no storage mutations).
 *
 * Maps 10 inhabited race systems and 15 uninhabited resource systems across
 * AND-001 .. AND-025, plus Geological / Meteorological / Biological / Signal
 * survey data and simplified Sensor Tags:
 *   { id, name, rarity (1..5), summary, hazard, value }
 */

import { SYSTEM_IDS } from './solarSystemStore.js';
import { hashString, WORLD_SYSTEM_SEED } from './solarSystemGenerator.js';

export const ANDROMEDA_RACES = Object.freeze([
  {
    id: 'vorrak',
    name: 'Vorrak Dominion',
    tier: 'Major',
    maxWarp: 9.95,
    archetype: 'Hostile aggressor',
    leader: 'Warlord Kragoth',
    shipClass: 'Vorrak Dreadnought',
    tradeThreshold: 1,
    specialty: 'Heavy alloys & tactical ordnance',
    greeting: 'You have crossed into Dominion space, Milky Way vessel. Identify your intentions quickly.',
    voice: { pitch: 0.72, rate: 0.88 },
    tag: { id: 'ALN-0001', name: 'Vorrak Dominion', rarity: 4, summary: 'Militarized Major Andromeda power operating Warp 9.95 dreadnoughts.', hazard: 'Hostile patrols', value: 0 }
  },
  {
    id: 'silth',
    name: 'Silth Enclave',
    tier: 'Major',
    maxWarp: 9.95,
    archetype: 'Xenophobe',
    leader: 'The Warden Sethis',
    shipClass: 'Silth Watcher',
    tradeThreshold: 2,
    specialty: 'Harmonic shield lattices',
    greeting: 'Outsiders are tolerated only at sensor perimeter. Speak briefly and keep weapons cold.',
    voice: { pitch: 0.85, rate: 0.84 },
    tag: { id: 'ALN-0002', name: 'Silth Enclave', rarity: 4, summary: 'Secretive Major enclave guarding ancient frontier vaults.', hazard: 'Sensor jamming', value: 0 }
  },
  {
    id: 'tessarii',
    name: 'Tessarii Exchange',
    tier: 'Major',
    maxWarp: 9.95,
    archetype: 'Open to trade',
    leader: 'Broker Ilya-Tess',
    shipClass: 'Tessarii Merchantman',
    tradeThreshold: 0,
    specialty: 'Exotic minerals & universal barter',
    greeting: 'Welcome, Starfleet wanderers! The Exchange always values rare Milky Way telemetry and honest trade.',
    voice: { pitch: 1.15, rate: 1.05 },
    tag: { id: 'ALN-0003', name: 'Tessarii Exchange', rarity: 3, summary: 'Cosmopolitan Major trade guild spanning dozens of sectors.', hazard: 'None', value: 0 }
  },
  {
    id: 'elythri',
    name: 'Elythri Accord',
    tier: 'Major',
    maxWarp: 9.95,
    archetype: 'Peaceful diplomat',
    leader: 'Envoy Aelwen',
    shipClass: 'Elythri Envoy',
    tradeThreshold: 0,
    specialty: 'Medical isotopes & astrometric charts',
    greeting: 'Peace to the U.S.S. Causality. Your arrival from another galaxy is an honor to witness.',
    voice: { pitch: 1.24, rate: 0.94 },
    tag: { id: 'ALN-0004', name: 'Elythri Accord', rarity: 3, summary: 'Diplomatic Major alliance dedicated to science and mutual aid.', hazard: 'None', value: 0 }
  },
  {
    id: 'halcyon',
    name: 'Halcyon Combine',
    tier: 'Major',
    maxWarp: 9.95,
    archetype: 'Economic conquerors',
    leader: 'Chancellor Marivel',
    shipClass: 'Halcyon Consortium',
    tradeThreshold: 1,
    specialty: 'Refined antimatter & luxury stores',
    greeting: 'The Combine offers stability, credit, and refined fuel—for partners who respect our contracts.',
    voice: { pitch: 0.96, rate: 0.92 },
    tag: { id: 'ALN-0005', name: 'Halcyon Combine', rarity: 4, summary: 'Wealthy Major trade syndicate exercising quiet economic hegemony.', hazard: 'Debt leverage', value: 0 }
  },
  {
    id: 'brindle',
    name: 'Brindle Traders',
    tier: 'Minor',
    maxWarp: 2.5,
    archetype: 'Merchant haulers',
    leader: 'Captain Pell',
    shipClass: 'Brindle Hauler',
    tradeThreshold: 0,
    specialty: 'Preserved rations & dry goods',
    greeting: 'Hail there, shiny vessel! Need fresh provisions or star-sector gossip? Pell has both.',
    voice: { pitch: 1.12, rate: 1.08 },
    tag: { id: 'ALN-0006', name: 'Brindle Traders', rarity: 2, summary: 'Friendly Minor convoy fleet hauling food and frontier supplies.', hazard: 'None', value: 0 }
  },
  {
    id: 'ondrin',
    name: 'Ondrin Collective',
    tier: 'Minor',
    maxWarp: 2.5,
    archetype: 'Energy producers',
    leader: 'Foreman Ondra',
    shipClass: 'Ondrin Barge',
    tradeThreshold: 0,
    specialty: 'Cryogenic deuterium & EPS cells',
    greeting: 'Ondrin reactors run hot and steady. If your deuterium tanks are light, step up to the manifold.',
    voice: { pitch: 0.88, rate: 0.96 },
    tag: { id: 'ALN-0007', name: 'Ondrin Collective', rarity: 2, summary: 'Industrious Minor cooperative harvesting nebular deuterium.', hazard: 'Thermal plasma vents', value: 0 }
  },
  {
    id: 'verdane',
    name: 'Verdane Growers',
    tier: 'Minor',
    maxWarp: 2.5,
    archetype: 'Food producers',
    leader: 'Matron Verda',
    shipClass: 'Verdane Bio-Freighter',
    tradeThreshold: 0,
    specialty: 'Fresh hydroponic food & botanicals',
    greeting: 'May your decks stay green, travelers. Our orbital agri-domes have fresh harvest to spare.',
    voice: { pitch: 1.08, rate: 0.9 },
    tag: { id: 'ALN-0008', name: 'Verdane Growers', rarity: 2, summary: 'Agrarian Minor federation cultivating orbital bio-gardens.', hazard: 'Bio-quarantine checks', value: 0 }
  },
  {
    id: 'grasp',
    name: 'Grasp Syndicate',
    tier: 'Minor',
    maxWarp: 2.5,
    archetype: 'Luxury arms & repair guild',
    leader: 'Magnate Voss',
    shipClass: 'Grasp Courier',
    tradeThreshold: 1,
    specialty: 'Precision repair plates & torpedoes',
    greeting: 'Top-grade hull alloy and custom ordnance cost top credit, Captain. Quality never comes cheap.',
    voice: { pitch: 0.92, rate: 1.02 },
    tag: { id: 'ALN-0009', name: 'Grasp Syndicate', rarity: 3, summary: 'Profit-driven Minor guild crafting high-grade ship gear.', hazard: 'Price markups', value: 0 }
  },
  {
    id: 'scrap',
    name: 'Scrap Clans',
    tier: 'Minor',
    maxWarp: 2.5,
    archetype: 'Junkyard scrappers',
    leader: 'Boss Rattle',
    shipClass: 'Scrap Skiff',
    tradeThreshold: 0,
    specialty: 'Cheap salvage & patched hulls',
    greeting: 'Ey! That sleek saucer looks way too clean! Need cheap bulk alloy or salvaged torp casings?',
    voice: { pitch: 1.28, rate: 1.12 },
    tag: { id: 'ALN-0010', name: 'Scrap Clans', rarity: 2, summary: 'Resourceful Minor scavengers trading low-cost salvage.', hazard: 'Unstable debris', value: 0 }
  }
]);

const MINERALS = [
  ['MIN-0012', 'Valdrite Ore', 2, 'Dense blue-grey silicate ore prized for hull bulkhead reinforcement.', 'Low radiation', 120],
  ['MIN-0024', 'Kestrelite Vein', 1, 'Common conductive iron-nickel lattice found in rocky crusts.', 'None', 35],
  ['MIN-0039', 'Cinder Quartz', 2, 'Thermal-resistant volcanic crystal useful in EPS regulators.', 'High heat', 95],
  ['MIN-0058', 'Aetherium Shard', 4, 'Resonant quantum-active mineral emitting faint subspace harmonics.', 'Subspace static', 460],
  ['MIN-0071', 'Cryo-Beryl', 2, 'Sub-zero crystalline lattice ideal for deuterium containment.', 'Cryogenic burn', 110],
  ['MIN-0086', 'Tachyonite', 5, 'Exceedingly rare chronometric mineral tied to ancient Andromeda tech.', 'Temporal shear', 980],
  ['MAT-0104', 'Duranium Slag', 1, 'Unrefined metallic alloy suitable for emergency patch plating.', 'None', 40],
  ['MAT-0118', 'Polynitride Mesh', 3, 'High-tensile layered ceramic alloy formed under tectonic pressure.', 'Toxic dust', 240],
  ['RES-0205', 'Deuterium Clathrate', 1, 'Frozen heavy hydrogen trapped in subsurface ice shelves.', 'Pressurized pockets', 55],
  ['RES-0219', 'Antiproton Condensate', 4, 'Exotic high-energy pocket suitable for warp core fueling.', 'Hard gamma flux', 520]
];

const FLORA_FAUNA = [
  ['PLA-0301', 'Lumen Lichen', 1, 'Bioluminescent extremophile moss thriving on twilight ridges.', 'None', 25],
  ['PLA-0314', 'Ironroot Kelp', 2, 'Silicate-rich oceanic kelp synthesizing strong organic fibers.', 'Mild toxin', 85],
  ['PLA-0327', 'Vortex Fern', 3, 'Wind-pollinated highland fern anchoring volatile canyon soil.', 'Spores', 210],
  ['PLA-0342', 'Aether Bloom', 5, 'Rare crystalline orchid metabolizing subspace background radiation.', 'Hallucinogenic pollen', 840],
  ['ANI-0405', 'Glimmer Swarm', 1, 'Harmless airborne micro-insects forming glowing dusk ribbons.', 'None', 18],
  ['ANI-0419', 'Basalt Crawler', 2, 'Armored six-limbed crustacean grazing thermal mineral vents.', 'Acidic secretion', 90],
  ['ANI-0433', 'Sky Manta', 3, 'Gas-giant aerial filter feeder riding upper-troposphere jet streams.', 'Electrical discharge', 260],
  ['ANI-0448', 'Phase Leviathan', 5, 'Colossal pelagic organism exhibiting natural subspace shielding.', 'Predatory', 1150]
];

const UNINHABITED_FLAVORS = [
  'Rich Mineral Belt',
  'Cryogenic Deuterium Pocket',
  'Ancient Ruin Traces',
  'Quiet Frontier System',
  'High-Energy Dust Cloud'
];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = t + Math.imul(t ^ (t >>> 7), 61 | t) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function collectionMethod(rarity) {
  if (rarity <= 2) return 'Beam up from orbit (bulk)';
  if (rarity === 3) return 'Away team required (standard)';
  if (rarity === 4) return 'Away team required (extended)';
  return 'Away team required (high-risk expedition)';
}

function tagObj([id, name, rarity, summary, hazard, value]) {
  return {
    id,
    name,
    rarity,
    collection: collectionMethod(rarity),
    summary,
    hazard,
    value
  };
}

function buildSystemFactionMap() {
  const ids = [...SYSTEM_IDS];
  const random = rng(WORLD_SYSTEM_SEED ^ 0x51a7c0de);
  // Deterministic shuffle of the 25 systems; first 10 host the 10 Andromeda races.
  for (let i = ids.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  const map = new Map();
  ANDROMEDA_RACES.forEach((race, idx) => {
    map.set(ids[idx], race);
  });
  return map;
}

const FACTION_BY_SYSTEM = buildSystemFactionMap();

export function getSystemFaction(systemID) {
  return FACTION_BY_SYSTEM.get(systemID) || null;
}

export function getFactionHomeSystem(raceId) {
  for (const [sysId, race] of FACTION_BY_SYSTEM.entries()) {
    if (race.id === raceId) return sysId;
  }
  return null;
}

export function getSystemClassification(systemID) {
  const faction = getSystemFaction(systemID);
  if (faction) {
    return {
      inhabited: true,
      faction,
      label: `${faction.name} (${faction.tier})`
    };
  }
  const idx = hashString(`uninhabited:${systemID}`) % UNINHABITED_FLAVORS.length;
  return {
    inhabited: false,
    faction: null,
    label: `Uninhabited · ${UNINHABITED_FLAVORS[idx]}`
  };
}

export function getSystemSignalSurvey(systemID, system) {
  const faction = getSystemFaction(systemID);
  const random = rng(hashString(`sig:${systemID}`) ^ WORLD_SYSTEM_SEED);
  const artifactChance = random();
  const anomalyStrength = Math.round(15 + random() * 80);

  if (faction) {
    return {
      signalType: 'Subspace Civilization Beacon',
      source: `${faction.name} — ${faction.shipClass} Patrols`,
      frequency: `${(412 + random() * 180).toFixed(2)} MHz`,
      encryption: faction.id === 'silth' || faction.id === 'vorrak' ? 'Encrypted Military Band' : 'Standard Trade & Hail Band',
      hailAvailable: true,
      anomalyTag: faction.tag,
      notes: `Active subspace traffic coordinated by ${faction.leader}. ${faction.archetype}.`
    };
  }

  const pickRes = tagObj(MINERALS[Math.floor(random() * MINERALS.length)]);
  return {
    signalType: artifactChance < 0.25 ? 'Faint Ancient Resonance' : 'Natural Stellar & Belt Emissions',
    source: artifactChance < 0.25 ? 'Uncharted Precursor Echo' : `${system?.asteroidFields?.length ? 'Asteroid Belt Magnetics' : 'Solar Corona'}`,
    frequency: `${(104 + random() * 240).toFixed(2)} MHz`,
    encryption: 'Unmodulated',
    hailAvailable: false,
    anomalyTag: pickRes,
    strengthPct: anomalyStrength,
    notes: artifactChance < 0.25
      ? 'Weak harmonic echo detected near orbital plane; requires close-range planetary survey.'
      : 'No warp-capable civilization beacons detected in this sector.'
  };
}

export function getPlanetSurvey(systemID, planet, planetIndex) {
  const pType = String(planet?.type || 'rocky').toLowerCase();
  const seed = hashString(`survey:${systemID}:${planet?.id || planetIndex}:${pType}`) ^ WORLD_SYSTEM_SEED;
  const random = rng(seed);

  const isGas = pType.includes('gas') || pType.includes('ice-giant');
  const isHot = pType === 'lava' || pType === 'desert';
  const isLife = pType === 'ocean' || pType === 'rocky';

  // Pick 2 geological tags deterministically
  const minIdxA = Math.floor(random() * MINERALS.length);
  let minIdxB = Math.floor(random() * MINERALS.length);
  if (minIdxB === minIdxA) minIdxB = (minIdxA + 3) % MINERALS.length;
  const geoTags = [tagObj(MINERALS[minIdxA]), tagObj(MINERALS[minIdxB])];

  // Geology
  const tectonics = isGas
    ? 'Metallic-hydrogen fluid core (no solid crust)'
    : isHot
      ? 'Hyper-active mantle plumes & basaltic rift zones'
      : pType === 'ice'
        ? 'Cryo-silicate crust over subsurface brine mantle'
        : 'Stable silicate-iron plate tectonics';

  const geo = {
    crust: tectonics,
    gravityG: (isGas ? 1.8 + random() * 1.6 : 0.45 + random() * 0.95).toFixed(2) + ' g',
    magneticField: (random() > 0.3 ? 'Strong (' : 'Weak (') + Math.round(18 + random() * 82) + ' μT)',
    tags: geoTags
  };

  // Meteorology
  const atmosphereByType = {
    lava: 'Sulfur dioxide, CO2 & silicate vapor',
    barren: 'Trace argon / near-vacuum exosphere',
    desert: 'Thin nitrogen-CO2 with silicate dust',
    rocky: 'Nitrogen-oxygen / trace carbon dioxide',
    ocean: 'Dense nitrogen-oxygen & water vapor',
    ice: 'Cold nitrogen-methane haze',
    'gas-giant': 'Hydrogen-helium bands & ammonia clouds',
    'ice-giant': 'Hydrogen, helium & methane ice storms'
  };
  const met = {
    atmosphere: atmosphereByType[pType] || 'Mixed nitrogen-methane envelope',
    surfaceTempK: isHot ? `${Math.round(420 + random() * 580)} K` : pType === 'ice' || isGas ? `${Math.round(65 + random() * 140)} K` : `${Math.round(255 + random() * 65)} K`,
    pressureAtm: pType === 'barren' ? '< 0.01 atm' : isGas ? `${Math.round(120 + random() * 800)} atm (core)` : `${(0.35 + random() * 2.2).toFixed(2)} atm`,
    windSpeed: isGas ? `${Math.round(240 + random() * 620)} km/h` : pType === 'barren' ? '0 km/h' : `${Math.round(12 + random() * 110)} km/h`,
    weatherHazard: isHot ? 'Severe thermal & ash shear' : isGas ? 'Violent cyclonic shear' : pType === 'barren' ? 'Unshielded solar radiation' : 'Moderate seasonal fronts'
  };

  // Biology
  let bioTags = [];
  let biosphereStatus = 'Sterile — no complex organic signatures detected.';
  if (isLife || (pType === 'ice' && random() > 0.45) || (pType === 'gas-giant' && random() > 0.55)) {
    const bioA = tagObj(FLORA_FAUNA[Math.floor(random() * 4)]);
    const bioB = tagObj(FLORA_FAUNA[4 + Math.floor(random() * 4)]);
    bioTags = isLife ? [bioA, bioB] : [bioB];
    biosphereStatus = isLife
      ? 'Active biosphere with indigenous flora & fauna signatures.'
      : 'Extremophile or upper-atmosphere bio-signatures confirmed.';
  }

  const faction = getSystemFaction(systemID);
  const bio = {
    status: biosphereStatus,
    habitableClass: pType === 'ocean' || pType === 'rocky' ? 'Class M / K Marginal' : isGas ? 'Class J / T Giant' : 'Sub-habitable',
    settlementNote: faction && (isLife || planetIndex === 0)
      ? `Orbital telemetry shows ${faction.name} outpost beacons.`
      : 'No sentient planetary settlements detected.',
    tags: bioTags
  };

  return {
    planetTag: {
      id: `PLT-${String((planetIndex + 1) + hashString(systemID) % 900).padStart(4, '0')}`,
      name: planet?.name || `${systemID} ${planetIndex + 1}`,
      rarity: isLife ? 3 : 1,
      summary: `${pType.toUpperCase()} world orbiting at ${Math.round(planet?.orbitRadius || 0)} U.`,
      hazard: met.weatherHazard,
      value: isLife ? 300 : 100
    },
    geo,
    met,
    bio
  };
}
