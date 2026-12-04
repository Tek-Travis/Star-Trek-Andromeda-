// solarSystemStore.js
// Owns the 25 fixed solar system designs: first-visit generation, drafts,
// locking, browser storage, and JSON export/import.
//
// Independent of the expedition save: system designs are world data, so
// loading an expedition never changes a system's layout. Uses its own
// storage key and never touches saveLoad.js or gameStore.js.
//
// Priority when reading a system:
//   1. bundled  - designs shipped in the project (always locked, read-only)
//   2. saved    - this browser's drafts and locked designs
//   3. default  - generated deterministically from the destination ID
//
// "Default" systems are not stored until ensureStored(), save(), or lock()
// is called. Call ensureStored() when a system is first entered, so a later
// change to the generator can never alter a system the player has seen.

import {
  SOLAR_SYSTEM_SCHEMA,
  generateSystem,
  validateSystem,
  sanitizeParams,
  defaultParams
} from './solarSystemGenerator.js';

export const SOLAR_STORE_FORMAT = 'andromeda-solar-systems';
export const SOLAR_STORE_VERSION = 1;
export const SOLAR_STORE_KEY = 'andromeda.solarsystems.v1';

// Matches the destination IDs created in galaxy.js (AND-001 .. AND-025).
export const SYSTEM_IDS = Object.freeze(
  Array.from({ length: 25 }, (_, i) => `AND-${String(i + 1).padStart(3, '0')}`)
);

const MAX_IMPORT_CHARACTERS = 8 * 1024 * 1024;

const ok = (extra = {}) => ({ ok: true, ...extra });
const fail = (code, message) => ({ ok: false, code, message });
const clone = value => JSON.parse(JSON.stringify(value));
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasID = id => SYSTEM_IDS.includes(id);

function randomSeed() {
  const c = globalThis.crypto;
  if (c && typeof c.getRandomValues === 'function') {
    const a = new Uint32Array(1);
    c.getRandomValues(a);
    return a[0];
  }
  return Math.floor(Math.random() * 4294967296) >>> 0;
}

