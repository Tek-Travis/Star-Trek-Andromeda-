// solarSystemEditor.js  (editor v2: cinematic scale)
// Developer control panel for designing the 25 solar systems.
//
//   Generator  - star type, star size, planet count, planet size,
//                planet type count, asteroid fields, Random button.
//                Moving a generator slider rebuilds the system from its
//                current seed; Random picks a new seed.
//   Planet     - pick a planet, then slide its type, size, and orbit.
//   Save       - Save draft, Revert, Lock (permanent), Unlock, Reset,
//                Export all 25, Import.
//
// It owns only its own panel. It reads and writes designs through the
// solar system store, draws through the solar system view, and never
// touches the scene, camera, ship, or expedition save.
//
// v2: sizes are in the generator's cinematic scale (the ship is 20 units
// long; planets are thousands of units across). Planet size and orbit
// sliders now show ship lengths and use steps that fit those ranges, and a
// small readout shows how large the system is and how long it takes to
// cross. Panel text is plain ASCII, so it cannot turn into garbled
// characters if a file is saved with the wrong encoding.
//
// Early production: the panel is a developer tool. Set
// ENABLE_SYSTEM_EDITOR to false before shipping to remove it entirely.
// main.js decides when to open it (the Designer button or F2).

import {
  LIMITS,
  PLANET_TYPES,
  STAR_TYPES,
  SHIP_LENGTH,
  editPlanet,
  systemExtent
} from './solarSystemGenerator.js';

export const SOLAR_EDITOR_VERSION = 2;
export const ENABLE_SYSTEM_EDITOR = true;

const PANEL_ID = 'solar-system-editor';
const STYLE_ID = 'solar-system-editor-style';
const DEBOUNCE_MS = 60;

// Approximate top cruise speed in open space, for the crossing-time readout.
// main.js caps speed near this value.
const CRUISE_SPEED = 15000;

const PLANET_TYPE_IDS = Object.keys(PLANET_TYPES);
const STAR_TYPE_IDS = Object.keys(STAR_TYPES);

const STYLE = `
  #${PANEL_ID}{position:fixed;top:12px;right:12px;bottom:12px;width:310px;
    z-index:9000;overflow-y:auto;box-sizing:border-box;padding:10px 12px;
    background:rgba(18,22,30,.92);color:#e8eef5;border:1px solid rgba(255,255,255,.22);
    border-radius:8px;font:12px/1.4 Arial,sans-serif}
  #${PANEL_ID}[hidden]{display:none!important}
  #${PANEL_ID} *{box-sizing:border-box}
  #${PANEL_ID} h2{margin:0;font-size:14px}
  #${PANEL_ID} h3{margin:14px 0 6px;font-size:12px;letter-spacing:.06em;
    text-transform:uppercase;color:#9fb6cc}
  #${PANEL_ID} .sse-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
  #${PANEL_ID} .sse-state{margin:4px 0 0;color:#b8c7d6}
  #${PANEL_ID} .sse-status{margin:8px 0 0;min-height:1.4em;color:#bfe3c8}
  #${PANEL_ID} .sse-status[data-error="true"]{color:#ffb4a8}
  #${PANEL_ID} .sse-note{margin:6px 0 0;color:#f0d9a0}
  #${PANEL_ID} .sse-scale{margin:6px 0 0;color:#a9c4dc}
  #${PANEL_ID} .sse-row{display:block;margin:7px 0}
  #${PANEL_ID} .sse-line{display:flex;justify-content:space-between;gap:8px}
  #${PANEL_ID} .sse-value{color:#fff;font-variant-numeric:tabular-nums}
  #${PANEL_ID} input[type=range]{width:100%;margin:2px 0 0}
  #${PANEL_ID} select{width:100%;padding:3px;background:#0f141c;color:#fff;
    border:1px solid rgba(255,255,255,.3);border-radius:4px}
  #${PANEL_ID} button{margin:3px 4px 3px 0;padding:5px 9px;cursor:pointer;
    background:#27364a;color:#fff;border:1px solid rgba(255,255,255,.3);border-radius:4px}
  #${PANEL_ID} button:disabled{opacity:.4;cursor:default}
  #${PANEL_ID} button[data-danger="true"]{background:#5a2b2b}
`;

