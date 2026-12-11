import './style.css';
import * as THREE from 'three';
import { ship, keys, TILT_Y } from './state.js';
import {
  update as updateGalaxySimulation,
  triggerScan,
  showToast,
  getSystemSpeedScale,
  resetSystemSpeedScale,
  BASE_TERMINAL_SPEED,
  GALAXY_SIMULATION_VERSION,
  SIMULATION_ENVIRONMENT_VERSION
} from './simulation.js';
import { createScene, SCENE_ENVIRONMENT_VERSION } from './scene.js';
import {
  configureNavigation,
  cancelNavigation,
  NAVIGATION_VERSION,
  NAVIGATION_ENTRY_VERSION
} from './navigation.js';
import {
  initializeShipSystems,
  updateShipSystems,
  getShipStore,
  setShipEnvironment,
  connectCrewRepairRoster
} from './ship.js';
import { resolveRepairAssignment } from './crew.js';
import { getSystemFaction } from './andromedaData.js';
import { markRaceContacted } from './diplomacy.js';
import {
  configureExpeditionSaveLoad,
  getExpeditionSaveLoadStatus
} from './saveLoad.js';
import { getSolarSystemStore, SYSTEM_IDS } from './solarSystemStore.js';
import {
  createSolarSystemView,
  planetReach,
  SOLAR_VIEW_VERSION
} from './solarSystemView.js';
import {
  createSolarSystemEditor,
  SOLAR_EDITOR_VERSION
} from './solarSystemEditor.js';
import { systemExtent } from './solarSystemGenerator.js';
import { CONSOLE_SFX, unlockConsoleAudio } from './consoles/lcarsHost.js';
import { onProceduralVisualSettingsChanged } from './proceduralVisualSettings.js';
import { preloadKokoroModel } from './voiceSettings.js';

/**
 * Runtime scheduler - expedition save/load + solar systems.
 *
 * Coordinated installation (all together, not one at a time):
 *   solarSystemGenerator.js, solarSystemStore.js, solarSystemView.js,
 *   solarSystemEditor.js, scene.js, simulation.js, navigation.js,
 *   and this main.js.
 *
 * Leave galaxy.js, state.js, ship.js, Cargo, Engineering, gameStore.js,
 * saveLoad.js, ui.js, uiRenderer.js, HTML, and stylesheet unchanged.
 *
 * HTML continues to load ui.js, which dynamically imports this entry once.
 * Do not add another script tag or animation loop.
 *
 * Scheduling:
 *   updateShipSystems(dt) advances managed ship systems AND Cargo once.
 *   updateGalaxySimulation(dt, options) advances flight. Inside a solar
 *   system it runs without galaxy autopilot or discovery, with a speed
 *   scale chosen here, and with this file's planet autopilot.
 *   stepOrbit(dt) then places the ship if it is in a standard orbit.
 *   solarView.update(dt) advances planet and moon motion.
 *   game.frame() renders/presents the scene.
 *
 * Solar systems (cinematic scale: the ship is 20 units long):
 *   Clicking a star next to the ship calls enterSolarSystem(). The system
 *   comes from the solar system store (generated once, then fixed).
 *   Click a planet to select it. Double-click a planet to fly there. The
 *   ship brakes at a point on its orbit, then is captured into a circular,
 *   prograde standard orbit that follows the planet. The camera switches to
 *   the classic orbit shot. Any manual flight key breaks the orbit.
 *   The top toolbar has Designer and Leave system buttons; F2 also toggles
 *   the designer.
 *
 * Standard orbit: ORBIT_RADIUS_FACTOR planet radii from the planet's center
 *   (half a radius above the surface). A ringed planet is orbited inside its
 *   ring's inner edge, so the ship never sits in the ring.
 *
 * Flight speed in a system scales with distance from the nearest surface:
 *   about a quarter of that distance per second, never below 60 and never
 *   above 15,000 units per second (about a minute to cross a system).
 *
 * Runtime persistence:
 *   Saves explicit flight fields, current personnel totals, existing formula
 *   inputs, and elapsed scene time. Managed food/hull/systems restore through
 *   the store, never through whole-object assignment to ship.
 *   Inside a solar system the saved position is the star's galaxy position
 *   with zero velocity. Loading always returns to the galaxy map.
 *
 * Loading:
 *   Leaves any solar system, clears held keys.
 *   Restores onto the existing ship object.
 *   Resets the frame clock.
 *   Leaves simulation paused.
 *   Does not advance simulation, play historical effects, or catch up offline.
 *
 * Management visibility never automatically pauses or resumes gameplay.
 * P toggles pause during normal gameplay. Hidden tabs do not advance.
 *
 * Restoration is coordinated synchronous work, not a whole-world transaction.
 * The coordinator validates first and attempts recovery on application failure.
 * A failed game loop is not repaired by loading a save.
 */
export const GAME_RUNTIME_VERSION = 8;

const RUNTIME_SAVE_FORMAT = 'andromeda-runtime-state';
const RUNTIME_SAVE_SCHEMA = 1;

// Defensive persistence limits, not gameplay balance or map boundaries.
// These keep imported values within numerically reasonable simulation ranges.
const MAX_FLIGHT_MAGNITUDE = 1e12;
const MAX_HEADING_MAGNITUDE = 1e6;
const MAX_SCAN_SECONDS = 2.2 + 1e-9;

// Solar-system flight tuning (first-pass values).
const SYSTEM_BOUNDARY_SCALE = 1.3;
const SYSTEM_BOUNDARY_PADDING = 20000;
const SPEED_PER_DISTANCE = 0.25;       // units/s of top speed per unit of altitude
const SPEED_MIN = 60;
const SPEED_MAX = 15000;
// Frame-rate dependent: the real terminal speed is a little below
// BASE_TERMINAL_SPEED at typical frame rates.
const TERMINAL_FRACTION = 0.9;
const APPROACH_GAIN = 0.8;

