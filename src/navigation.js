import * as THREE from 'three';
import { ship, keys, TILT_Y, GALAXY_RADIUS, GALAXY_SCALE } from './state.js';
import { CONSOLE_SFX, unlockConsoleAudio } from './consoles/lcarsHost.js';

/**
 * Galaxy navigation — expedition persistence + active-camera support
 * + click-to-enter solar systems.
 *
 * Coordinated camera installation:
 *   scene.js with Galaxy / Chase / Ship orbit views
 *   this navigation.js
 *
 * Existing main.js, ui.js, saveLoad.js, and galaxy.js remain unchanged.
 *
 * Camera ownership stays in scene.js. Navigation listens for:
 *   andromeda:active-camera-changed
 *
 * Picking and marker projection always use session.camera, never a camera
 * captured permanently by the configureNavigation() closure.
 *
 * Expedition restoration replaces discovery history without merging the
 * standalone browser database. Restored discoveries are expedition-scoped.
 *
 * No resource consumption, inventory changes, or flight-equation changes.
 *
 * Solar-system entry:
 *   Click a star to fly to it (unchanged). When the ship is right next to a
 *   star (within arrivalRadius * enterRadiusScale), the existing hover text
 *   changes to "Click to enter system" and clicking that star again calls
 *   the optional onEnterSystem({ systemID, x, y, discovered }) callback.
 *   onEnterSystem may return false to refuse entry.
 *   Without an onEnterSystem callback, behavior is exactly as before.
 *   No new data is added to expedition snapshots.
 */
export const NAVIGATION_VERSION = 3;
export const NAVIGATION_EXPEDITION_SCHEMA = 1;
export const NAVIGATION_CAMERA_VERSION = 1;
export const NAVIGATION_ENTRY_VERSION = 1;

const SAVE_KEY = 'andromeda.discovery.v1';
const SCHEMA = 1;
const EXPEDITION_FORMAT = 'andromeda-navigation-state';

const MANUAL_KEYS = [
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'
];

const clamp = (value, low, high) =>
  Math.max(low, Math.min(high, value));

const finite = value =>
  typeof value === 'number' && Number.isFinite(value);

const plain = value =>
  value !== null
  && typeof value === 'object'
  && !Array.isArray(value)
  && (
    Object.getPrototypeOf(value) === Object.prototype
    || Object.getPrototypeOf(value) === null
  );

let session = null;
let targetID = null;
let events = [];
let discovered = new Map();
let storageAvailable = true;
let expeditionScoped = false;
let lastMessage = 'Select a destination in the galaxy.';

function fingerprint(destinations) {
  const source = destinations
    .map(d => `${d.id}:${d.x.toFixed(6)}:${d.y.toFixed(6)}`)
    .sort()
    .join('|');

  let hash = 2166136261;

  for (let index = 0; index < source.length; index += 1) {
    hash = Math.imul(hash ^ source.charCodeAt(index), 16777619);
  }

  return `galaxy-${(hash >>> 0).toString(16)}`;
}

function destination(id) {
  return session?.byID.get(id) || null;
}

function manualInput() {
  return MANUAL_KEYS.some(key => Boolean(keys[key]));
}

function managementOpen() {
  return document.querySelector('#hud')?.dataset.managementOpen === 'true'
    || document.querySelector('#ship-management')?.hidden === false;
}

function emitChange() {
  if (!session) return;

  window.dispatchEvent(new CustomEvent(
    'andromeda:navigation-change',
    { detail: getNavigationState() }
  ));
}

function notify(message) {
  lastMessage = message;

  if (session?.onMessage) {
    try {
      session.onMessage(message);
    } catch (error) {
      console.warn(error);
    }
  }

  emitChange();
}

// "Right next to" a star: within arrivalRadius * enterRadiusScale.
function enterRadius() {
  return session ? session.arrivalRadius * session.enterRadiusScale : 0;
}

function nearDestination(d) {
  return Boolean(
    session
    && d
    && Math.hypot(ship.x - d.x, ship.y - d.y) <= enterRadius()
  );
}

function canEnter(d) {
  return Boolean(
    session
    && typeof session.onEnterSystem === 'function'
    && nearDestination(d)
  );
}

function nearbyDestinationID() {
  if (!session) return null;

  let best = null;
  let bestDistance = Infinity;
  const limit = enterRadius();

  for (const d of session.destinations) {
    const distance = Math.hypot(ship.x - d.x, ship.y - d.y);

    if (distance <= limit && distance < bestDistance) {
      best = d.id;
      bestDistance = distance;
    }
  }

  return best;
}

