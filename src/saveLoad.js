import { createGameStore } from './gameStore.js';
import { validateShipSystemsState } from './ship.js';
import { validateCargoState } from './cargo.js';

/**
 * Full expedition save/load coordinator.
 *
 * Installation:
 *   Add this file alongside the existing modules.
 *   Use with the coordinated navigation.js, main.js, and ui.js replacements.
 *   Do not add an HTML script tag or another animation loop.
 *
 * Ownership:
 *   gameStore.js — managed domain snapshots, history, receipts, effects.
 *   navigation.js — destination identity, discoveries, selected course.
 *   main.js — flight state, elapsed presentation time, pause and frame clock.
 *   this module — expedition envelope, preflight, storage, import/export.
 *
 * Importing this module does not initialize a store or alter the running game.
 *
 * Adapter contract:
 *   capture() returns detached JSON-compatible state.
 *   validate(snapshot) returns true or an error string; it never mutates.
 *   apply(snapshot, options) synchronously applies already-validated data.
 *
 * Navigation apply must not notify subscribers or write discovery storage.
 * Its optional afterLoad() publishes the completed navigation restoration.
 *
 * Runtime apply must clear held keys, reset the frame clock, and honor
 * options.pause === true. It must not advance either simulation.
 *
 * Preflight uses an isolated store with the actual domain validators.
 * It never restores into the live store merely to test a candidate.
 *
 * Restoration is coordinated synchronous work, not a cross-module database
 * transaction. The inspected adapters must be side-effect-limited. Unexpected
 * application failures trigger best-effort rollback and leave runtime paused.
 *
 * Legacy UI session reports, DOM state, camera controls, renderer objects,
 * and presentation timers are deliberately not part of this format.
 */

export const EXPEDITION_SAVE_VERSION = 1;
export const EXPEDITION_SAVE_FORMAT = 'andromeda-expedition-save';
export const EXPEDITION_SAVE_KEY = 'andromeda.expedition.v1';

const MAX_JSON_CHARACTERS = 16 * 1024 * 1024;
const MAX_DATA_DEPTH = 100;
const MAX_DATA_NODES = 1000000;
const RESERVED_KEYS = new Set([
  '__proto__',
  'prototype',
  'constructor'
]);

const own = (object, key) =>
  Object.prototype.hasOwnProperty.call(object, key);

const plain = value =>
  value !== null
  && typeof value === 'object'
  && (
    Object.getPrototypeOf(value) === Object.prototype
    || Object.getPrototypeOf(value) === null
  );

const failure = (code, message, extra = {}) => ({
  ok: false,
  code,
  message,
  ...extra
});

let connection = null;
let busy = false;
let lastResult = null;

function errorMessage(error) {
  return error?.message || String(error);
}

function synchronous(value, label) {
  if (value && typeof value.then === 'function') {
    throw new Error(`${label} must be synchronous.`);
  }
  return value;
}

function assertData(root) {
  const ancestors = new Set();
  let nodes = 0;

  function visit(value, path, depth) {
    nodes += 1;

    if (nodes > MAX_DATA_NODES) {
      throw new Error('Save data contains too many values.');
    }
    if (depth > MAX_DATA_DEPTH) {
      throw new Error('Save data is nested too deeply.');
    }

    if (
      value === null
      || typeof value === 'string'
      || typeof value === 'boolean'
    ) {
      return;
    }

    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        throw new Error(`${path}: numbers must be finite.`);
      }
      return;
    }

    if (
      typeof value !== 'object'
      || (!Array.isArray(value) && !plain(value))
    ) {
      throw new Error(`${path}: only plain JSON data is supported.`);
    }

    if (ancestors.has(value)) {
      throw new Error(`${path}: circular data is not supported.`);
    }

    ancestors.add(value);

    for (const key of Object.keys(value)) {
      if (RESERVED_KEYS.has(key)) {
        throw new Error(`${path}: reserved property name.`);
      }

      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !own(descriptor, 'value')) {
        throw new Error(`${path}.${key}: accessors are not supported.`);
      }

      visit(descriptor.value, `${path}.${key}`, depth + 1);
    }

    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        if (!own(value, index)) {
          throw new Error(`${path}: sparse arrays are not supported.`);
        }
      }
    }

    ancestors.delete(value);
  }

  visit(root, 'save', 0);
}

function detach(value) {
  assertData(value);
  const text = JSON.stringify(value);

  if (text.length > MAX_JSON_CHARACTERS) {
    throw new Error('Expedition save exceeds the supported size limit.');
  }

  return JSON.parse(text);
}

function requireConnection() {
  if (!connection) {
    throw new Error('Expedition save/load is waiting for runtime startup.');
  }
  return connection;
}

function checkAdapter(adapter, label) {
  for (const method of ['capture', 'validate', 'apply']) {
    if (typeof adapter?.[method] !== 'function') {
      throw new Error(`${label} requires ${method}().`);
    }
  }

  if (
    adapter.afterLoad !== undefined
    && typeof adapter.afterLoad !== 'function'
  ) {
    throw new Error(`${label} afterLoad must be a function.`);
  }
}