// Standard orbit. Smaller factor = closer to the planet = a bigger planet
// behind the ship. 1.5 is half a planet radius above the surface.
const ORBIT_RADIUS_FACTOR = 1.5;
const ORBIT_RING_GAP = 0.93;           // stay inside a ring's inner edge
const ORBIT_PERIOD_SECONDS = 360;
const ORBIT_RADIUS_SETTLE_SECONDS = 2.5;
const CAPTURE_DISTANCE_FRACTION = 0.1; // of the orbit radius
const CAPTURE_MIN_DISTANCE = 200;
const CAPTURE_MAX_RELATIVE_SPEED = 100;
const DOUBLE_CLICK_MS = 400;

const FLIGHT_FIELDS = Object.freeze([
  'x',
  'y',
  'vx',
  'vy',
  'angle',
  'bank',
  'scanTimer'
]);

const PERSONNEL_FIELDS = Object.freeze([
  'crew',
  'maxCrew',
  'efficiency',
  'miningPower'
]);

const MANUAL_FLIGHT_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight'
]);

const finite = value =>
  typeof value === 'number' && Number.isFinite(value);

const clampNumber = (value, low, high) =>
  Math.min(high, Math.max(low, value));

const plain = value =>
  value !== null
  && typeof value === 'object'
  && !Array.isArray(value)
  && (
    Object.getPrototypeOf(value) === Object.prototype
    || Object.getPrototypeOf(value) === null
  );

let paused = false;
let game = null;
let navigation = null;
let previous = performance.now();
let elapsed = 0;
let loopFailed = false;
let contextMenuCanvas = null;

// Solar-system state.
let environment = 'galaxy';
let currentSystemID = null;
let galaxyReturn = null;
let activeSystem = null;
let systemCourse = null;
let lastPlanetClick = null;
let forceClosing = false;
let solarStore = null;
let solarView = null;
let solarEditor = null;
let systemToolbar = null;
let systemToolbarStyle = null;
let removePlanetPicking = null;
let unsubscribeShipStore = null;
let unsubscribeVisualSettings = null;

const radarPoint = new THREE.Vector3();
const planetRaycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();

function reportError(message, cause) {
  const panel = document.querySelector('#boot-error');

  if (panel) {
    panel.style.display = 'block';
    panel.textContent =
      `${message}\nSee the browser console for details.`;
  }

  console.error(message, cause ?? '');
}

function clearKeys() {
  for (const key in keys) {
    delete keys[key];
  }
}

function managementOpen() {
  return document.querySelector('#hud')?.dataset.managementOpen === 'true'
    || document.querySelector('#ship-management')?.hidden === false;
}

let removeTargetContextMenu = null;

function deepestActiveElement(rootDoc = document) {
  let active = rootDoc?.activeElement ?? null;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active;
}

function isEditingControl(target, event = null) {
  const path = typeof event?.composedPath === 'function' ? event.composedPath() : [];
  for (const node of path) {
    if (node instanceof Element && (node.matches('input, textarea, select') || node.isContentEditable)) {
      return true;
    }
  }

  const deepActive = deepestActiveElement();
  if (
    deepActive instanceof Element
    && (deepActive.matches('input, textarea, select') || deepActive.isContentEditable)
  ) {
    return true;
  }

  if (!(target instanceof Element)) return false;
  if (target.id === 'andromeda-console-dock') return false;

  return Boolean(
    target.closest('input, button, textarea, select')
    || target.isContentEditable
  );
}

function simulationAvailable() {
  return !paused && !document.hidden && !loopFailed;
}

function navigationAvailable() {
  // A course continues while management is open if simulation is running.
  // Supply quantities do not determine navigation permission.
  return simulationAvailable();
}

function preventCanvasContextMenu(event) {
  event.preventDefault();
}

function removeCanvasContextMenuHandler() {
  removeTargetContextMenu?.();
  removeTargetContextMenu = null;

  if (!contextMenuCanvas) return;

  contextMenuCanvas.removeEventListener(
    'contextmenu',
    preventCanvasContextMenu
  );

  contextMenuCanvas = null;
}

const contextRaycaster = new THREE.Raycaster();
const contextPointer = new THREE.Vector2();
const contextProjected = new THREE.Vector3();

function visibleInHierarchy(object) {
  for (let current = object; current; current = current.parent) {
    if (!current.visible) return false;
  }
  return true;
}

function pickGalaxyDestinationAt(canvas, event) {
  if (!game?.destinations?.length || !game.camera) return null;

  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;

  contextPointer.set(
    (event.clientX - rect.left) / rect.width * 2 - 1,
    -(event.clientY - rect.top) / rect.height * 2 + 1
  );

  const cam = game.camera;
  cam.updateMatrixWorld(true);
  for (const d of game.destinations) {
    d.star?.updateWorldMatrix(true, false);
  }

  contextRaycaster.setFromCamera(contextPointer, cam);
  contextRaycaster.near = cam.near;
  contextRaycaster.far = cam.far;

  const byMesh = new Map(game.destinations.map(d => [d.star, d]));
  const hits = contextRaycaster.intersectObjects(
    game.destinations
      .filter(d => d.star && visibleInHierarchy(d.star))
      .map(d => d.star),
    false
  );

  for (const hit of hits) {
    contextProjected.copy(hit.point).project(cam);
    if (
      contextProjected.z >= -1
      && contextProjected.z <= 1
      && contextProjected.x >= -1
      && contextProjected.x <= 1
      && contextProjected.y >= -1
      && contextProjected.y <= 1
    ) {
      const dest = byMesh.get(hit.object);
      if (dest) return dest;
    }
  }
  return null;
}