function tooltipText(d) {
  if (canEnter(d)) {
    return `${d.id} · Click to enter system`;
  }

  return `${d.id} · ${
    discovered.has(d.id) ? 'Discovered' : 'Uncharted'
  }${
    !discovered.has(d.id) && session.allowUndiscoveredTargets
      ? ' · test navigation available'
      : ''
  }`;
}

// Fractional normal-thrust steering, unchanged from navigation v3.
function computeSteering(state, goal, arrivalRadius, tilt) {
  const dx = goal.x - state.x;
  const dy = goal.y - state.y;
  const distance = Math.hypot(dx, dy);
  const speed = Math.hypot(state.vx, state.vy);

  if (
    ![dx, dy, speed].every(Number.isFinite)
    || !Number.isFinite(tilt)
    || tilt <= 0
  ) {
    return { ax: 0, ay: 0, stop: false, invalid: true };
  }

  if (distance <= arrivalRadius && speed <= 8 * GALAXY_SCALE) {
    return { ax: 0, ay: 0, stop: true, invalid: false };
  }

  const yFactor = tilt / .65;
  const ex = dx;
  const ey = dy * yFactor;
  const remaining = Math.hypot(ex, ey);
  const vx = state.vx;
  const vy = state.vy * yFactor;
  const wantedSpeed = Math.min(180 * GALAXY_SCALE, remaining * 1.2);
  const desiredX = remaining > 0 ? ex / remaining * wantedSpeed : 0;
  const desiredY = remaining > 0 ? ey / remaining * wantedSpeed : 0;

  let ax = (2.4 * vx + 2 * (desiredX - vx)) / (500 * GALAXY_SCALE);
  let ay = (2.4 * vy + 2 * (desiredY - vy)) / (500 * GALAXY_SCALE);
  const magnitude = Math.hypot(ax, ay);

  if (magnitude > 1) {
    ax /= magnitude;
    ay /= magnitude;
  }

  return { ax, ay, stop: false, invalid: false };
}

function validStoredDiscovery(event) {
  const d = event && destination(event.systemID);

  return Boolean(
    d
    && event.type === 'system.discovered'
    && finite(event.x)
    && finite(event.y)
    && Math.abs(event.x - d.x) <= .001
    && Math.abs(event.y - d.y) <= .001
    && typeof event.discoveredAt === 'string'
    && Number.isFinite(Date.parse(event.discoveredAt))
  );
}

function cleanDiscovery(event, sequence) {
  const d = destination(event.systemID);

  return Object.freeze({
    seq: sequence,
    eventID: `discovery:${d.id}`,
    type: 'system.discovered',
    systemID: d.id,
    x: d.x,
    y: d.y,
    discoveredAt: event.discoveredAt
  });
}

function appendStoredDiscovery(event) {
  if (
    !validStoredDiscovery(event)
    || discovered.has(event.systemID)
  ) {
    return;
  }

  const clean = cleanDiscovery(event, events.length + 1);
  events.push(clean);
  discovered.set(clean.systemID, clean);
}

function loadHistory() {
  events = [];
  discovered = new Map();
  storageAvailable = true;
  expeditionScoped = false;

  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return;

    const saved = JSON.parse(raw);

    if (
      saved.schema !== SCHEMA
      || !saved.galaxies
      || typeof saved.galaxies !== 'object'
    ) {
      storageAvailable = false;
      lastMessage = 'An incompatible discovery save was left untouched. '
        + 'Discoveries are session-only until an expedition is saved.';
      return;
    }

    const history = saved.galaxies[session.fingerprint]?.events;
    if (history === undefined) return;

    if (!Array.isArray(history)) {
      throw new Error('Invalid discovery event list.');
    }

    for (const event of history) {
      appendStoredDiscovery(event);
    }
  } catch (error) {
    storageAvailable = false;
    lastMessage = 'Discovery save could not be read. It was left untouched; '
      + 'use expedition saving to preserve new discoveries.';
    console.warn('Discovery history load failed:', error);
  }
}