function defaultDownload(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function disabledEditor() {
  const no = () => false;
  return Object.freeze({
    enabled: false,
    open: no, close: no, toggle: no, selectPlanet: no, isOpen: no, isDirty: no,
    getDraft: () => null, getSystemID: () => null, dispose() {}
  });
}

const grouped = value => Math.round(value).toLocaleString('en-US');
const inShips = value => `${grouped(value / SHIP_LENGTH)} ships`;

// A slider step that gives about 400 positions across the range.
function stepFor(lo, hi) {
  const raw = (hi - lo) / 400;
  if (raw <= 1) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  return Math.max(1, Math.round(raw / magnitude) * magnitude);
}

export function createSolarSystemEditor({
  store,
  view,
  container = null,
  onChange = null,
  confirm = message => window.confirm(message),
  download = defaultDownload,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = handle => clearTimeout(handle)
} = {}) {
  if (!ENABLE_SYSTEM_EDITOR) return disabledEditor();

  for (const method of ['get', 'info', 'generate', 'save', 'lock', 'unlock', 'reset', 'exportJSON', 'importJSON', 'subscribe']) {
    if (typeof store?.[method] !== 'function') throw new Error(`Solar system editor needs store.${method}().`);
  }
  for (const method of ['show', 'setSelected']) {
    if (typeof view?.[method] !== 'function') throw new Error(`Solar system editor needs view.${method}().`);
  }

  let systemID = null;
  let draft = null;
  let selectedPlanet = null;
  let manualEdits = false;
  let opened = false;
  let disposed = false;
  let writing = false;
  let pendingGenerator = {};
  let pendingPlanet = {};
  const timers = new Map();

  let panel = null;
  let styleElement = null;
  let unsubscribe = null;
  const ui = {};

  const jobs = new Map();

  function later(key, fn) {
    if (timers.has(key)) clearTimer(timers.get(key));
    jobs.set(key, fn);
    timers.set(key, setTimer(() => {
      timers.delete(key);
      const job = jobs.get(key);
      jobs.delete(key);
      job?.();
    }, DEBOUNCE_MS));
  }

  function flush() {
    for (const handle of timers.values()) clearTimer(handle);
    timers.clear();
    const queued = [...jobs.values()];
    jobs.clear();
    for (const job of queued) job();
  }

  function cancelPending() {
    for (const handle of timers.values()) clearTimer(handle);
    timers.clear();
    jobs.clear();
    pendingGenerator = {};
    pendingPlanet = {};
  }

  function write(action) {
    writing = true;
    try { return action(); } finally { writing = false; }
  }

  const info = () => store.info(systemID);

  function isDirty() {
    return Boolean(draft) && JSON.stringify(draft) !== JSON.stringify(store.get(systemID));
  }

  function setStatus(message, error = false) {
    if (!ui.status) return;
    ui.status.textContent = message;
    ui.status.dataset.error = String(error);
  }

  function el(tag, className = '', text = null) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== null) node.textContent = text;
    return node;
  }

  function button(label, handler, danger = false) {
    const node = el('button', '', label);
    node.type = 'button';
    if (danger) node.dataset.danger = 'true';
    node.addEventListener('click', handler);
    return node;
  }

  function slider(parent, { label, min, max, step, format = String, onInput }) {
    const row = el('label', 'sse-row');
    const line = el('span', 'sse-line');
    const name = el('span', '', label);
    const value = el('span', 'sse-value');
    line.append(name, value);

    const input = el('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);

    const control = { row, input, value, busy: false, format };
    input.addEventListener('input', () => {
      control.busy = true;
      value.textContent = format(Number(input.value));
      onInput(Number(input.value));
    });
    input.addEventListener('change', () => { control.busy = false; });

    row.append(line, input);
    parent.append(row);

    control.sync = (next, lo, hi, stepSize) => {
      if (lo !== undefined) input.min = String(lo);
      if (hi !== undefined) input.max = String(hi);
      if (stepSize !== undefined) input.step = String(stepSize);
      if (control.busy) return;
      input.value = String(next);
      value.textContent = format(next);
    };
    return control;
  }

  function section(title) {
    const wrapper = el('div');
    wrapper.append(el('h3', '', title));
    panel.append(wrapper);
    return wrapper;
  }

  // ----- applying changes -------------------------------------------------

  function applyDraft(next, { manual = false } = {}) {
    try {
      view.show(next);
    } catch (error) {
      setStatus(`Could not draw that system: ${error?.message || error}`, true);
      if (draft) { try { view.show(draft); } catch (ignored) { /* keep going */ } }
      return false;
    }

    draft = next;
    if (manual) manualEdits = true;

    if (!draft.planets.some(p => p.id === selectedPlanet)) {
      selectedPlanet = draft.planets[0]?.id ?? null;
    }
    view.setSelected(selectedPlanet);
    refresh();
    if (onChange) {
      try { onChange(JSON.parse(JSON.stringify(draft))); } catch (error) { console.warn(error); }
    }
    return true;
  }

  function generatorChanged(key, value) {
    if (!draft || info().locked) return;
    pendingGenerator[key] = value;
    later('generator', () => {
      const params = { ...draft.params, ...pendingGenerator };
      pendingGenerator = {};
      const result = write(() => store.generate(systemID, { params, seed: draft.seed }));
      if (!result.ok) {
        setStatus(result.message || 'Could not rebuild the system.', true);
        refresh();
        return;
      }
      manualEdits = false;
      applyDraft(result.system);
      setStatus('Rebuilt from the generator settings. Not saved yet.');
    });
  }

  function planetChanged(key, value) {
    if (!draft || !selectedPlanet || info().locked) return;
    pendingPlanet.id = selectedPlanet;
    pendingPlanet[key] = value;
    later('planet', () => {
      const { id, ...changes } = pendingPlanet;
      pendingPlanet = {};
      if (!draft || !draft.planets.some(p => p.id === id)) return;
      const result = editPlanet(draft, id, changes);
      if (!result.ok) {
        setStatus(result.message || 'Could not change that planet.', true);
        refresh();
        return;
      }
      applyDraft(result.system, { manual: true });
      setStatus('Planet changed. Not saved yet.');
    });
  }

  // ----- actions ----------------------------------------------------------

  function randomize() {
    flush();
    if (!draft || info().locked) return;
    const result = write(() => store.generate(systemID, { params: draft.params }));
    if (!result.ok) { setStatus(result.message || 'Could not generate.', true); return; }
    manualEdits = false;
    applyDraft(result.system);
    setStatus('New random system. Not saved yet.');
  }

  function saveDraft() {
    flush();
    if (!draft) return;
    const result = write(() => store.save(draft));
    if (!result.ok) { setStatus(result.message || 'Save failed.', true); return; }
    refresh();
    setStatus(result.persistent === false
      ? 'Saved for this session only: browser storage is unavailable.'
      : 'Draft saved. You can still change it until you lock it.');
  }

  function lockSystem() {
    flush();
    if (!draft || info().locked) return;
    if (!confirm(`Lock ${systemID} permanently? Locked systems cannot be changed or regenerated.`)) return;
    const saved = write(() => store.save(draft));
    if (!saved.ok) { setStatus(saved.message || 'Save failed, so nothing was locked.', true); return; }
    const locked = write(() => store.lock(systemID));
    if (!locked.ok) { setStatus(locked.message || 'Lock failed.', true); refresh(); return; }
    applyDraft(store.get(systemID));
    setStatus(`${systemID} is locked.`);
  }

  function unlockSystem() {
    if (!draft || !info().locked) return;
    const result = write(() => store.unlock(systemID));
    if (!result.ok) { setStatus(result.message || 'Unlock failed.', true); return; }
    applyDraft(store.get(systemID));
    setStatus(`${systemID} is unlocked for editing.`);
  }

  function revert() {
    cancelPending();
    if (!draft) return;
    manualEdits = false;
    applyDraft(store.get(systemID));
    setStatus('Unsaved changes discarded.');
  }

  function resetSystem() {
    cancelPending();
    if (!draft || info().locked) return;
    if (!confirm(`Discard the saved design for ${systemID} and return to its default?`)) return;
    const result = write(() => store.reset(systemID));
    if (!result.ok) { setStatus(result.message || 'Reset failed.', true); return; }
    manualEdits = false;
    applyDraft(store.get(systemID));
    setStatus('Returned to the default design.');
  }

  function exportAll() {
    flush();
    try {
      download('andromeda-solar-systems.json', store.exportJSON({ includeDefaults: true }));
      setStatus('Exported all 25 systems. Unsaved changes are not included.');
    } catch (error) {
      setStatus(`Export failed: ${error?.message || error}`, true);
    }
  }

  async function importFile(file) {
    if (!file) return;
    let text;
    try { text = await file.text(); } catch (error) {
      setStatus('That file could not be read.', true);
      return;
    }
    if (disposed) return;
    const result = write(() => store.importJSON(text));
    if (!result.ok) {
      const detail = result.problems?.length ? ` ${result.problems.slice(0, 3).join(' ')}` : '';
      setStatus(`${result.message || 'Import failed.'}${detail}`, true);
      return;
    }
    if (draft && !isDirty()) applyDraft(store.get(systemID)); else refresh();
    setStatus(`Imported ${result.imported} systems.`);
  }

  // ----- panel ------------------------------------------------------------

  function build() {
    document.getElementById(STYLE_ID)?.remove();
    document.getElementById(PANEL_ID)?.remove();

    styleElement = el('style');
    styleElement.id = STYLE_ID;
    styleElement.textContent = STYLE;
    document.head.append(styleElement);

    panel = el('section');
    panel.id = PANEL_ID;
    panel.hidden = true;
    panel.setAttribute('aria-label', 'Solar system designer');
    for (const type of ['keydown', 'keyup']) {
      panel.addEventListener(type, event => event.stopPropagation());
    }

    const head = el('div', 'sse-head');
    ui.title = el('h2', '', 'Solar system designer');
    head.append(ui.title, button('Close', () => close()));
    panel.append(head);

    ui.state = el('p', 'sse-state');
    ui.status = el('p', 'sse-status');
    ui.status.dataset.error = 'false';
    ui.status.setAttribute('role', 'status');
    panel.append(ui.state, ui.status);

    const gen = section('Generator');
    const starRow = el('label', 'sse-row');
    starRow.append(el('span', '', 'Star type'));
    ui.starType = el('select');
    for (const id of ['random', ...STAR_TYPE_IDS]) {
      const option = el('option', '', id === 'random' ? 'Random' : STAR_TYPES[id].label);
      option.value = id;
      ui.starType.append(option);
    }
    ui.starType.addEventListener('change', () => generatorChanged('starType', ui.starType.value));
    starRow.append(ui.starType);
    gen.append(starRow);

    ui.generators = {};
    const defs = [
      ['starSize', 'Star size', 0.05, v => `${v.toFixed(2)}x`],
      ['planetCount', 'Planets', 1, v => String(v)],
      ['planetSize', 'Planet size', 0.05, v => `${v.toFixed(2)}x`],
      ['planetTypeCount', 'Planet types', 1, v => String(v)],
      ['asteroidFields', 'Asteroid fields', 1, v => String(v)]
    ];
    for (const [key, label, step, format] of defs) {
      ui.generators[key] = slider(gen, {
        label, min: LIMITS[key].min, max: LIMITS[key].max, step, format,
        onInput: value => generatorChanged(key, value)
      });
    }
    ui.scale = el('p', 'sse-scale');
    ui.note = el('p', 'sse-note', 'Moving a generator slider rebuilds the system and replaces your planet edits.');
    ui.note.hidden = true;
    ui.random = button('Random generate', randomize);
    gen.append(ui.scale, ui.note, ui.random);

    const planet = section('Planet');
    const pickRow = el('label', 'sse-row');
    pickRow.append(el('span', '', 'Selected planet'));
    ui.planetSelect = el('select');
    ui.planetSelect.addEventListener('change', () => selectPlanet(ui.planetSelect.value));
    pickRow.append(ui.planetSelect);
    planet.append(pickRow);

    ui.planetType = slider(planet, {
      label: 'Type', min: 0, max: PLANET_TYPE_IDS.length - 1, step: 1,
      format: v => PLANET_TYPES[PLANET_TYPE_IDS[v]]?.label ?? '',
      onInput: value => planetChanged('type', PLANET_TYPE_IDS[value])
    });
    ui.planetSize = slider(planet, {
      label: 'Size (radius)', min: 1000, max: 100000, step: 100,
      format: v => `${grouped(v)} u (${inShips(v)})`,
      onInput: value => planetChanged('radius', value)
    });
    ui.planetOrbit = slider(planet, {
      label: 'Orbit distance', min: 100000, max: 3000000, step: 10000,
      format: v => `${grouped(v)} u`,
      onInput: value => planetChanged('orbitRadius', value)
    });
    ui.noPlanets = el('p', 'sse-note', 'This system has no planets.');
    planet.append(ui.noPlanets);

    const saving = section('Save');
    ui.save = button('Save draft', saveDraft);
    ui.revert = button('Revert', revert);
    ui.lock = button('Lock permanently', lockSystem, true);
    ui.unlock = button('Unlock', unlockSystem);
    ui.reset = button('Reset to default', resetSystem);
    ui.export = button('Export all 25', exportAll);
    ui.import = button('Import', () => ui.file.click());
    ui.file = el('input');
    ui.file.type = 'file';
    ui.file.accept = 'application/json,.json';
    ui.file.hidden = true;
    ui.file.addEventListener('change', () => {
      const file = ui.file.files?.[0];
      ui.file.value = '';
      importFile(file);
    });
    saving.append(ui.save, ui.revert, ui.lock, ui.unlock, ui.reset, ui.export, ui.import, ui.file);

    (container || document.body).append(panel);
  }

  function refresh() {
    if (!panel || !draft || !systemID) return;
    const state = info();
    const locked = state.locked;
    const dirty = isDirty();

    ui.title.textContent = `${systemID} solar system`;
    ui.state.textContent =
      `${locked ? 'Locked' : 'Unlocked'} - ${state.source}${dirty ? ' - unsaved changes' : ''}`;

    ui.starType.value = draft.params.starType;
    ui.starType.disabled = locked;
    for (const [key, control] of Object.entries(ui.generators)) {
      control.sync(draft.params[key]);
      control.input.disabled = locked;
    }
    ui.note.hidden = !manualEdits;

    const extent = systemExtent(draft);
    ui.scale.textContent =
      `Star radius ${grouped(draft.star.radius)} u (${inShips(draft.star.radius)}). `
      + `System ${(extent / 1e6).toFixed(2)} million u wide, `
      + `about ${Math.round(extent / CRUISE_SPEED)} s to cross at top speed.`;

    ui.planetSelect.replaceChildren();
    for (const p of draft.planets) {
      const option = el('option', '', `${p.name} - ${PLANET_TYPES[p.type].label}`);
      option.value = p.id;
      ui.planetSelect.append(option);
    }
    const planet = draft.planets.find(p => p.id === selectedPlanet) || null;
    if (planet) ui.planetSelect.value = planet.id;
    ui.planetSelect.disabled = !planet;
    ui.noPlanets.hidden = Boolean(planet);

    if (planet) {
      const def = PLANET_TYPES[planet.type];
      const sizeLo = Math.floor(def.radius[0] * LIMITS.planetSize.min);
      const sizeHi = Math.ceil(def.radius[1] * LIMITS.planetSize.max);
      const orbitLo = Math.ceil(draft.star.radius * 1.6);
      const orbitHi = Math.ceil(Math.max(extent * 1.25, orbitLo + 100000));

      ui.planetType.sync(PLANET_TYPE_IDS.indexOf(planet.type));
      ui.planetSize.sync(planet.radius, sizeLo, sizeHi, stepFor(sizeLo, sizeHi));
      ui.planetOrbit.sync(planet.orbitRadius, orbitLo, orbitHi, stepFor(orbitLo, orbitHi));
    }
    for (const control of [ui.planetType, ui.planetSize, ui.planetOrbit]) {
      control.input.disabled = locked || !planet;
    }

    ui.random.disabled = locked;
    ui.save.disabled = locked || (!dirty && state.stored);
    ui.revert.disabled = !dirty;
    ui.lock.disabled = locked;
    ui.unlock.disabled = !locked;
    ui.reset.disabled = locked || state.source !== 'saved';
  }

  function selectPlanet(id) {
    if (!draft) return false;
    flush();
    if (!draft.planets.some(p => p.id === id)) return false;
    selectedPlanet = id;
    view.setSelected(id);
    refresh();
    return true;
  }

  function confirmLeaveDirty() {
    if (!draft || !isDirty()) return true;
    return confirm(`${systemID} has unsaved changes. Discard them?`);
  }

  function open(id) {
    if (disposed) return false;
    if (typeof id !== 'string') return false;
    if (draft && id !== systemID && !confirmLeaveDirty()) return false;

    let system;
    try { system = store.get(id); } catch (error) { return false; }

    cancelPending();
    if (!panel) {
      build();
      unsubscribe = store.subscribe(() => { if (!writing && !disposed) refresh(); });
    }

    systemID = id;
    draft = null;
    selectedPlanet = system.planets[0]?.id ?? null;
    manualEdits = false;
    opened = true;

    if (!applyDraft(system)) { opened = false; return false; }
    panel.hidden = false;
    setStatus(info().locked ? 'This system is locked.' : '');
    return true;
  }

  function close() {
    if (!opened) return true;
    flush();
    if (!confirmLeaveDirty()) return false;
    cancelPending();
    if (draft && isDirty()) applyDraft(store.get(systemID));
    panel.hidden = true;
    opened = false;
    return true;
  }

  return Object.freeze({
    enabled: true,
    open,
    close,
    toggle(id = systemID) { return opened ? close() : open(id); },
    selectPlanet,
    isOpen: () => opened,
    isDirty: () => isDirty(),
    getDraft: () => (draft ? JSON.parse(JSON.stringify(draft)) : null),
    getSystemID: () => systemID,
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelPending();
      unsubscribe?.();
      panel?.remove();
      styleElement?.remove();
      panel = null;
      opened = false;
    }
  });
}