function installTargetContextMenu(canvas) {
  let rightDown = null;

  const onDown = event => {
    rightDown = event.button === 2
      ? { id: event.pointerId, x: event.clientX, y: event.clientY }
      : null;
  };

  const onUp = event => {
    const start = rightDown;
    rightDown = null;

    if (
      managementOpen()
      || !start
      || start.id !== event.pointerId
      || event.button !== 2
      || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6
    ) {
      return;
    }

    if (environment === 'solar-system' && activeSystem && solarView) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      pointerNDC.set(
        (event.clientX - rect.left) / rect.width * 2 - 1,
        -(event.clientY - rect.top) / rect.height * 2 + 1
      );

      game.camera.updateMatrixWorld(true);
      planetRaycaster.setFromCamera(pointerNDC, game.camera);
      planetRaycaster.far = game.camera.far;

      const planetID = solarView.pick(planetRaycaster);
      if (!planetID) return;

      const planetIndex = activeSystem.planets.findIndex(p => p.id === planetID);
      const planet = planetIndex >= 0 ? activeSystem.planets[planetIndex] : null;
      if (!planet) return;

      window.dispatchEvent(new CustomEvent('andromeda:target-context-menu', {
        detail: {
          id: planet.id,
          kind: 'planet',
          systemID: currentSystemID,
          planetIndex,
          name: planet.name,
          subtitle: `${planet.type || 'Planet'} · ${currentSystemID}`,
          canEnter: false,
          clientX: event.clientX,
          clientY: event.clientY
        }
      }));
      return;
    }

    if (environment === 'galaxy') {
      const dest = pickGalaxyDestinationAt(canvas, event);
      if (!dest) return;

      const canEnter = Boolean(navigation?.canEnter?.(dest.id));
      window.dispatchEvent(new CustomEvent('andromeda:target-context-menu', {
        detail: {
          id: dest.id,
          kind: 'star',
          systemID: dest.id,
          name: dest.id,
          subtitle: canEnter ? 'Star system · In entry range' : 'Star system',
          canEnter,
          clientX: event.clientX,
          clientY: event.clientY
        }
      }));
    }
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);

  return () => {
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointerup', onUp);
  };
}

// ----- solar systems -------------------------------------------------------

function announceEnvironment() {
  window.dispatchEvent(new CustomEvent(
    'andromeda:environment-changed',
    { detail: { environment, systemID: currentSystemID } }
  ));
}

// Ship systems own the managed environment; this only asks them to match.
function setManagedEnvironment(target) {
  const store = getShipStore();
  const current = store.getDomain('shipSystems')?.environment;

  if (current === target) return { ok: true, unchanged: true };

  return setShipEnvironment(target);
}

function syncManagedEnvironment() {
  try {
    const result = setManagedEnvironment(environment);

    if (result?.ok === false) {
      console.warn('Ship environment could not be synchronized:', result);
    }
  } catch (error) {
    console.warn('Ship environment could not be synchronized:', error);
  }
}

function systemBoundary() {
  const extent = activeSystem ? systemExtent(activeSystem) : 5000;
  return extent * SYSTEM_BOUNDARY_SCALE + SYSTEM_BOUNDARY_PADDING;
}

function planetData(id) {
  return activeSystem?.planets.find(p => p.id === id) ?? null;
}

// Bodies for the radar, the camera near plane, and the speed scale.
// radius is the surface; reach includes rings and moons.
function systemBodies() {
  if (!activeSystem || !solarView) return [];

  const bodies = [{
    x: 0,
    y: 0,
    radius: activeSystem.star.radius,
    reach: activeSystem.star.radius,
    color: activeSystem.star.color
  }];

  for (const planet of activeSystem.planets) {
    const position = solarView.getPlanetWorldPosition(planet.id, radarPoint);

    if (position) {
      bodies.push({
        x: position.x,
        y: position.z,
        radius: planet.radius,
        reach: planetReach(planet),
        color: planet.colorB
      });
    }
  }

  return bodies;
}

function systemRadar() {
  if (!activeSystem) return null;

  return {
    extent: systemExtent(activeSystem) * 1.1,
    bodies: systemBodies()
  };
}

// Target flight speed from the distance to the nearest surface, expressed
// as the thrust scale that simulation.js applies.
function systemSpeedScaleTarget() {
  let nearest = Infinity;

  for (const body of systemBodies()) {
    nearest = Math.min(
      nearest,
      Math.hypot(ship.x - body.x, ship.y - body.y) - body.radius
    );
  }

  const speed = clampNumber(
    Math.max(0, nearest) * SPEED_PER_DISTANCE,
    SPEED_MIN,
    SPEED_MAX
  );

  return speed / (BASE_TERMINAL_SPEED * TERMINAL_FRACTION);
}

// ----- planet course: approach, capture, standard orbit ----------------------

function endOrbitPresentation() {
  try {
    game?.setCameraShot?.(null);
    solarView?.setMarkersVisible(true);
  } catch (error) {
    console.warn(error);
  }
}

function cancelSystemCourse(reason = null) {
  if (!systemCourse) return false;

  const wasOrbit = systemCourse.mode === 'orbit';
  systemCourse = null;

  if (wasOrbit) endOrbitPresentation();
  if (reason) showToast(reason);

  return true;
}

// Center-to-ship distance of the standard orbit. A ringed planet is orbited
// inside the ring's inner edge.
function orbitRadiusFor(planet) {
  const factor = planet.ring
    ? Math.min(ORBIT_RADIUS_FACTOR, planet.ring.innerScale * ORBIT_RING_GAP)
    : ORBIT_RADIUS_FACTOR;

  return planet.radius * factor;
}

// The planet's current position and velocity in ship coordinates.
function planetState(planet) {
  const position = solarView.getPlanetWorldPosition(planet.id, radarPoint);
  if (!position) return null;

  const angle = planet.phase + solarView.getTime() * planet.orbitSpeed;
  const speed = planet.orbitRadius * planet.orbitSpeed;

  return {
    x: position.x,
    y: position.z,
    vx: -Math.sin(angle) * speed,
    vy: Math.cos(angle) * speed
  };
}

function navigateToPlanet(id) {
  if (environment !== 'solar-system' || !activeSystem) return false;

  const planet = planetData(id);
  if (!planet) return false;

  if (!simulationAvailable()) {
    showToast('Auto-navigation unavailable while flight is paused.');
    return false;
  }

  for (const key of MANUAL_FLIGHT_CODES) keys[key] = false;

  if (systemCourse?.mode === 'orbit') endOrbitPresentation();

  systemCourse = { planetID: id, mode: 'approach', orbit: null };
  unlockConsoleAudio();
  CONSOLE_SFX.select();
  showToast(`Course set: ${planet.name} (Impulse).`);

  return true;
}