function saveHistory() {
  if (!session || !storageAvailable || expeditionScoped) return false;

  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const database = raw
      ? JSON.parse(raw)
      : { schema: SCHEMA, galaxies: {} };

    if (
      database.schema !== SCHEMA
      || !database.galaxies
      || typeof database.galaxies !== 'object'
    ) {
      throw new Error('Incompatible discovery storage.');
    }

    const old = database.galaxies[session.fingerprint]?.events;

    if (Array.isArray(old)) {
      for (const event of old) {
        appendStoredDiscovery(event);
      }
    }

    database.galaxies[session.fingerprint] = {
      events: events.map(event => ({ ...event }))
    };

    localStorage.setItem(SAVE_KEY, JSON.stringify(database));
    return true;
  } catch (error) {
    storageAvailable = false;
    console.warn('Discovery history save failed:', error);
    return false;
  }
}

function recordDiscovery(d) {
  if (discovered.has(d.id)) return;

  const event = Object.freeze({
    seq: events.length + 1,
    eventID: `discovery:${d.id}`,
    type: 'system.discovered',
    systemID: d.id,
    x: d.x,
    y: d.y,
    discoveredAt: new Date().toISOString()
  });

  events.push(event);
  discovered.set(d.id, event);

  if (expeditionScoped) {
    notify(
      `Discovered ${d.id}. Save the expedition to preserve this discovery.`
    );
    return;
  }

  const saved = saveHistory();

  notify(
    `Discovered ${d.id}.`
    + (
      saved
        ? ' Discovery saved in this browser.'
        : ' Standalone discovery saving is unavailable; save or export the expedition.'
    )
  );
}

