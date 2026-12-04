// Shared galaxy-flight state. Keep this object identity across all modules.
export const TILT_Y = 0.56;

// Galaxy size. GALAXY_SCALE multiplies the original 9,500-unit map.
// Everything that depends on the map (galaxy art, destination positions,
// discovery and arrival distances, radar, camera range) follows this value.
// Test steps: 10, then 100, then higher.
export const GALAXY_SCALE = 100;
export const GALAXY_RADIUS = 9500 * GALAXY_SCALE;

/**
 * Cargo-coordinated state - STAGED migration file.
 * Install with the matching Cargo/ship/Engineering/simulation/navigation/UI/main
 * replacements, not into a partially updated running game.
 *
 * Galaxy motion remains here. Managed ship-system and Cargo quantities live in
 * the central store after initializeShipSystems() runs.
 *
 * There is NO legacy flight-fuel percentage or dilithium field. Reactor fuel is
 * the managed antimatter/deuterium stock owned by ship.js.
 *
 * food is INITIAL PROVISIONING ONLY. ship.js captures it during initialization,
 * then replaces this configurable property with a read-only Cargo getter.
 * No second food stock remains after that handoff. Only Cargo consumes food.
 *
 * systems similarly becomes a read-only view of the managed shipSystems domain.
 * hull remains a legacy view projected by ship.js after managed hull changes.
 * Do not apply hull damage by assigning this field once systems are initialized.
 *
 * Do not import ship.js or cargo.js here; those modules import this state.
 */
export const ship = {
  // Start position scales with the map so the ship begins in the same place.
  x: -3600 * GALAXY_SCALE, y: 2400 * GALAXY_SCALE,
  vx: 0, vy: 0,
  angle: -0.6,
  bank: 0,

  // Startup seed, in the existing percentage-point scale. Cargo takes ownership.
  food: 100,
  hull: 100,

  // Crew roster/assignment ownership is separate; these are current totals only.
  crew: 50,
  maxCrew: 50,

  // Retained input to the existing food-consumption formula during migration.
  efficiency: 1.0,

  // Compatibility fields only. Legacy mining/docking remain disabled.
  miningPower: 1.0,
  scanTimer: 0,
  miningTarget: null,

  // Explicitly initialized and exposed read-only by ship.js, never here.
  systems: null
};

export const keys = {};