function beginOrbit(planet, state) {
  systemCourse.mode = 'orbit';
  systemCourse.orbit = {
    theta: Math.atan2(ship.y - state.y, ship.x - state.x),
    radius: Math.hypot(ship.x - state.x, ship.y - state.y)
  };

  game.setCameraShot({
    type: 'orbit',
    focus: () => {
      const target = planetData(systemCourse?.planetID);
      const here = target ? planetState(target) : null;

      return here
        ? { x: here.x, y: here.y, radius: target.radius }
        : null;
    }
  });
  solarView.setMarkersVisible(false);

  showToast(
    `Standard orbit established around ${planet.name}. `
    + 'Fly manually to break orbit.'
  );
}

const STAR_KEEP_OUT_RADII = 2.2;
const STAR_WAYPOINT_RADII = 1.25;

// A straight course must not pass through the star. If it would, aim at a
// point just outside a keep-out circle instead, so the ship curves around.
function routeAround(goalX, goalY) {
  const star = activeSystem?.star;
  if (!star) return { x: goalX, y: goalY };

  const keepOut = star.radius * STAR_KEEP_OUT_RADII;
  const waypointRadius = keepOut * STAR_WAYPOINT_RADII;
  const shipDistance = Math.hypot(ship.x, ship.y);

  // Already inside the keep-out circle: head straight out first.
  if (shipDistance < keepOut) {
    const scale = shipDistance > 1e-6 ? waypointRadius / shipDistance : 0;
    return shipDistance > 1e-6
      ? { x: ship.x * scale, y: ship.y * scale }
      : { x: waypointRadius, y: 0 };
  }

  const dx = goalX - ship.x;
  const dy = goalY - ship.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared < 1) return { x: goalX, y: goalY };

  // Closest point on the course to the star's center.
  const t = clampNumber(-(ship.x * dx + ship.y * dy) / lengthSquared, 0, 1);
  const closestX = ship.x + dx * t;
  const closestY = ship.y + dy * t;
  const closest = Math.hypot(closestX, closestY);

  if (closest >= keepOut) return { x: goalX, y: goalY };

  let directionX;
  let directionY;

  if (closest > 1e-6) {
    directionX = closestX / closest;
    directionY = closestY / closest;
  } else {
    const length = Math.sqrt(lengthSquared);
    directionX = -dy / length;
    directionY = dx / length;
  }

  return { x: directionX * waypointRadius, y: directionY * waypointRadius };
}

// Same steering law as galaxy navigation, scaled by the speed scale, and
// aimed at a point on the planet's orbit that moves with the planet.
function systemAutopilot() {
  if (!systemCourse || environment !== 'solar-system') return null;

  if ([...MANUAL_FLIGHT_CODES].some(code => keys[code])) {
    cancelSystemCourse('Manual flight - auto-navigation cancelled.');
    return null;
  }

  const planet = planetData(systemCourse.planetID);
  const state = planet ? planetState(planet) : null;

  if (!planet || !state) {
    cancelSystemCourse('Destination unavailable.');
    return null;
  }

  // In orbit the ship is placed directly by stepOrbit().
  if (systemCourse.mode === 'orbit') return { ax: 0, ay: 0, stop: false };

  const orbitRadius = orbitRadiusFor(planet);

  // Insertion point: on the orbit, on the side the ship is approaching from.
  let bearingX = ship.x - state.x;
  let bearingY = ship.y - state.y;
  const bearingLength = Math.hypot(bearingX, bearingY);

  if (bearingLength > 1e-6) {
    bearingX /= bearingLength;
    bearingY /= bearingLength;
  } else {
    bearingX = 1;
    bearingY = 0;
  }

  const goalX = state.x + bearingX * orbitRadius;
  const goalY = state.y + bearingY * orbitRadius;

  const dx = goalX - ship.x;
  const dy = goalY - ship.y;
  const remaining = Math.hypot(dx, dy);
  const relativeSpeed = Math.hypot(ship.vx - state.vx, ship.vy - state.vy);

  if (![dx, dy, relativeSpeed, state.vx, state.vy].every(Number.isFinite)) {
    cancelSystemCourse('Navigation stopped: invalid ship state.');
    return null;
  }

  if (
    remaining <= Math.max(orbitRadius * CAPTURE_DISTANCE_FRACTION, CAPTURE_MIN_DISTANCE)
    && relativeSpeed <= CAPTURE_MAX_RELATIVE_SPEED
  ) {
    beginOrbit(planet, state);
    return { ax: 0, ay: 0, stop: false };
  }

  const scale = Math.max(getSystemSpeedScale(), 1e-3);
  const yFactor = TILT_Y / .65;
  const steer = routeAround(goalX, goalY);
  const ex = steer.x - ship.x;
  const ey = (steer.y - ship.y) * yFactor;
  const length = Math.hypot(ex, ey);
  const wanted = Math.min(SPEED_MAX, remaining * APPROACH_GAIN);

  const directionX = length > 0 ? ex / length : 0;
  const directionY = length > 0 ? ey / length : 0;
  const vx = ship.vx;
  const vy = ship.vy * yFactor;
  const desiredX = state.vx + directionX * wanted;
  const desiredY = state.vy * yFactor + directionY * wanted;

  let ax = (2.4 * vx + 2 * (desiredX - vx)) / (500 * scale);
  let ay = (2.4 * vy + 2 * (desiredY - vy)) / (500 * scale);
  const magnitude = Math.hypot(ax, ay);

  if (magnitude > 1) {
    ax /= magnitude;
    ay /= magnitude;
  }

  return { ax, ay, stop: false };
}

// Places the ship on a circular, prograde orbit after the simulation step.
// The radius eases to the standard value so capture is smooth.
function stepOrbit(dt) {
  if (!systemCourse || systemCourse.mode !== 'orbit') return;

  const planet = planetData(systemCourse.planetID);
  const state = planet ? planetState(planet) : null;

  if (!planet || !state) {
    cancelSystemCourse('Orbit lost: destination unavailable.');
    return;
  }

  const orbit = systemCourse.orbit;
  const target = orbitRadiusFor(planet);
  const omega = (Math.PI * 2) / ORBIT_PERIOD_SECONDS;
  const settle = 1 - Math.exp(-dt / ORBIT_RADIUS_SETTLE_SECONDS);
  const radialRate = (target - orbit.radius) / ORBIT_RADIUS_SETTLE_SECONDS;

  orbit.radius += (target - orbit.radius) * settle;
  orbit.theta += omega * dt;

  const cosine = Math.cos(orbit.theta);
  const sine = Math.sin(orbit.theta);
  const tangential = orbit.radius * omega;

  ship.x = state.x + cosine * orbit.radius;
  ship.y = state.y + sine * orbit.radius;
  ship.vx = state.vx - sine * tangential + cosine * radialRate;
  ship.vy = state.vy + cosine * tangential + sine * radialRate;

  // Face the direction of travel relative to the planet.
  ship.angle = Math.atan2(
    (ship.vy - state.vy) * TILT_Y,
    ship.vx - state.vx
  );
  ship.bank = 0;
}