function validateAdapter(adapter, snapshot, label) {
  // A detached argument prevents a validator from modifying the candidate.
  const answer = synchronous(
    adapter.validate(detach(snapshot)),
    `${label} validation`
  );

  if (answer !== true) {
    throw new Error(
      typeof answer === 'string'
        ? answer
        : `${label} snapshot was rejected.`
    );
  }
}

function validateManagedSave(managed, store) {
  if (!plain(managed) || !plain(managed.state)) {
    throw new Error('Managed store snapshot is missing.');
  }

  const expected = ['cargo', 'shipSystems'];
  const liveDomains = Object.keys(store.getState()).sort();
  const savedDomains = Object.keys(managed.state).sort();

  if (
    JSON.stringify(liveDomains) !== JSON.stringify(expected)
    || JSON.stringify(savedDomains) !== JSON.stringify(expected)
  ) {
    throw new Error(
      'This expedition format supports exactly the current Cargo and '
      + 'shipSystems domains. Additional domains require a save-format update.'
    );
  }

  const sandbox = createGameStore({
    initialState: store.getState(),
    bindShip: null
  });

  try {
    sandbox.registerDomain('shipSystems', {
      owner: 'saveLoad.preflight.ship',
      validate: validateShipSystemsState
    });

    sandbox.registerDomain('cargo', {
      owner: 'saveLoad.preflight.cargo',
      validate: validateCargoState
    });

    const result = sandbox.restore(managed);

    if (!result.ok) {
      throw new Error(result.message);
    }
  } finally {
    sandbox.dispose();
  }
}

function validateCandidate(candidate, linked) {
  if (
    !plain(candidate)
    || candidate.format !== EXPEDITION_SAVE_FORMAT
    || candidate.schemaVersion !== EXPEDITION_SAVE_VERSION
  ) {
    throw new Error(
      'Unsupported expedition save format or version. '
      + 'Discovery-only exports and store-only snapshots are not expedition saves.'
    );
  }

  if (
    typeof candidate.savedAt !== 'string'
    || !Number.isFinite(Date.parse(candidate.savedAt))
  ) {
    throw new Error('Expedition save has an invalid save timestamp.');
  }

  validateManagedSave(candidate.managed, linked.store);
  validateAdapter(linked.runtime, candidate.runtime, 'Runtime');
  validateAdapter(linked.navigation, candidate.navigation, 'Navigation');

  return candidate;
}

function captureCandidate(linked) {
  return detach({
    format: EXPEDITION_SAVE_FORMAT,
    schemaVersion: EXPEDITION_SAVE_VERSION,
    savedAt: new Date().toISOString(),
    managed: linked.store.createSave(),
    runtime: synchronous(linked.runtime.capture(), 'Runtime capture'),
    navigation: synchronous(
      linked.navigation.capture(),
      'Navigation capture'
    )
  });
}

function parseCandidate(input, linked) {
  let value = input;

  if (typeof input === 'string') {
    if (input.length > MAX_JSON_CHARACTERS) {
      throw new Error('Expedition save exceeds the supported size limit.');
    }
    value = JSON.parse(input);
  }

  return validateCandidate(detach(value), linked);
}

function remember(result) {
  lastResult = {
    ok: result.ok,
    code: result.code ?? null,
    message: result.message ?? '',
    at: new Date().toISOString()
  };
  return result;
}

function operate(code, action) {
  if (busy) {
    return failure(
      'save-load-busy',
      'Another expedition save/load operation is in progress.'
    );
  }

  busy = true;

  try {
    return remember(action(requireConnection()));
  } catch (error) {
    return remember(failure(code, errorMessage(error)));
  } finally {
    busy = false;
  }
}

function browserStorage() {
  // Access can itself throw in restricted browser contexts.
  const storage = globalThis.localStorage;

  if (
    !storage
    || typeof storage.getItem !== 'function'
    || typeof storage.setItem !== 'function'
  ) {
    throw new Error('Browser storage is unavailable.');
  }

  return storage;
}