export function configureNavigation({
  destinations,
  camera,
  canvas,
  canNavigate = () => true,
  onMessage = null,
  onEnterSystem = null,
  allowUndiscoveredTargets = true,
  discoveryRadius = Math.max(20, GALAXY_RADIUS * .018),
  arrivalRadius = Math.max(6, GALAXY_RADIUS * .0035),
  enterRadiusScale = 2
} = {}) {
  if (session) {
    throw new Error(
      'Navigation is already configured. Dispose it before configuring again.'
    );
  }

  if (!Array.isArray(destinations) || destinations.length !== 25) {
    throw new Error('Navigation requires exactly 25 destinations.');
  }

  if (!camera?.isCamera || !canvas?.addEventListener) {
    throw new Error('Navigation requires a Three.js camera and game canvas.');
  }

  if (
    !finite(discoveryRadius)
    || !finite(arrivalRadius)
    || arrivalRadius <= 0
    || discoveryRadius <= arrivalRadius
  ) {
    throw new Error(
      'Discovery radius must exceed the positive arrival radius.'
    );
  }

  if (
    typeof canNavigate !== 'function'
    || (onMessage !== null && typeof onMessage !== 'function')
    || (onEnterSystem !== null && typeof onEnterSystem !== 'function')
  ) {
    throw new Error(
      'Navigation availability, message, and entry callbacks must be functions.'
    );
  }

  if (
    !finite(enterRadiusScale)
    || enterRadiusScale < 1
    || enterRadiusScale > 10
  ) {
    throw new Error('Enter radius scale must be between 1 and 10.');
  }

  const ids = new Set();

  for (const d of destinations) {
    if (
      typeof d.id !== 'string'
      || !d.id
      || ids.has(d.id)
      || !finite(d.x)
      || !finite(d.y)
      || !d.star?.isObject3D
    ) {
      throw new Error(
        'Destination IDs, coordinates, or clickable objects are invalid.'
      );
    }

    ids.add(d.id);
  }

  for (const id of [
    'andromeda-navigation',
    'andromeda-navigation-style',
    'andromeda-target-marker',
    'andromeda-star-tooltip'
  ]) {
    document.getElementById(id)?.remove();
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const objectIDs = new Map(destinations.map(d => [d.star, d.id]));

  session = {
    destinations: destinations.slice(),
    byID: new Map(destinations.map(d => [d.id, d])),
    fingerprint: fingerprint(destinations),
    camera,
    canvas,
    canNavigate,
    onMessage,
    onEnterSystem,
    allowUndiscoveredTargets: Boolean(allowUndiscoveredTargets),
    discoveryRadius,
    arrivalRadius,
    enterRadiusScale,
    raycaster,
    pointer,
    objectIDs,
    disposers: [],
    marker: null,
    tooltip: null,
    hoverID: null,
    down: null,
    worldPoint: new THREE.Vector3(),
    cameraPoint: new THREE.Vector3(),
    originalCursor: canvas.style.cursor
  };

  targetID = null;
  lastMessage = 'Select a destination in the galaxy.';
  loadHistory();
  buildSelectionFeedback();

  function listen(element, type, handler, options) {
    element.addEventListener(type, handler, options);
    session.disposers.push(() =>
      element.removeEventListener(type, handler, options)
    );
  }

  function hideHover() {
    if (!session) return;
    session.tooltip.hidden = true;
    session.hoverID = null;
    canvas.style.cursor = session.originalCursor;
  }

  function visibleInHierarchy(object) {
    for (let current = object; current; current = current.parent) {
      if (!current.visible) return false;
    }
    return true;
  }

  function pick(event) {
    if (!session || managementOpen()) return null;

    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;

    pointer.set(
      (event.clientX - rect.left) / rect.width * 2 - 1,
      -(event.clientY - rect.top) / rect.height * 2 + 1
    );

    // Always resolve the current camera, not the original argument.
    const currentCamera = session.camera;
    currentCamera.updateMatrixWorld(true);

    for (const d of destinations) {
      d.star.updateWorldMatrix(true, false);
    }

    raycaster.setFromCamera(pointer, currentCamera);
    raycaster.near = currentCamera.near;
    raycaster.far = currentCamera.far;

    const hits = raycaster.intersectObjects(
      destinations
        .filter(d => visibleInHierarchy(d.star))
        .map(d => d.star),
      false
    );

    // Exclude contacts outside the camera's actual clip volume.
    for (const hit of hits) {
      const projected = session.worldPoint
        .copy(hit.point)
        .project(currentCamera);

      if (
        projected.z >= -1
        && projected.z <= 1
        && projected.x >= -1
        && projected.x <= 1
        && projected.y >= -1
        && projected.y <= 1
      ) {
        const d = destination(objectIDs.get(hit.object));
        if (d) return d;
      }
    }

    return null;
  }

  listen(canvas, 'pointerdown', event => {
    if (managementOpen()) return;

    // Right-drag belongs exclusively to scene.js orbit controls.
    if (event.button !== 0) {
      session.down = null;
      hideHover();
      return;
    }

    session.down = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY
    };
  });

  listen(canvas, 'pointerup', event => {
    const down = session.down;
    session.down = null;

    if (
      managementOpen()
      || !down
      || down.id !== event.pointerId
      || event.button !== 0
      || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6
    ) {
      return;
    }

    const d = pick(event);
    if (!d) return;

    // Right next to the star: a second click enters its solar system.
    if (canEnter(d)) {
      enterSystem(d.id);
    } else {
      navigateTo(d.id);
    }
  });

  listen(canvas, 'pointercancel', () => {
    session.down = null;
    hideHover();
  });

  listen(canvas, 'lostpointercapture', () => {
    session.down = null;
  });

  listen(canvas, 'pointermove', event => {
    if (managementOpen() || (event.buttons & 2) !== 0) {
      hideHover();
      return;
    }

    const d = pick(event);
    canvas.style.cursor = d ? 'pointer' : session.originalCursor;
    session.hoverID = d ? d.id : null;

    const tip = session.tooltip;
    tip.hidden = !d;

    if (d) {
      tip.textContent = tooltipText(d);

      tip.style.left = Math.max(
        4, Math.min(innerWidth - 270, event.clientX + 14)
      ) + 'px';

      tip.style.top = Math.max(
        4, Math.min(innerHeight - 48, event.clientY + 14)
      ) + 'px';
    }
  });

  listen(canvas, 'pointerleave', hideHover);

  listen(window, 'blur', () => {
    session.down = null;
    hideHover();
  });

  listen(window, 'andromeda:management-changed', () => {
    session.down = null;
    hideHover();

    if (managementOpen()) {
      session.marker.hidden = true;
    }
  });

  listen(window, 'andromeda:active-camera-changed', event => {
    const detail = event.detail;

    // Ignore camera notifications from other canvases.
    if (
      !session
      || detail?.canvas !== session.canvas
      || !detail.camera?.isCamera
    ) {
      return;
    }

    session.camera = detail.camera;
    session.down = null;
    session.marker.hidden = true;
    hideHover();

    // scene.js establishes camera matrices before sending this event.
    updateNavigationDisplay();
  });

  updateDiscovery({ x: ship.x, y: ship.y });
  emitChange();

  return {
    navigateTo,
    enterSystem,
    canEnter: canEnterSystem,
    cancel: cancelNavigation,
    frame: updateNavigationDisplay,
    dispose: disposeNavigation,
    getRecords: getDiscoveryRecords,
    getState: getNavigationState,
    expedition: Object.freeze({
      capture: captureNavigationSnapshot,
      validate: validateNavigationSnapshot,
      apply: applyNavigationSnapshot,
      afterLoad: notifyNavigationRestored
    })
  };
}