// Start between the star and the first planet, on the side the ship came from.
function placeShipInSystem(system, request) {
  const extent = systemExtent(system);
  const firstOrbit = system.planets.length
    ? Math.min(...system.planets.map(p => p.orbitRadius))
    : system.star.radius * 6;

  const radius = Math.min(
    extent,
    Math.max(system.star.radius * 3.5, firstOrbit * 0.6)
  );

  const dx = ship.x - request.x;
  const dy = ship.y - request.y;
  const approach = Math.hypot(dx, dy) > 1e-6
    ? Math.atan2(dy, dx)
    : ship.angle + Math.PI;

  const x = Math.cos(approach) * radius;
  const y = Math.sin(approach) * radius;

  ship.x = x;
  ship.y = y;
  ship.vx = 0;
  ship.vy = 0;
  ship.bank = 0;
  ship.angle = Math.atan2(-y * TILT_Y, -x);
}

function enterSolarSystem(request) {
  if (!game || loopFailed || environment !== 'galaxy') return false;

  if (!solarStore || !solarView) {
    showToast('Solar systems are not available.');
    return false;
  }

  const id = request?.systemID;

  if (
    !SYSTEM_IDS.includes(id)
    || !finite(request.x)
    || !finite(request.y)
  ) {
    showToast('That system cannot be entered.');
    return false;
  }

  const saved = {
    x: ship.x,
    y: ship.y,
    vx: ship.vx,
    vy: ship.vy,
    angle: ship.angle,
    bank: ship.bank
  };

  let managedChanged = false;
  let sceneChanged = false;

  try {
    // Freeze the design the first time a system is entered.
    const stored = solarStore.ensureStored(id);
    const system = solarStore.get(id);

    const result = setManagedEnvironment('solar-system');

    if (result?.ok === false) {
      throw new Error(
        result.message || 'Ship systems did not accept the environment change.'
      );
    }

    managedChanged = true;

    activeSystem = system;
    currentSystemID = id;
    galaxyReturn = { x: request.x, y: request.y };
    systemCourse = null;
    lastPlanetClick = null;

    placeShipInSystem(system, request);
    clearKeys();
    resetSystemSpeedScale();

    game.setEnvironment('solar-system');
    sceneChanged = true;

    solarView.show(system);
    solarView.setTime(elapsed);
    solarView.setMarkersVisible(true);
    game.setSystemRadar(systemRadar);

    environment = 'solar-system';
    systemToolbar.hidden = false;
    announceEnvironment();
    unlockConsoleAudio();
    CONSOLE_SFX.warp();

    const faction = getSystemFaction(id);
    if (faction) {
      markRaceContacted(faction.id);
      window.dispatchEvent(new CustomEvent('andromeda:incoming-hail', {
        detail: {
          active: true,
          systemID: id,
          from: faction.name,
          leader: faction.leader
        }
      }));
    } else {
      window.dispatchEvent(new CustomEvent('andromeda:incoming-hail', {
        detail: { active: false }
      }));
    }

    showToast(
      stored?.ok === false
        ? `Entered ${id}. This design could not be saved in the browser.`
        : `Entered ${id}. Double-click a planet to fly there and enter orbit.`
    );

    return true;
  } catch (error) {
    if (sceneChanged) {
      try {
        solarView.clear();
        game.setSystemRadar(null);
        game.setEnvironment('galaxy');
      } catch (cleanup) {
        console.error(cleanup);
      }
    }

    Object.assign(ship, saved);
    resetSystemSpeedScale();

    if (managedChanged) {
      try { setManagedEnvironment('galaxy'); } catch (cleanup) { console.error(cleanup); }
    }

    environment = 'galaxy';
    currentSystemID = null;
    galaxyReturn = null;
    activeSystem = null;
    systemCourse = null;

    if (systemToolbar) systemToolbar.hidden = true;

    console.error('Could not enter the solar system:', error);
    showToast(`Could not enter ${id}.`);

    return false;
  }
}

// Scene and flight reset only. Never sends ship-store commands, so it is
// safe during an expedition restore.
function leaveToGalaxy() {
  try {
    solarView?.setMarkersVisible(true);
    solarView?.clear();
    game?.setSystemRadar(null);
    // Changing environment also clears any camera shot.
    game?.setEnvironment('galaxy');
  } catch (error) {
    console.error(error);
  }

  if (galaxyReturn) {
    ship.x = galaxyReturn.x;
    ship.y = galaxyReturn.y;
  }

  ship.vx = 0;
  ship.vy = 0;
  ship.bank = 0;

  environment = 'galaxy';
  currentSystemID = null;
  galaxyReturn = null;
  activeSystem = null;
  systemCourse = null;
  lastPlanetClick = null;
  resetSystemSpeedScale();

  if (systemToolbar) systemToolbar.hidden = true;

  clearKeys();
  announceEnvironment();
  window.dispatchEvent(new CustomEvent('andromeda:incoming-hail', {
    detail: { active: false }
  }));
}

function closeEditorForced() {
  forceClosing = true;

  try {
    solarEditor?.close();
  } finally {
    forceClosing = false;
  }
}

function exitSolarSystem() {
  if (environment !== 'solar-system') return false;

  // The designer asks before discarding unsaved changes.
  if (solarEditor && !solarEditor.close()) return false;

  const id = currentSystemID;
  leaveToGalaxy();
  syncManagedEnvironment();
  unlockConsoleAudio();
  CONSOLE_SFX.warp();
  showToast(`Left ${id}. Click the star again to re-enter.`);

  return true;
}