function applyCandidate(candidate, linked) {
  // Capture recovery data before changing any live component.
  const backup = captureCandidate(linked);

  let runtimeAttempted = false;
  let navigationAttempted = false;
  let storeAttempted = false;

  try {
    runtimeAttempted = true;
    synchronous(
      linked.runtime.apply(detach(candidate.runtime), { pause: true }),
      'Runtime restoration'
    );

    navigationAttempted = true;
    synchronous(
      linked.navigation.apply(detach(candidate.navigation), {
        notify: false,
        persist: false
      }),
      'Navigation restoration'
    );

    // The store publishes its restore notice only after flight/navigation
    // data are installed. Ship projections refresh through its subscriber.
    storeAttempted = true;
    const restored = linked.store.restore(candidate.managed);

    if (!restored.ok) {
      throw new Error(restored.message);
    }
  } catch (error) {
    const rollbackErrors = [];

    function recover(label, action) {
      try {
        synchronous(action(), `${label} recovery`);
      } catch (recoveryError) {
        rollbackErrors.push(`${label}: ${errorMessage(recoveryError)}`);
      }
    }

    // Recover external state first, then publish the recovered managed state.
    if (runtimeAttempted) {
      recover('Runtime', () =>
        linked.runtime.apply(detach(backup.runtime), { pause: true })
      );
    }

    if (navigationAttempted) {
      recover('Navigation', () =>
        linked.navigation.apply(detach(backup.navigation), {
          notify: false,
          persist: false
        })
      );
    }

    if (storeAttempted) {
      recover('Managed store', () => {
        const restored = linked.store.restore(backup.managed);
        if (!restored.ok) throw new Error(restored.message);
      });
    }

    return failure(
      'expedition-apply-failed',
      rollbackErrors.length
        ? `Loading failed: ${errorMessage(error)} Recovery also failed: `
          + rollbackErrors.join(' | ')
          + '. Stop and reload the page before continuing.'
        : `Loading failed: ${errorMessage(error)} `
          + 'Previous expedition data was recovered; runtime is paused.',
      { recoveryFailed: rollbackErrors.length > 0 }
    );
  }

  // Presentation notification is deliberately outside the application block.
  // A notification failure must not turn a completed load into another load.
  let warning = null;

  try {
    if (linked.navigation.afterLoad) {
      synchronous(
        linked.navigation.afterLoad(),
        'Navigation restoration notification'
      );
    }
  } catch (error) {
    warning = 'Expedition loaded, but navigation notification failed: '
      + errorMessage(error);
    console.error(warning, error);
  }

  return {
    ok: true,
    message: 'Expedition loaded and paused. Close management and press P to resume.',
    savedAt: candidate.savedAt,
    paused: true,
    ...(warning ? { warning } : {})
  };
}

/**
 * Called once by main.js after ship and navigation initialization.
 */
export function configureExpeditionSaveLoad({
  store,
  runtime,
  navigation
} = {}) {
  if (connection) {
    throw new Error('Expedition save/load is already configured.');
  }

  for (const method of ['getState', 'createSave', 'restore']) {
    if (typeof store?.[method] !== 'function') {
      throw new Error(`Expedition save/load requires store.${method}().`);
    }
  }

  checkAdapter(runtime, 'Runtime adapter');
  checkAdapter(navigation, 'Navigation adapter');

  const linked = { store, runtime, navigation };

  // Check actual startup snapshots before making controls available.
  validateCandidate(captureCandidate(linked), linked);
  connection = linked;

  return getExpeditionSaveLoadStatus();
}

export function getExpeditionSaveLoadStatus() {
  return {
    ready: connection !== null,
    busy,
    format: EXPEDITION_SAVE_FORMAT,
    schemaVersion: EXPEDITION_SAVE_VERSION,
    storageKey: EXPEDITION_SAVE_KEY,
    lastResult: lastResult ? { ...lastResult } : null
  };
}

/**
 * Read-only preflight. Does not pause or change the running expedition.
 */
export function validateExpeditionSave(input) {
  return operate('expedition-validation-failed', linked => {
    const candidate = parseCandidate(input, linked);

    return {
      ok: true,
      message: 'Expedition save is compatible with this running game.',
      savedAt: candidate.savedAt
    };
  });
}

/**
 * Save the current expedition to the single browser-local slot.
 * No automatic save is performed by this module.
 */
export function saveExpedition() {
  return operate('expedition-save-failed', linked => {
    const candidate = validateCandidate(captureCandidate(linked), linked);
    const text = JSON.stringify(candidate);

    browserStorage().setItem(EXPEDITION_SAVE_KEY, text);

    return {
      ok: true,
      message: 'Expedition saved in this browser.',
      savedAt: candidate.savedAt,
      characters: text.length
    };
  });
}

/**
 * Validate the browser slot before pausing or applying anything.
 */
export function loadExpedition() {
  return operate('expedition-load-failed', linked => {
    const text = browserStorage().getItem(EXPEDITION_SAVE_KEY);

    if (text === null) {
      return failure(
        'expedition-save-not-found',
        'No expedition has been saved in this browser.'
      );
    }

    return applyCandidate(parseCandidate(text, linked), linked);
  });
}

/**
 * Return a portable JSON document. UI owns the browser download gesture.
 */
export function exportExpeditionJSON() {
  return operate('expedition-export-failed', linked => {
    const candidate = validateCandidate(captureCandidate(linked), linked);
    const json = JSON.stringify(candidate, null, 2);

    if (json.length > MAX_JSON_CHARACTERS) {
      throw new Error('Formatted export exceeds the supported size limit.');
    }

    return {
      ok: true,
      message: 'Expedition export prepared.',
      savedAt: candidate.savedAt,
      json
    };
  });
}

/**
 * Import loads the supplied JSON into the running game.
 * It does not overwrite the browser save slot; Save is a separate action.
 */
export function importExpeditionJSON(text) {
  return operate('expedition-import-failed', linked => {
    if (typeof text !== 'string') {
      throw new Error('Import requires the text of an expedition JSON file.');
    }

    return applyCandidate(parseCandidate(text, linked), linked);
  });
}