export function navigateTo(systemID) {
  if (!session) return false;

  const d = destination(systemID);
  if (!d) return false;

  if (!session.canNavigate()) {
    notify('Auto-navigation unavailable while flight is paused or disabled.');
    return false;
  }

  if (
    !discovered.has(d.id)
    && !session.allowUndiscoveredTargets
  ) {
    notify('That system has not been discovered.');
    return false;
  }

  targetID = d.id;

  for (const key of MANUAL_KEYS) {
    keys[key] = false;
  }

  unlockConsoleAudio();
  CONSOLE_SFX.warp();

  notify(
    `Course set: ${d.id}${
      discovered.has(d.id) ? '' : ' (uncharted test destination)'
    }.`
  );

  return true;
}

// True when entry is configured and the ship is right next to this star.
export function canEnterSystem(systemID) {
  return canEnter(destination(systemID));
}

export function enterSystem(systemID) {
  if (!session) return false;

  const d = destination(systemID);
  if (!d) return false;

  if (typeof session.onEnterSystem !== 'function') {
    notify('Solar-system entry is not available.');
    return false;
  }

  if (!session.canNavigate()) {
    notify('Solar-system entry unavailable while flight is paused or disabled.');
    return false;
  }

  if (!nearDestination(d)) {
    notify(`Move closer to ${d.id} to enter its solar system.`);
    return false;
  }

  let accepted;

  try {
    accepted = session.onEnterSystem({
      systemID: d.id,
      x: d.x,
      y: d.y,
      discovered: discovered.has(d.id)
    });
  } catch (error) {
    console.warn('Solar-system entry failed:', error);
    notify(`Could not enter ${d.id}.`);
    return false;
  }

  // The callback is responsible for any message when it refuses entry.
  if (accepted === false) return false;

  targetID = null;
  session.down = null;
  session.marker.hidden = true;
  session.tooltip.hidden = true;
  session.hoverID = null;
  session.canvas.style.cursor = session.originalCursor;

  notify(`Entering ${d.id}.`);
  return true;
}

export function cancelNavigation(
  reason = 'Auto-navigation cancelled.'
) {
  if (!targetID) return false;

  targetID = null;

  if (session) {
    session.marker.hidden = true;
    notify(reason);
  }

  return true;
}

export function getAutopilotInput() {
  if (!session || !targetID) return null;

  if (manualInput()) {
    cancelNavigation('Manual flight — auto-navigation cancelled.');
    return null;
  }

  if (!session.canNavigate()) return null;

  const d = destination(targetID);

  if (!d) {
    cancelNavigation('Destination unavailable.');
    return null;
  }

  const steering = computeSteering(
    ship, d, session.arrivalRadius, TILT_Y
  );

  if (steering.invalid) {
    cancelNavigation('Navigation stopped: invalid ship state.');
    return null;
  }

  if (steering.stop) {
    const id = d.id;
    targetID = null;

    notify(
      session.onEnterSystem
        ? `Arrived at ${id}. Click the star to enter its solar system.`
        : `Arrived at ${id}. Solar-system entry is not implemented.`
    );

    return { ax: 0, ay: 0, stop: true };
  }

  return {
    ax: steering.ax,
    ay: steering.ay,
    stop: false
  };
}

export function updateDiscovery(previousPosition = null) {
  if (!session || !finite(ship.x) || !finite(ship.y)) return;

  const x0 = finite(previousPosition?.x)
    ? previousPosition.x
    : ship.x;

  const y0 = finite(previousPosition?.y)
    ? previousPosition.y
    : ship.y;

  const dx = ship.x - x0;
  const dy = ship.y - y0;
  const length2 = dx * dx + dy * dy;

  for (const d of session.destinations) {
    if (discovered.has(d.id)) continue;

    const t = length2 > 0
      ? clamp(((d.x - x0) * dx + (d.y - y0) * dy) / length2, 0, 1)
      : 0;

    if (
      Math.hypot(
        d.x - (x0 + dx * t),
        d.y - (y0 + dy * t)
      ) <= session.discoveryRadius
    ) {
      recordDiscovery(d);
    }
  }
}