function toggleDesigner() {
  if (environment !== 'solar-system' || !solarEditor) {
    showToast('The system designer opens inside a solar system.');
    return;
  }

  const wasOpen = solarEditor.isOpen();

  try {
    solarEditor.toggle(currentSystemID);
  } catch (error) {
    console.error('Designer failed:', error);
    showToast('The designer hit an error. See the browser console.');
    return;
  }

  if (!wasOpen && !solarEditor.isOpen()) {
    showToast('The designer could not open. See the browser console.');
  }
}

function selectPlanet(id) {
  if (!solarEditor || !solarView) return;

  if (solarEditor.isOpen()) {
    solarEditor.selectPlanet(id);
  } else {
    solarView.setSelected(id);
  }

  const planet = planetData(id);

  if (planet) showToast(`${planet.name} - ${planet.type} - double-click to fly there`);
}

function installPlanetPicking(canvas) {
  let down = null;

  const onDown = event => {
    down = event.button === 0
      ? { id: event.pointerId, x: event.clientX, y: event.clientY }
      : null;
  };

  const onUp = event => {
    const start = down;
    down = null;

    if (
      environment !== 'solar-system'
      || managementOpen()
      || !start
      || start.id !== event.pointerId
      || event.button !== 0
      || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6
    ) {
      return;
    }

    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    pointerNDC.set(
      (event.clientX - rect.left) / rect.width * 2 - 1,
      -(event.clientY - rect.top) / rect.height * 2 + 1
    );

    game.camera.updateMatrixWorld(true);
    planetRaycaster.setFromCamera(pointerNDC, game.camera);
    planetRaycaster.far = game.camera.far;

    const id = solarView.pick(planetRaycaster);

    if (!id) {
      lastPlanetClick = null;
      return;
    }

    const now = performance.now();

    // A second click on the same planet flies the ship there.
    if (
      lastPlanetClick
      && lastPlanetClick.id === id
      && now - lastPlanetClick.time <= DOUBLE_CLICK_MS
    ) {
      lastPlanetClick = null;
      navigateToPlanet(id);
      return;
    }

    lastPlanetClick = { id, time: now };
    selectPlanet(id);
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);

  return () => {
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointerup', onUp);
  };
}

function createSystemToolbar() {
  document.getElementById('andromeda-system-toolbar')?.remove();
  document.getElementById('andromeda-system-toolbar-style')?.remove();

  const style = document.createElement('style');
  style.id = 'andromeda-system-toolbar-style';
  style.textContent = `
    #andromeda-system-toolbar{position:fixed;top:12px;left:50%;
      transform:translateX(-50%);z-index:9500;display:flex;gap:8px}
    #andromeda-system-toolbar[hidden]{display:none!important}
    #andromeda-system-toolbar button{padding:6px 14px;cursor:pointer;
      background:rgba(18,22,30,.9);color:#fff;
      border:1px solid rgba(255,255,255,.35);border-radius:5px;
      font:12px Arial,sans-serif}
  `;
  document.head.append(style);

  const toolbar = document.createElement('div');
  toolbar.id = 'andromeda-system-toolbar';
  toolbar.hidden = true;

  const designer = document.createElement('button');
  designer.type = 'button';
  designer.textContent = 'Designer (F2)';
  designer.addEventListener('click', () => {
    toggleDesigner();
    designer.blur();
  });

  const leave = document.createElement('button');
  leave.type = 'button';
  leave.textContent = 'Leave system';
  leave.addEventListener('click', () => {
    exitSolarSystem();
    leave.blur();
  });

  toolbar.append(designer, leave);
  document.body.append(toolbar);

  systemToolbarStyle = style;
  return toolbar;
}

function cleanupSolarSystems() {
  removePlanetPicking?.();
  removePlanetPicking = null;

  if (typeof unsubscribeShipStore === 'function') unsubscribeShipStore();
  unsubscribeShipStore = null;

  if (typeof unsubscribeVisualSettings === 'function') unsubscribeVisualSettings();
  unsubscribeVisualSettings = null;

  solarEditor?.dispose();
  solarEditor = null;

  solarView?.dispose();
  solarView = null;

  systemToolbar?.remove();
  systemToolbar = null;

  systemToolbarStyle?.remove();
  systemToolbarStyle = null;
}

// ----- runtime persistence ---------------------------------------------------

function assertWritableRuntimeFields() {
  for (const key of [...FLIGHT_FIELDS, ...PERSONNEL_FIELDS]) {
    const descriptor = Object.getOwnPropertyDescriptor(ship, key);

    if (
      !descriptor
      || !Object.prototype.hasOwnProperty.call(descriptor, 'value')
      || descriptor.writable !== true
    ) {
      throw new Error(
        `Runtime field ship.${key} is not a writable data property.`
      );
    }
  }

  const miningTarget = Object.getOwnPropertyDescriptor(
    ship,
    'miningTarget'
  );

  if (
    !miningTarget
    || !Object.prototype.hasOwnProperty.call(miningTarget, 'value')
    || miningTarget.writable !== true
  ) {
    throw new Error(
      'Runtime field ship.miningTarget is not a writable data property.'
    );
  }
}

function captureRuntimeSnapshot() {
  if (!game || loopFailed) {
    throw new Error(
      'Runtime saving is unavailable before startup or after a game-loop failure.'
    );
  }

  const flight = {};
  const personnel = {};

  for (const key of FLIGHT_FIELDS) {
    flight[key] = ship[key];
  }

  // Inside a solar system, save where the galaxy map will resume.
  if (environment === 'solar-system' && galaxyReturn) {
    flight.x = galaxyReturn.x;
    flight.y = galaxyReturn.y;
    flight.vx = 0;
    flight.vy = 0;
    flight.bank = 0;
  }

  for (const key of PERSONNEL_FIELDS) {
    personnel[key] = ship[key];
  }

  return {
    format: RUNTIME_SAVE_FORMAT,
    schemaVersion: RUNTIME_SAVE_SCHEMA,
    elapsed,
    flight,
    personnel
  };
}

