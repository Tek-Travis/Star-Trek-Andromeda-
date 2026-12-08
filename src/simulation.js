import { ship, keys, TILT_Y, GALAXY_RADIUS, GALAXY_SCALE } from './state.js';
import { getAutopilotInput, updateDiscovery } from './navigation.js';
import { CONSOLE_SFX, unlockConsoleAudio } from './consoles/lcarsHost.js';
import { getEffectiveDriveThrustMultipliers } from './driveTuning.js';

/**
 * Flight simulation - Cargo migration version + solar-system environment.
 *
 * STAGED REPLACEMENT: use with the matching ship.js v3, Cargo, navigation,
 * state, UI, Engineering, and main.js replacements. The old navigation/main
 * resource gates must also be removed before the coordinated set is activated.
 *
 * Owns manual/autopilot motion, turning/banking/damping, the outer-map boundary,
 * traveled-segment discovery checks, and visual scan timing. Future galaxy
 * hazards/encounters can detect interactions here and submit outcomes through
 * the appropriate ship/world commands; none are added by this replacement.
 *
 * Does NOT consume resources, block flight for food depletion, update resource
 * meters, initialize ship systems, or advance Cargo/the central store.
 * main.js separately schedules updateShipSystems(dt), which advances Cargo.
 * Food consequences remain a future explicit gameplay decision, not an implicit
 * flight lock. Reactor fuel/power coupling to flight is not invented here.
 *
 * showToast() remains a legacy presentation bridge for callers. Actual ship
 * events and persistent history are owned elsewhere. No galaxy.js changes.
 * main.js owns timestep policy; its existing normal cap is 0.05 seconds.
 *
 * Galaxy scale:
 *   state.js GALAXY_SCALE enlarges the map. Galaxy thrust is multiplied by the
 *   same number, so the ship crosses the bigger map in the same time as before
 *   (thrust, speed, and distance all scale together). This is a scale test, not
 *   the final warp system.
 *
 * Environments:
 *   update(dt) with no options behaves exactly as the galaxy-map version did.
 *   update(dt, { environment: 'solar-system', boundaryRadius, speedScale,
 *                autopilot })
 *   uses the same turning, banking, and damping, but:
 *     - never uses the galaxy autopilot; instead it calls options.autopilot()
 *       if given. That function returns { ax, ay, stop } or null, in the same
 *       form as the galaxy autopilot,
 *     - never runs galaxy discovery (ship.x / ship.y are measured from the
 *       star there, not in galaxy coordinates),
 *     - applies a hard outer boundary at boundaryRadius, removing outward
 *       velocity, instead of the soft galaxy boundary.
 *
 * Distance-scaled speed (solar system only):
 *   Solar systems are about a million units across, so thrust is multiplied
 *   by a speed scale. main.js computes the scale each frame from the ship's
 *   distance to the nearest body: fast in open space, slow near a planet.
 *   options.speedScale is the target. The value actually applied is smoothed
 *   (about one second, in log space) so speed changes feel gradual, and it is
 *   readable through getSystemSpeedScale() so the autopilot can use the same
 *   number. At scale 1 the terminal speed is about BASE_TERMINAL_SPEED units/s.
 *   Boost is a modest multiplier inside a system, not the galaxy value.
 */
export const GALAXY_SIMULATION_VERSION = 3;
export const SIMULATION_ENVIRONMENT_VERSION = 3;

// Approximate terminal speed at thrust 500 against the 2.4/s damping, in
// units per second. The exact value depends slightly on the frame time
// (about 183 units/s at 20 frames per second, 205 at 60).
export const BASE_TERMINAL_SPEED = 500 / 2.4;

const BASE_THRUST = 500;
const GALAXY_BOOST_THRUST = 10000;
const SPEED_SCALE_SECONDS = 1;
const MIN_SPEED_SCALE = 1e-3;
const MAX_SPEED_SCALE = 1e3;

let systemSpeedScale = 1;
let systemSpeedScaleReady = false;
let wasGalaxyBoosting = false;
let wasBlockedSystemWarp = false;

export function getSystemSpeedScale() {
  return systemSpeedScale;
}

// Called when entering or leaving a system so the first frame starts at the
// target scale instead of easing from a stale value.
export function resetSystemSpeedScale() {
  systemSpeedScale = 1;
  systemSpeedScaleReady = false;
  wasBlockedSystemWarp = false;
}

// Retained for compatibility with old imports. No station docking is supported.
export let dockedBase = null;

export function showToast(message) {
  const element = document.getElementById('toast');
  if (!element) return;
  element.textContent = String(message);
  element.style.opacity = '1';
  clearTimeout(element._t);
  element._t = setTimeout(() => { element.style.opacity = '0'; }, 2400);
}
export function triggerScan() {
  ship.scanTimer = 2.2;
  unlockConsoleAudio();
  CONSOLE_SFX.scanStart();
  // A visual pulse does not grant discovery, cargo, or target information.
  showToast('Subspace scan pulse emitted.');
}

function disableLegacyStationUI() {
  dockedBase = null;
  ship.miningTarget = null;
  const panel = document.getElementById('starbase-panel');
  if (panel) panel.style.display = 'none';
  for (const id of ['btn-refuel', 'btn-tank', 'btn-crew']) {
    const button = document.getElementById(id);
    if (!button) continue;
    button.onclick = null;
    button.disabled = true;
  }
}
// Compatibility cleanup only: no mining, docking, or inventory side effects.
disableLegacyStationUI();
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', disableLegacyStationUI, { once: true });
}