export function createSolarSystemStore({
  storage,
  key = SOLAR_STORE_KEY,
  bundled = {}
} = {}) {
  const local = new Map();
  const fixed = new Map();
  const listeners = new Set();
  const warnings = [];

  let store = null;
  try {
    const candidate = storage === undefined ? globalThis.localStorage : storage;
    if (candidate && typeof candidate.getItem === 'function' && typeof candidate.setItem === 'function') {
      store = candidate;
    }
  } catch (error) {
    store = null;
  }
  if (!store) warnings.push('Browser storage is unavailable. Solar system changes will not survive a reload.');

  function backup(raw, reason) {
    if (!store) return;
    try {
      store.setItem(`${key}.backup-${Date.now()}`, raw);
      warnings.push(`${reason} The original data was kept in a backup key.`);
    } catch (error) {
      warnings.push(`${reason} A backup could not be written.`);
    }
  }

  for (const [id, system] of Object.entries(plain(bundled) ? bundled : {})) {
    const valid = hasID(id) ? validateSystem(system) : 'Unknown system ID.';
    if (valid !== true || system.id !== id || system.locked !== true) {
      warnings.push(`Bundled system ${id} was ignored: ${valid !== true ? valid : 'it must be locked and match its ID.'}`);
      continue;
    }
    fixed.set(id, clone(system));
  }

  (function load() {
    if (!store) return;
    let raw;
    try { raw = store.getItem(key); } catch (error) {
      warnings.push('Saved solar systems could not be read.');
      return;
    }
    if (raw === null) return;

    let data;
    try { data = JSON.parse(raw); } catch (error) {
      backup(raw, 'Saved solar systems were unreadable.');
      return;
    }
    if (!plain(data) || data.format !== SOLAR_STORE_FORMAT || data.version !== SOLAR_STORE_VERSION || !plain(data.systems)) {
      backup(raw, 'Saved solar systems had an unsupported format.');
      return;
    }

    let skipped = false;
    for (const [id, system] of Object.entries(data.systems)) {
      const valid = hasID(id) ? validateSystem(system) : 'Unknown system ID.';
      if (valid !== true || system.id !== id) {
        skipped = true;
        warnings.push(`Saved system ${id} was skipped: ${valid !== true ? valid : 'ID mismatch.'}`);
        continue;
      }
      local.set(id, clone(system));
    }
    if (skipped) backup(raw, 'Some saved systems were invalid.');
  })();

  function emit(type, id) {
    for (const listener of [...listeners]) {
      try { listener({ type, id }); } catch (error) { console.error('Solar system listener failed:', error); }
    }
  }

  function persist() {
    if (!store) return ok({ persistent: false });
    try {
      const systems = {};
      for (const [id, system] of local) systems[id] = system;
      store.setItem(key, JSON.stringify({
        format: SOLAR_STORE_FORMAT,
        version: SOLAR_STORE_VERSION,
        savedAt: new Date().toISOString(),
        systems
      }));
      return ok({ persistent: true });
    } catch (error) {
      return fail('storage-failed', `Browser storage rejected the save: ${error?.message || error}`);
    }
  }

  function commit(id, system, eventType) {
    const previous = local.has(id) ? local.get(id) : undefined;
    if (system === null) local.delete(id); else local.set(id, system);
    const result = persist();
    if (!result.ok) {
      if (previous === undefined) local.delete(id); else local.set(id, previous);
      return result;
    }
    emit(eventType, id);
    return ok({ persistent: result.persistent, system: system ? clone(system) : null });
  }

  const isLocked = id => fixed.has(id) || local.get(id)?.locked === true;
  const source = id => fixed.has(id) ? 'bundled' : local.has(id) ? 'saved' : 'default';

  function current(id) {
    if (fixed.has(id)) return clone(fixed.get(id));
    if (local.has(id)) return clone(local.get(id));
    return generateSystem(id);
  }

  function requireID(id) {
    if (!hasID(id)) throw new Error(`Unknown solar system ID: ${id}`);
  }

  return Object.freeze({
    ids: SYSTEM_IDS,

    get(id) { requireID(id); return current(id); },

    info(id) {
      requireID(id);
      return { id, source: source(id), locked: isLocked(id), stored: local.has(id) || fixed.has(id) };
    },

    list() {
      return SYSTEM_IDS.map(id => {
        const s = current(id);
        return {
          id,
          source: source(id),
          locked: isLocked(id),
          starType: s.star.type,
          planetCount: s.planets.length,
          asteroidFieldCount: s.asteroidFields.length
        };
      });
    },

    status() {
      return {
        persistent: store !== null,
        storageKey: key,
        bundledCount: fixed.size,
        savedCount: local.size,
        lockedCount: SYSTEM_IDS.filter(isLocked).length,
        warnings: warnings.slice()
      };
    },

    // Persist the current (possibly default) design as an unlocked draft.
    ensureStored(id) {
      requireID(id);
      if (fixed.has(id) || local.has(id)) return ok({ system: current(id), persistent: store !== null });
      return commit(id, generateSystem(id), 'saved');
    },

    // Build a NEW random design. Does not save; call save() to keep it.
    generate(id, { params, seed } = {}) {
      requireID(id);
      if (isLocked(id)) return fail('locked', `${id} is locked. Unlock it before generating a new design.`);
      const base = local.get(id)?.params ?? defaultParams();
      const next = sanitizeParams({ ...base, ...(plain(params) ? params : {}) });
      const useSeed = Number.isInteger(seed) && seed >= 0 && seed <= 4294967295 ? seed : randomSeed();
      return ok({ system: generateSystem(id, { seed: useSeed, params: next }) });
    },

    // Save an unlocked draft. Use lock() to make it permanent.
    save(system) {
      if (!plain(system) || !hasID(system.id)) return fail('unknown-system', 'Unknown or missing system ID.');
      const valid = validateSystem(system);
      if (valid !== true) return fail('invalid-system', valid);
      if (system.locked) return fail('use-lock', 'Save drafts unlocked, then call lock().');
      if (isLocked(system.id)) return fail('locked', `${system.id} is locked and cannot be changed.`);
      return commit(system.id, clone(system), 'saved');
    },

    lock(id) {
      requireID(id);
      if (fixed.has(id)) return ok({ system: current(id), persistent: store !== null });
      const system = { ...current(id), locked: true };
      return commit(id, system, 'locked');
    },

    // Developer action. Bundled systems cannot be unlocked here.
    unlock(id) {
      requireID(id);
      if (fixed.has(id)) return fail('bundled', `${id} ships with the game and cannot be unlocked here.`);
      if (!isLocked(id)) return ok({ system: current(id), persistent: store !== null });
      return commit(id, { ...local.get(id), locked: false }, 'unlocked');
    },

    // Discard this browser's saved design; the default returns on next get().
    reset(id) {
      requireID(id);
      if (isLocked(id)) return fail('locked', `${id} is locked. Unlock it first.`);
      if (!local.has(id)) return ok({ system: current(id), persistent: store !== null });
      return commit(id, null, 'reset');
    },

    exportJSON({ includeDefaults = true, lockAll = false } = {}) {
      const systems = {};
      for (const id of SYSTEM_IDS) {
        if (!includeDefaults && !fixed.has(id) && !local.has(id)) continue;
        const system = current(id);
        systems[id] = lockAll ? { ...system, locked: true } : system;
      }
      return JSON.stringify({
        format: SOLAR_STORE_FORMAT,
        version: SOLAR_STORE_VERSION,
        exportedAt: new Date().toISOString(),
        systems
      }, null, 2);
    },

    // All-or-nothing. Bundled systems can never be replaced.
    importJSON(text, { replaceLocked = false } = {}) {
      if (typeof text !== 'string' || !text.trim()) return fail('empty', 'Import text is empty.');
      if (text.length > MAX_IMPORT_CHARACTERS) return fail('too-large', 'Import file is too large.');
      let data;
      try { data = JSON.parse(text); } catch (error) { return fail('parse', 'Import is not valid JSON.'); }
      if (!plain(data) || data.format !== SOLAR_STORE_FORMAT || data.version !== SOLAR_STORE_VERSION || !plain(data.systems)) {
        return fail('format', 'Import is not an Andromeda solar systems file.');
      }

      const accepted = new Map();
      const problems = [];
      for (const [id, system] of Object.entries(data.systems)) {
        const valid = hasID(id) ? validateSystem(system) : 'Unknown system ID.';
        if (valid !== true || system.id !== id) problems.push(`${id}: ${valid !== true ? valid : 'ID mismatch.'}`);
        else if (fixed.has(id)) problems.push(`${id}: bundled systems cannot be replaced.`);
        else if (isLocked(id) && !replaceLocked) problems.push(`${id}: locked in this browser.`);
        else accepted.set(id, clone(system));
      }
      if (problems.length) return { ...fail('import-rejected', 'Nothing was imported.'), problems };

      const snapshot = new Map(local);
      for (const [id, system] of accepted) local.set(id, system);
      const result = persist();
      if (!result.ok) {
        local.clear();
        for (const [id, system] of snapshot) local.set(id, system);
        return result;
      }
      emit('imported', null);
      return ok({ imported: accepted.size, persistent: result.persistent });
    },

    subscribe(listener) {
      if (typeof listener !== 'function') throw new Error('Listener must be a function.');
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  });
}

let active = null;

export function initializeSolarSystemStore(options = {}) {
  if (active) throw new Error('The solar system store is already initialized.');
  active = createSolarSystemStore(options);
  return active;
}

export function getSolarSystemStore() {
  return active ?? initializeSolarSystemStore();
}

export function disposeSolarSystemStore() {
  active = null;
}

export { SOLAR_SYSTEM_SCHEMA };