function validateRuntimeSnapshot(snapshot) {
  if (!game || loopFailed) {
    return 'Runtime restoration is unavailable before startup or after '
      + 'a game-loop failure. Reload the page before loading an expedition.';
  }

  if (
    !plain(snapshot)
    || snapshot.format !== RUNTIME_SAVE_FORMAT
    || snapshot.schemaVersion !== RUNTIME_SAVE_SCHEMA
  ) {
    return 'Unsupported runtime snapshot format or version.';
  }

  if (
    !finite(snapshot.elapsed)
    || snapshot.elapsed < 0
    || snapshot.elapsed > Number.MAX_SAFE_INTEGER
  ) {
    return 'Invalid saved runtime elapsed time.';
  }

  if (!plain(snapshot.flight) || !plain(snapshot.personnel)) {
    return 'Saved flight or personnel data is missing.';
  }

  for (const key of FLIGHT_FIELDS) {
    if (!finite(snapshot.flight[key])) {
      return `Invalid saved flight field: ${key}.`;
    }
  }

  for (const key of ['x', 'y', 'vx', 'vy']) {
    if (Math.abs(snapshot.flight[key]) > MAX_FLIGHT_MAGNITUDE) {
      return `Saved flight field ${key} exceeds the supported numeric range.`;
    }
  }

  if (
    Math.abs(snapshot.flight.angle) > MAX_HEADING_MAGNITUDE
    || Math.abs(snapshot.flight.bank) > 1
  ) {
    return 'Saved heading or bank exceeds the supported range.';
  }

  if (
    snapshot.flight.scanTimer < 0
    || snapshot.flight.scanTimer > MAX_SCAN_SECONDS
  ) {
    return 'Invalid saved scan timing.';
  }

  const personnel = snapshot.personnel;

  if (
    !Number.isSafeInteger(personnel.crew)
    || !Number.isSafeInteger(personnel.maxCrew)
    || personnel.crew < 0
    || personnel.maxCrew < 0
    || personnel.crew > personnel.maxCrew
  ) {
    return 'Invalid saved personnel totals.';
  }

  for (const key of ['efficiency', 'miningPower']) {
    if (
      !finite(personnel[key])
      || personnel[key] < 0
      || personnel[key] > MAX_FLIGHT_MAGNITUDE
    ) {
      return `Invalid saved runtime formula input: ${key}.`;
    }
  }

  try {
    assertWritableRuntimeFields();
  } catch (error) {
    return error?.message || String(error);
  }

  return true;
}

function applyRuntimeSnapshot(snapshot, { pause = true } = {}) {
  const valid = validateRuntimeSnapshot(snapshot);

  if (valid !== true) {
    throw new Error(valid);
  }

  if (pause !== true) {
    throw new Error('Expedition restoration must leave runtime paused.');
  }

  // All validation and descriptor checks finish before live assignments.
  paused = true;
  clearKeys();

  // Saves always resume on the galaxy map.
  if (environment !== 'galaxy') {
    closeEditorForced();
    leaveToGalaxy();
  }

  for (const key of FLIGHT_FIELDS) {
    ship[key] = snapshot.flight[key];
  }

  for (const key of PERSONNEL_FIELDS) {
    ship[key] = snapshot.personnel[key];
  }

  // Mining/docking are disabled in the current simulation.
  // No runtime object reference is loaded from a save.
  ship.miningTarget = null;

  elapsed = snapshot.elapsed;
  previous = performance.now();

  // No game.frame(), navigation order, discovery check, or store step here.
  // The existing animation loop presents the restored state while paused.
  return { ok: true, paused: true };
}

window.addEventListener('error', event => {
  reportError(
    `Game error: ${event.message || 'Unknown error'}`,
    event.error
  );
});

window.addEventListener('unhandledrejection', event => {
  const reason = event.reason;

  reportError(
    `Unhandled game error: ${reason?.message || String(reason)}`,
    reason
  );
});

window.addEventListener('keydown', event => {
  // ui.js exclusively owns Escape; it never cancels a course.
  if (event.code === 'Escape' || event.key === 'Escape') return;

  if (managementOpen()) {
    clearKeys();
    return;
  }

  if (
    isEditingControl(document.activeElement, event)
    || isEditingControl(event.target, event)
  ) {
    return;
  }

  if (
    ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']
      .includes(event.code)
  ) {
    event.preventDefault();
  }

  if (event.code === 'F2' && !event.repeat) {
    event.preventDefault();
    toggleDesigner();
    return;
  }

  if (event.code === 'KeyP' && !event.repeat) {
    if (loopFailed) {
      showToast(
        'The game loop has stopped. Reload the page before continuing.'
      );
      return;
    }

    paused = !paused;
    clearKeys();
    previous = performance.now();

    showToast(
      paused ? 'Paused - P to resume' : 'Simulation resumed'
    );
    return;
  }

  if (!simulationAvailable()) return;

  if (MANUAL_FLIGHT_CODES.has(event.code)) {
    cancelNavigation('Manual flight - auto-navigation cancelled.');
    cancelSystemCourse('Manual flight - auto-navigation cancelled.');
  }

  keys[event.code] = true;

  if (event.code === 'KeyE' && !event.repeat) {
    triggerScan();
  }
});

window.addEventListener('keyup', event => {
  keys[event.code] = false;
});

window.addEventListener('blur', clearKeys);
window.addEventListener('andromeda:management-changed', clearKeys);

document.addEventListener('visibilitychange', () => {
  clearKeys();
  previous = performance.now();
});