function smoothSpeedScale(target, dt) {
  const wanted = Number.isFinite(target) && target > 0
    ? Math.min(MAX_SPEED_SCALE, Math.max(MIN_SPEED_SCALE, target))
    : 1;

  if (!systemSpeedScaleReady) {
    systemSpeedScale = wanted;
    systemSpeedScaleReady = true;
    return;
  }

  const blend = 1 - Math.exp(-dt / SPEED_SCALE_SECONDS);
  systemSpeedScale = Math.exp(
    Math.log(systemSpeedScale)
    + (Math.log(wanted) - Math.log(systemSpeedScale)) * blend
  );
}

export function update(dt, options = {}) {
  disableLegacyStationUI();
  if (!Number.isFinite(dt) || dt <= 0) return;

  const inSystem = options?.environment === 'solar-system';
  const boundary = inSystem
    && Number.isFinite(options.boundaryRadius)
    && options.boundaryRadius > 0
    ? options.boundaryRadius
    : GALAXY_RADIUS;

  // Smooth the speed scale before the autopilot reads it.
  if (inSystem) {
    smoothSpeedScale(options.speedScale, dt);
  } else {
    systemSpeedScale = 1;
    systemSpeedScaleReady = false;
  }

  const previousPosition = { x: ship.x, y: ship.y };
  let ax = 0, ay = 0;
  if (keys.KeyW || keys.ArrowUp) ay -= 1;
  if (keys.KeyS || keys.ArrowDown) ay += 1;
  if (keys.KeyA || keys.ArrowLeft) ax -= 1;
  if (keys.KeyD || keys.ArrowRight) ax += 1;

  // Navigation cancels a course for ANY manual direction key, even opposing
  // keys with zero net acceleration. Before configuration it returns null.
  // Inside a solar system the course comes from main.js through
  // options.autopilot, never from the galaxy navigation module.
  const autopilot = inSystem
    ? (typeof options.autopilot === 'function' ? options.autopilot() : null)
    : getAutopilotInput();
  const automaticFlight = autopilot !== null && autopilot !== undefined;
  if (automaticFlight) {
    ax = autopilot.ax;
    ay = autopilot.ay;
    if (autopilot.stop) {
      ship.vx = 0;
      ship.vy = 0;
    }
  } else if (ax !== 0 || ay !== 0) {
    const length = Math.hypot(ax, ay);
    ax /= length;
    ay /= length;
  }

  const shiftPressed = Boolean(!automaticFlight
    && (keys.ShiftLeft || keys.ShiftRight)
    && (ax !== 0 || ay !== 0));

  if (inSystem && shiftPressed) {
    if (!wasBlockedSystemWarp) {
      wasBlockedSystemWarp = true;
      showToast('Warp drives are offline inside solar systems — Impulse only.');
    }
  } else {
    wasBlockedSystemWarp = false;
  }

  const boosting = Boolean(!inSystem && shiftPressed);
  if (boosting && !wasGalaxyBoosting) {
    unlockConsoleAudio();
    CONSOLE_SFX.warp();
  }
  wasGalaxyBoosting = boosting;

  const { warpBoostMult, impulseBoostMult } = getEffectiveDriveThrustMultipliers(ship.systems);
  let thrust;
  if (inSystem) {
    thrust = BASE_THRUST * systemSpeedScale * impulseBoostMult;
  } else {
    // The galaxy map is GALAXY_SCALE times larger, so thrust scales with it.
    thrust = (boosting
      ? GALAXY_BOOST_THRUST * warpBoostMult
      : BASE_THRUST * impulseBoostMult) * GALAXY_SCALE;
  }

  if (ax !== 0 || ay !== 0) {
    // Fractional autopilot thrust is essential to matching speed and braking.
    ship.vx += ax * thrust * dt;
    ship.vy += (ay / TILT_Y) * thrust * .65 * dt;
    const targetAngle = Math.atan2(ship.vy * TILT_Y, ship.vx);
    let difference = targetAngle - ship.angle;
    while (difference > Math.PI) difference -= Math.PI * 2;
    while (difference < -Math.PI) difference += Math.PI * 2;
    ship.angle += difference * Math.min(1, dt * 7);
    ship.bank += (Math.max(-.45, Math.min(.45, difference)) - ship.bank)
      * Math.min(1, dt * 6);
  } else {
    ship.bank *= Math.max(0, 1 - dt * 5);
  }

  const damping = Math.max(0, 1 - dt * 2.4);
  ship.vx *= damping;
  ship.vy *= damping;
  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;

  const distance = Math.hypot(ship.x, ship.y);
  if (distance > boundary) {
    if (inSystem) {
      // At system speeds a soft push would overshoot by tens of thousands of
      // units, so hold the ship at the edge and remove outward velocity.
      const nx = ship.x / distance;
      const ny = ship.y / distance;
      ship.x = nx * boundary;
      ship.y = ny * boundary;
      const outward = ship.vx * nx + ship.vy * ny;
      if (outward > 0) {
        ship.vx -= nx * outward;
        ship.vy -= ny * outward;
      }
    } else {
      // Preserve the existing soft galaxy boundary. Not a gravity hazard.
      const correction = Math.min(distance - boundary,
        (distance - boundary) * .5 * dt);
      ship.x -= ship.x / distance * correction;
      ship.y -= ship.y / distance * correction;
    }
  }

  // Discover across the entire segment, including high-speed manual boost.
  // Galaxy discovery only: system coordinates are not galaxy coordinates.
  if (!inSystem) updateDiscovery(previousPosition);
  ship.scanTimer = Math.max(0, (ship.scanTimer || 0) - dt);
}