export function getDiscoveryRecords() {
  return events.map(event => ({ ...event }));
}

export function getNavigationState() {
  return {
    configured: Boolean(session),
    targetID,
    discoveredCount: discovered.size,
    storageAvailable,
    expeditionScoped,
    persistenceMode: expeditionScoped
      ? 'expedition'
      : 'standalone-discovery',
    discoveryRadius: session?.discoveryRadius ?? null,
    arrivalRadius: session?.arrivalRadius ?? null,
    enterRadius: session ? enterRadius() : null,
    entryAvailable: Boolean(session?.onEnterSystem),
    nearbyDestinationID: nearbyDestinationID(),
    allowUndiscoveredTargets:
      session?.allowUndiscoveredTargets ?? false,
    message: lastMessage
  };
}

export function exportDiscoveryJSON() {
  return JSON.stringify({
    format: 'andromeda-discovery-history',
    schema: SCHEMA,
    galaxy: session?.fingerprint ?? null,
    events: getDiscoveryRecords()
  }, null, 2);
}

/**
 * Camera mode and zoom intentionally remain outside expedition snapshots.
 */
export function captureNavigationSnapshot() {
  if (!session) {
    throw new Error('Navigation is not configured.');
  }

  return {
    format: EXPEDITION_FORMAT,
    schemaVersion: NAVIGATION_EXPEDITION_SCHEMA,
    galaxy: session.fingerprint,
    targetID,
    discoveryRadius: session.discoveryRadius,
    arrivalRadius: session.arrivalRadius,
    allowUndiscoveredTargets: session.allowUndiscoveredTargets,
    events: getDiscoveryRecords()
  };
}

export function validateNavigationSnapshot(snapshot) {
  if (!session) return 'Navigation is not configured.';

  if (
    !plain(snapshot)
    || snapshot.format !== EXPEDITION_FORMAT
    || snapshot.schemaVersion !== NAVIGATION_EXPEDITION_SCHEMA
  ) {
    return 'Unsupported navigation snapshot format or version.';
  }

  if (snapshot.galaxy !== session.fingerprint) {
    return 'The expedition belongs to a different destination layout.';
  }

  if (
    !finite(snapshot.discoveryRadius)
    || !finite(snapshot.arrivalRadius)
    || snapshot.arrivalRadius <= 0
    || snapshot.discoveryRadius <= snapshot.arrivalRadius
    || typeof snapshot.allowUndiscoveredTargets !== 'boolean'
  ) {
    return 'Invalid saved navigation settings.';
  }

  if (
    snapshot.targetID !== null
    && (
      typeof snapshot.targetID !== 'string'
      || !destination(snapshot.targetID)
    )
  ) {
    return 'The saved destination does not exist in this galaxy.';
  }

  if (
    !Array.isArray(snapshot.events)
    || snapshot.events.length > session.destinations.length
  ) {
    return 'Invalid saved discovery list.';
  }

  const ids = new Set();

  for (let index = 0; index < snapshot.events.length; index += 1) {
    const event = snapshot.events[index];

    if (
      !plain(event)
      || !validStoredDiscovery(event)
      || event.seq !== index + 1
      || event.eventID !== `discovery:${event.systemID}`
      || ids.has(event.systemID)
    ) {
      return 'Invalid, duplicated, or out-of-order discovery record.';
    }

    ids.add(event.systemID);
  }

  if (
    snapshot.targetID !== null
    && !snapshot.allowUndiscoveredTargets
    && !ids.has(snapshot.targetID)
  ) {
    return 'The saved course targets an undiscovered, restricted destination.';
  }

  return true;
}

export function applyNavigationSnapshot(snapshot, options = {}) {
  if (options.notify === true || options.persist === true) {
    throw new Error(
      'Navigation snapshot application cannot notify or write storage.'
    );
  }

  const valid = validateNavigationSnapshot(snapshot);
  if (valid !== true) throw new Error(valid);

  const nextEvents = snapshot.events.map((event, index) =>
    cleanDiscovery(event, index + 1)
  );

  const nextDiscovered = new Map(
    nextEvents.map(event => [event.systemID, event])
  );

  const nextMessage = snapshot.targetID
    ? `Expedition restored. Course retained: ${snapshot.targetID}. `
      + 'Resume the simulation to continue.'
    : 'Expedition restored with no active course.';

  events = nextEvents;
  discovered = nextDiscovered;
  targetID = snapshot.targetID;

  session.discoveryRadius = snapshot.discoveryRadius;
  session.arrivalRadius = snapshot.arrivalRadius;
  session.allowUndiscoveredTargets = snapshot.allowUndiscoveredTargets;

  expeditionScoped = true;
  lastMessage = nextMessage;

  session.down = null;
  session.marker.hidden = true;
  session.tooltip.hidden = true;
  session.hoverID = null;
  session.canvas.style.cursor = session.originalCursor;

  return { ok: true };
}