try {
  if (
    GALAXY_SIMULATION_VERSION !== 3
    || SIMULATION_ENVIRONMENT_VERSION !== 3
    || NAVIGATION_VERSION !== 3
    || NAVIGATION_ENTRY_VERSION !== 1
    || SCENE_ENVIRONMENT_VERSION !== 2
    || SOLAR_VIEW_VERSION !== 2
    || SOLAR_EDITOR_VERSION !== 2
  ) {
    throw new Error(
      'Install the matching simulation.js, navigation.js, scene.js, '
      + 'solarSystemView.js, and solarSystemEditor.js replacements '
      + '(cinematic-scale versions) before starting.'
    );
  }

  game = createScene();

  if (
    typeof game.setEnvironment !== 'function'
    || typeof game.setCameraShot !== 'function'
    || !game.scene
  ) {
    throw new Error('Install the solar-system scene.js replacement.');
  }

  contextMenuCanvas = game.renderer.domElement;
  contextMenuCanvas.addEventListener(
    'contextmenu',
    preventCanvasContextMenu
  );
  removeTargetContextMenu = installTargetContextMenu(contextMenuCanvas);

  window.addEventListener('andromeda:navigate-planet', event => {
    const id = event.detail?.planetID;
    if (id) navigateToPlanet(id);
  });

  // Establish transforms without advancing gameplay.
  game.frame(elapsed, 0);

  // This remains the sole managed initialization path.
  initializeShipSystems();
  connectCrewRepairRoster(resolveRepairAssignment);

  const shipStore = getShipStore();

  if (
    shipStore.getDomain('shipSystems').version !== 3
    || shipStore.getDomain('cargo').version !== 1
  ) {
    throw new Error(
      'Startup requires Cargo-coordinated ship systems v3 and Cargo v1.'
    );
  }

  // Solar systems: fixed designs, 3D view, and the developer designer.
  solarStore = getSolarSystemStore();

  for (const warning of solarStore.status().warnings) {
    console.warn('Solar systems:', warning);
  }

  solarView = createSolarSystemView({ parent: game.scene });

  unsubscribeVisualSettings = onProceduralVisualSettingsChanged(() => {
    if (environment === 'solar-system' && activeSystem) {
      solarView?.refreshVisuals();
    }
  });

  solarEditor = createSolarSystemEditor({
    store: solarStore,
    view: solarView,
    confirm: text => forceClosing ? true : window.confirm(text),
    onChange: system => { activeSystem = system; }
  });

  systemToolbar = createSystemToolbar();
  removePlanetPicking = installPlanetPicking(game.renderer.domElement);

  // After any store restore, make the managed environment match reality.
  let lastKnownHull = shipStore.getState()?.shipSystems?.hull ?? 100;
  unsubscribeShipStore = shipStore.subscribe(change => {
    const nextHull = shipStore.getState()?.shipSystems?.hull;
    if (typeof nextHull === 'number') {
      if (lastKnownHull > 0 && nextHull <= 0 && change?.kind !== 'restore') {
        unlockConsoleAudio();
        CONSOLE_SFX.shipExplosion();
      }
      lastKnownHull = nextHull;
    }
    if (change?.kind === 'restore') setTimeout(syncManagedEnvironment, 0);
  });

  navigation = configureNavigation({
    destinations: game.destinations,
    camera: game.camera,
    canvas: game.renderer.domElement,
    canNavigate: navigationAvailable,
    onMessage: showToast,
    onEnterSystem: enterSolarSystem,
    allowUndiscoveredTargets: true
  });

  if (!navigation.expedition) {
    throw new Error(
      'Install the expedition-enabled navigation.js replacement.'
    );
  }

  configureExpeditionSaveLoad({
    store: shipStore,
    runtime: Object.freeze({
      capture: captureRuntimeSnapshot,
      validate: validateRuntimeSnapshot,
      apply: applyRuntimeSnapshot
    }),
    navigation: navigation.expedition
  });

  window.__andromedaCaptureGalaxyMap = options => game.captureGalaxyMap?.(options) ?? null;

  window.dispatchEvent(new CustomEvent(
    'andromeda:scene-ready',
    { detail: { captureGalaxyMap: window.__andromedaCaptureGalaxyMap } }
  ));

  // ui.js registers listeners before dynamically importing this module.
  window.dispatchEvent(new CustomEvent(
    'andromeda:game-store-ready',
    { detail: { store: shipStore } }
  ));

  window.dispatchEvent(new CustomEvent(
    'andromeda:save-load-ready',
    { detail: getExpeditionSaveLoadStatus() }
  ));

  Promise.resolve(game.loadShip(import.meta.env.BASE_URL + 'models/CAUSIALITY.glb')).catch(cause => {
    reportError(
      `Ship loading error: ${cause?.message || String(cause)}`,
      cause
    );
  });

  // Start Kokoro-82M WASM download and 10-race voice warmup in the background
  // immediately after launch without blocking the 3D scene startup.
  setTimeout(() => {
    void preloadKokoroModel();
  }, 50);

  previous = performance.now();

  game.renderer.setAnimationLoop(now => {
    if (loopFailed) return;

    const dt = Math.min(
      .05,
      Math.max(0, (now - previous) / 1000)
    );

    previous = now;

    if (document.hidden) return;

    try {
      let frameDt = 0;

      if (!paused && dt > 0) {
        // One managed step advances ship systems AND Cargo.
        updateShipSystems(dt);

        if (environment === 'solar-system') {
          updateGalaxySimulation(dt, {
            environment,
            boundaryRadius: systemBoundary(),
            speedScale: systemSpeedScaleTarget(),
            autopilot: systemAutopilot
          });

          // Keeps the ship on its orbit after the flight step.
          stepOrbit(dt);
        } else {
          updateGalaxySimulation(dt);
        }

        elapsed += dt;
        frameDt = dt;
      }

      if (environment === 'solar-system') solarView.update(frameDt, game.camera);

      game.frame(elapsed, frameDt);
      navigation.frame();
    } catch (cause) {
      loopFailed = true;
      clearKeys();

      cancelNavigation(
        'Auto-navigation stopped: the game loop encountered an error.'
      );

      game.renderer.setAnimationLoop(null);

      reportError(
        `Game loop stopped: ${cause?.message || String(cause)}`,
        cause
      );
    }
  });

  showToast(
    'STAR TREK : ANDROMEDA online - click a star to navigate - '
    + 'right-click stars/planets for options - '
    + '1/Esc Command · 2 Eng · 3 Tac · 4 Sci.'
  );
} catch (cause) {
  loopFailed = true;
  clearKeys();
  navigation?.dispose();
  removeCanvasContextMenuHandler();
  cleanupSolarSystems();

  if (game) {
    game.renderer.setAnimationLoop(null);
    game.dispose?.();
  }

  reportError(
    `Unable to start the game: ${cause?.message || String(cause)}`,
    cause
  );
}