export function notifyNavigationRestored() {
  if (!session) {
    throw new Error('Navigation is not configured.');
  }

  emitChange();
}

function buildSelectionFeedback() {
  const style = document.createElement('style');
  style.id = 'andromeda-navigation-style';

  style.textContent = `
    #andromeda-target-marker{
      position:fixed;width:28px;height:28px;
      border:1px solid #fff;border-radius:50%;
      transform:translate(-50%,-50%);pointer-events:none;z-index:70;
      box-shadow:0 0 7px rgba(255,255,255,.4)
    }
    #andromeda-star-tooltip{
      position:fixed;pointer-events:none;z-index:90;max-width:260px;
      padding:6px 8px;border:1px solid rgba(255,255,255,.3);
      border-radius:5px;background:rgba(42,43,43,.85);color:#fff;
      font:12px/1.4 Arial,sans-serif
    }
    #andromeda-target-marker[hidden],
    #andromeda-star-tooltip[hidden]{display:none!important}
  `;

  const marker = document.createElement('div');
  marker.id = 'andromeda-target-marker';
  marker.hidden = true;
  marker.setAttribute('aria-hidden', 'true');

  const tooltip = document.createElement('div');
  tooltip.id = 'andromeda-star-tooltip';
  tooltip.hidden = true;

  document.head.append(style);
  document.body.append(marker, tooltip);
  Object.assign(session, { marker, tooltip, style });
}

export function updateNavigationDisplay() {
  if (!session) return;

  // Keep the hover text current if the ship arrives while the mouse rests
  // on a star.
  if (session.hoverID && !session.tooltip.hidden) {
    const hovered = destination(session.hoverID);

    if (hovered) {
      const text = tooltipText(hovered);

      if (session.tooltip.textContent !== text) {
        session.tooltip.textContent = text;
      }
    }
  }

  const d = destination(targetID);
  const marker = session.marker;

  if (!d || managementOpen()) {
    marker.hidden = true;
    return;
  }

  for (let object = d.star; object; object = object.parent) {
    if (!object.visible) {
      marker.hidden = true;
      return;
    }
  }

  const camera = session.camera;
  camera.updateMatrixWorld(true);
  d.star.getWorldPosition(session.worldPoint);

  // Perspective projections can otherwise put a behind-camera contact
  // at a misleading on-screen position.
  session.cameraPoint.copy(session.worldPoint);
  camera.worldToLocal(session.cameraPoint);

  if (session.cameraPoint.z >= 0) {
    marker.hidden = true;
    return;
  }

  const projected = session.worldPoint.project(camera);
  const rect = session.canvas.getBoundingClientRect();

  marker.hidden = !(
    rect.width > 0
    && rect.height > 0
    && Number.isFinite(projected.x)
    && Number.isFinite(projected.y)
    && Number.isFinite(projected.z)
    && projected.z >= -1
    && projected.z <= 1
    && projected.x >= -1
    && projected.x <= 1
    && projected.y >= -1
    && projected.y <= 1
  );

  if (marker.hidden) return;

  marker.style.left =
    (rect.left + (projected.x + 1) * rect.width / 2) + 'px';

  marker.style.top =
    (rect.top + (1 - projected.y) * rect.height / 2) + 'px';
}

export function disposeNavigation() {
  if (!session) return;

  const old = session;
  targetID = null;

  for (const off of old.disposers) {
    off();
  }

  old.canvas.style.cursor = old.originalCursor;
  old.marker?.remove();
  old.tooltip?.remove();
  old.style?.remove();

  session = null;
  events = [];
  discovered = new Map();
  expeditionScoped = false;
  storageAvailable = true;

  window.dispatchEvent(new CustomEvent(
    'andromeda:navigation-change',
    { detail: getNavigationState() }
  ));
}
