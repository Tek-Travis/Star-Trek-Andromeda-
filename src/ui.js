import { ship, keys } from './state.js';
import {
  getNavigationState, getDiscoveryRecords, exportDiscoveryJSON,
  navigateTo, cancelNavigation
} from './navigation.js';
import { mountManagementPanel } from './uiRenderer.js';
import {
  getEngineeringPanel, getEngineeringEventDescription
} from './engineering.js';
import { getCargoPanel, getCargoEventDescription } from './cargo.js';
import { getGameStore, isGameStoreInitialized } from './gameStore.js';
import {
  getExpeditionSaveLoadStatus,
  saveExpedition,
  loadExpedition,
  exportExpeditionJSON,
  importExpeditionJSON,
  validateExpeditionSave
} from './saveLoad.js';

/**
 * Management UI — expedition save/load integration.
 *
 * Coordinated installation:
 *   saveLoad.js, navigation.js, main.js, and this ui.js.
 *
 * HTML still loads ui.js only. Do not add a main.js script tag.
 * No changes to galaxy.js, galaxy settings, or the generic renderer.
 *
 * UI remains presentation/command routing:
 *   No simulation steps, resource math, or direct inventory changes.
 *   Opening management does not pause or cancel a course.
 *
 * Expedition operations:
 *   Save — replaces the single browser-local expedition slot.
 *   Load — validates and replaces the active expedition after confirmation.
 *   Export — downloads a snapshot of the current expedition.
 *   Import — reads, validates, and loads a selected expedition JSON file.
 *
 * Import does not overwrite the browser save slot.
 * Successful loads remain paused; close management and press P to resume.
 *
 * Legacy session reports are not authoritative and are not saved.
 * They are cleared on store restoration to avoid mixing expeditions.
 */
export const MANAGEMENT_UI_VERSION = 4;

const MAX_REPORTS = 150;
const MAX_VISIBLE_EVENTS = 150;
const MAX_IMPORT_BYTES = 16 * 1024 * 1024;

let instance = null;
let requestedStore = null;

const num = (value, fallback = 0) =>
  Number.isFinite(value) ? value : fallback;

const escapeHTML = value => String(value).replace(/[&<>"']/g, c => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[c]));

function validateStore(store) {
  if (
    !store
    || typeof store.getState !== 'function'
    || typeof store.dispatch !== 'function'
    || typeof store.subscribe !== 'function'
  ) {
    throw new Error(
      'Provide an initialized central store with getState(), '
      + 'dispatch(), and subscribe().'
    );
  }
}

export function isManagementOpen() {
  return Boolean(instance?.isOpen());
}
export function openManagement(section = 'overview') {
  instance?.open(section);
}
export function closeManagement() {
  instance?.close();
}
export function toggleManagement() {
  instance?.toggle();
}
export function connectGameStore(store) {
  validateStore(store);
  requestedStore = store;
  instance?.connectGameStore(store);
  return store;
}
export function reportCrew(message, options = {}) {
  return instance?.report(message, { ...options, side: 'left' });
}
export function reportOperations(message, options = {}) {
  return instance?.report(message, { ...options, side: 'right' });
}

export function createUI() {
  if (instance) return instance;

  if (!document.body || !document.querySelector('#game')) {
    throw new Error('The UI requires a document body and the #game canvas.');
  }

  for (const id of [
    'hud', 'gameover', 'boot-error', 'andromeda-ui-style'
  ]) {
    document.getElementById(id)?.remove();
  }

  const style = document.createElement('style');
  style.id = 'andromeda-ui-style';
  style.textContent = `
    #game{display:block;width:100vw;height:100vh;touch-action:none}
    #hud.ae-management{position:fixed;inset:0;z-index:100;pointer-events:none;color:#fff;font:13px/1.55 'Segoe UI',Tahoma,Arial,sans-serif}
    #hud.ae-management *{box-sizing:border-box}
    #hud.ae-management [hidden]{display:none!important}
    #hud.ae-management button,#hud.ae-management input,#hud.ae-management textarea,#hud.ae-management select{font:inherit;color:#fff}
    #hud.ae-management button{padding:7px 10px;border:1px solid #ffffff40;border-radius:6px;background:#ffffff12;cursor:pointer}
    #hud.ae-management button:hover:not(:disabled){background:#ffffff24;border-color:#ffffff99}
    #hud.ae-management button:disabled{color:#aaa;cursor:default;background:transparent}
    #hud.ae-management button:focus-visible,#hud.ae-management summary:focus-visible,#hud.ae-management textarea:focus-visible{outline:2px solid #fff;outline-offset:3px}
    #hud.ae-management #ship-management{position:absolute;inset:0;padding:24px;display:grid;place-items:center;background:#00000029;pointer-events:auto}
    #hud.ae-management .sm-window{width:min(1050px,100%);height:min(760px,86vh);height:min(760px,86dvh);display:flex;flex-direction:column;min-height:0;overflow:hidden;border:1px solid #ffffff42;border-radius:14px;background:rgba(42,43,43,.76);-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px);box-shadow:0 16px 60px #0000005c,inset 0 1px 0 #ffffff1f}
    #hud.ae-management .sm-header{padding:16px 18px;display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:1px solid #ffffff2b;flex:none}
    #hud.ae-management .sm-header h1{margin:0;font-size:17px;font-weight:500;letter-spacing:1.5px}
    #hud.ae-management .sm-header p{margin:3px 0 0;color:#d0d0d0;font-size:12px}
    #hud.ae-management .sm-body{display:grid;grid-template-columns:205px minmax(0,1fr);flex:1;min-height:0}
    #hud.ae-management .sm-tabs{display:flex;flex-direction:column;gap:5px;padding:12px;border-right:1px solid #ffffff2b;overflow:auto;overscroll-behavior:contain}
    #hud.ae-management .sm-tabs button{text-align:left;border-color:transparent;background:transparent;padding:9px 10px}
    #hud.ae-management .sm-tabs button[aria-selected=true]{border-color:#ffffff59;background:#ffffff1f}
    #hud.ae-management .sm-tabs button[data-attention=true]::after{content:' •';color:#fff}
    #hud.ae-management .sm-pages{min-width:0;min-height:0;padding:20px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
    #hud.ae-management .sm-footer{padding:9px 18px;border-top:1px solid #ffffff2b;color:#d0d0d0;font-size:11px;flex:none}
    #hud.ae-management h2{margin:0 0 12px;font-size:18px;font-weight:500;color:#fff}
    #hud.ae-management h3{margin:18px 0 8px;font-size:13px;font-weight:600;color:#fff}
    #hud.ae-management p{margin:0 0 12px}
    #hud.ae-management .sm-muted{color:#d0d0d0;font-size:12px}
    #hud.ae-management .sm-unavailable{color:#b5b5b5;font-size:12px;border-left:2px solid #ffffff3d;padding:8px 12px}
    #hud.ae-management .sm-stats{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 18px;margin:12px 0}
    #hud.ae-management .sm-stats dt{color:#d0d0d0}
    #hud.ae-management .sm-stats dd{margin:0;text-align:right;overflow-wrap:anywhere}
    #hud.ae-management .sm-actions{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}
    #hud.ae-management .sm-report{margin:9px 0;padding:11px;border:1px solid #fff3;border-radius:6px}
    #hud.ae-management .sm-report header{font-size:11px;margin-bottom:5px;color:#d0d0d0}
    #hud.ae-management .sm-report p,#hud.ae-management .sm-report pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text}
    #hud.ae-management .sm-report pre{font:11px/1.5 monospace;max-height:180px;overflow:auto}
    #hud.ae-management .sm-report[data-level=warning],#hud.ae-management .sm-report[data-level=error]{border-left:3px solid #fff}
    #hud.ae-management .sm-discovery{padding:10px 0;border-top:1px solid #ffffff29}
    #hud.ae-management .sm-discovery p{margin:5px 0}
    #hud.ae-management textarea{width:100%;min-height:170px;padding:10px;resize:vertical;border:1px solid #ffffff40;border-radius:6px;background:#00000026;font:12px/1.5 monospace}
    #hud.ae-management details{margin:12px 0;border-top:1px solid #ffffff2e;padding-top:10px}
    #hud.ae-management summary{cursor:pointer}
    #hud.ae-management details>div{padding-top:10px}
    #hud.ae-management #ship-panel{position:static;inset:auto;width:auto;max-width:none;padding:0;border:0;background:none;box-shadow:none;backdrop-filter:none}
    #hud.ae-management .bar-row{margin:12px 0}
    #hud.ae-management .bar-label{display:flex;justify-content:space-between;gap:8px;font-size:12px;color:#fff}
    #hud.ae-management .bar-track{height:5px;margin-top:5px;border:0;background:#ffffff29;border-radius:4px;overflow:hidden}
    #hud.ae-management .bar-fill{height:100%;background:#fff}
    #hud.ae-management #boot-error{position:static;inset:auto;display:none;background:transparent;color:#fff;border:1px solid #ffffff99;padding:10px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px}
    #hud.ae-management #toast,#hud.ae-management #starbase-panel{display:none!important}
    #hud.ae-management kbd{padding:1px 5px;border:1px solid #ffffff40;border-radius:3px;font:11px monospace;color:#fff}
    #hud.ae-management .gm-panel{color:#fff;font:inherit}
    #hud.ae-management .gm-panel .gm-card{background:#ffffff09;border-color:#fff3}
    #hud.ae-management .gm-panel .gm-value,#hud.ae-management .gm-panel h3,#hud.ae-management .gm-panel .gm-meta,#hud.ae-management .gm-panel .gm-notes{color:#d0d0d0}
    #hud.ae-management #sm-save-message{white-space:pre-wrap;overflow-wrap:anywhere}
    #hud.ae-management #sm-save-message[data-level=error]{border-left:2px solid #fff;padding-left:10px}
    @media(max-width:650px){
      #hud.ae-management #ship-management{padding:10px}
      #hud.ae-management .sm-window{height:92vh;height:92dvh}
      #hud.ae-management .sm-body{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}
      #hud.ae-management .sm-tabs{flex-direction:row;border-right:0;border-bottom:1px solid #ffffff2b;padding:8px}
      #hud.ae-management .sm-tabs button{flex:none;white-space:nowrap}
      #hud.ae-management .sm-pages{padding:14px}
      #hud.ae-management .sm-header{padding:12px}
      #hud.ae-management .sm-header h1{font-size:14px}
    }
  `;
  document.head.appendChild(style);

  const sections = [
    ['overview', 'Ship overview'],
    ['engineering', 'Engineering'],
    ['crew', 'Crew'],
    ['cargo', 'Cargo & resources'],
    ['navigation', 'Navigation'],
    ['operations', 'Operations'],
    ['tactical', 'Tactical'],
    ['captains-log', 'Captain’s Log'],
    ['settings', 'Settings']
  ];
  const aliases = {
    science: 'navigation',
    "captain's-log": 'captains-log'
  };
  const normalize = key => aliases[key] || key;
  const unavailable = message =>
    `<p class="sm-unavailable">Not implemented — ${message}</p>`;
  const page = (id, contents) =>
    `<section id="sm-page-${id}" role="tabpanel"
      aria-labelledby="sm-tab-${id}"
      ${id === 'overview' ? '' : 'hidden'}>${contents}</section>`;

  const root = document.createElement('div');
  root.id = 'hud';
  root.className = 'ae-management';
  root.dataset.managementOpen = 'false';

  root.innerHTML = `
    <section id="ship-management" hidden>
      <div class="sm-window" role="dialog" aria-modal="true"
        aria-labelledby="sm-title" aria-describedby="sm-running">
        <header class="sm-header">
          <div>
            <h1 id="sm-title">SHIP MANAGEMENT</h1>
            <p id="sm-running">Opening this menu does not pause the simulation or cancel your course.</p>
          </div>
          <button type="button" id="sm-close">Close · Esc</button>
        </header>
        <div class="sm-body">
          <nav class="sm-tabs" role="tablist"
            aria-label="Ship management sections" aria-orientation="vertical">
            ${sections.map(([id, label], index) => `
              <button type="button" role="tab" id="sm-tab-${id}"
                data-section="${id}" aria-controls="sm-page-${id}"
                aria-selected="${index === 0}"
                tabindex="${index === 0 ? '0' : '-1'}">${label}</button>
            `).join('')}
          </nav>
          <div class="sm-pages">
            ${page('overview', `
              <h2>Ship overview</h2>
              <p class="sm-muted">Galaxy flight, managed ship systems, and Cargo have separate owners and share the game’s running clock.</p>
              <div id="ship-panel">
                <div class="bar-row">
                  <div class="bar-label"><span>Hull integrity</span><span id="ui-hull-txt">—</span></div>
                  <div class="bar-track"><div class="bar-fill" id="ui-hull-bar"></div></div>
                </div>
                <div class="bar-row">
                  <div class="bar-label"><span>Food supplies · Cargo</span><span id="ui-food-txt">—</span></div>
                  <div class="bar-track"><div class="bar-fill" id="ui-food-bar"></div></div>
                </div>
              </div>
              <dl class="sm-stats">
                <dt>Sector</dt><dd id="ui-quad">—</dd>
                <dt>Personnel / capacity</dt><dd id="ui-crew">—</dd>
                <dt>Current course</dt><dd data-live="course">—</dd>
                <dt>Discoveries</dt><dd data-live="discovery-count">—</dd>
              </dl>
              <div class="sm-actions">
                <button type="button" data-cancel-course>Cancel course</button>
                <button type="button" data-show-section="cargo">View Cargo</button>
              </div>
              <p class="sm-muted">Food is a Cargo supply, not a flight-fuel meter. Food depletion has no automatic flight-lock consequence.</p>
              <h3>Session reports</h3>
              <p id="sm-report-summary">No session reports yet.</p>
              <button type="button" data-show-section="captains-log">View reports and event history</button>
            `)}
            ${page('engineering', `
              <p id="sm-engineering-connection" class="sm-unavailable" role="status">Managed ship systems are waiting for startup.</p>
              <div id="sm-engineering-renderer" hidden></div>
              <details><summary>Repair assignments and propulsion integration</summary>
                <div>${unavailable('Crew-assignment controls and managed propulsion resource use remain unfinished. This panel does not invent crew assignments or enable the captain-disabled drive.')}</div>
              </details>
            `)}
            ${page('crew', `
              <h2>Crew</h2>
              <dl class="sm-stats"><dt>Personnel / capacity</dt><dd data-live="crew">—</dd></dl>
              ${unavailable('Individual roster, assignments, ranks, injuries, fatigue, morale, recruitment, and promotions are not connected.')}
            `)}
            ${page('cargo', `
              <p id="sm-cargo-connection" class="sm-unavailable" role="status">Cargo is waiting for startup.</p>
              <div id="sm-cargo-renderer" hidden></div>
            `)}
            ${page('navigation', `
              <h2>Navigation & discoveries</h2>
              <dl class="sm-stats">
                <dt>Current course</dt><dd data-live="course">—</dd>
                <dt>Discovered systems</dt><dd data-live="discovery-count">—</dd>
              </dl>
              <div class="sm-actions">
                <button type="button" data-cancel-course>Cancel course</button>
                <button type="button" id="sm-copy-discoveries">Copy discovery record</button>
              </div>
              <p id="sm-discovery-storage" class="sm-muted"></p>
              <p id="sm-navigation-message" role="status"></p>
              <textarea id="sm-discovery-export" readonly hidden aria-label="Copyable discovery history"></textarea>
              <p class="sm-muted">Select stars directly in the galaxy. Discovery is proximity-based, not granted by clicking. Testing can allow undiscovered destinations.</p>
              <div id="sm-discoveries"><p>No discovery records yet.</p></div>
            `)}
            ${page('operations', `
              <h2>Operations</h2>
              <p>Communications, hails, and external contacts.</p>
              ${unavailable('Incoming hails, dialogue, diplomacy, and barter are not connected.')}
            `)}
            ${page('tactical', `
              <h2>Tactical</h2>
              <p>Combat is intended for solar systems, not the galaxy map.</p>
              ${unavailable('Combat-world integration, target selection, firing controls, and hit resolution are not connected. Equipment mode controls do not fire weapons.')}
            `)}
            ${page('captains-log', `
              <h2>Captain’s Log</h2>
              <p class="sm-muted">Expedition saves preserve recorded managed-store history and navigation discoveries. Legacy session reports remain separate; this is not yet a complete historical journal of every gameplay system.</p>
              <h3>Store event history</h3>
              <p id="sm-store-history-status" class="sm-muted">Central store not connected.</p>
              <div id="sm-store-history"></div>
              <h3>Legacy session reports</h3>
              <p class="sm-muted">Up to 150 recent messages for the current UI session. These are not authoritative gameplay events, are not saved, and are cleared when loading an expedition.</p>
              <div class="sm-actions">
                <button type="button" id="sm-mark-read">Mark reports read</button>
                <button type="button" data-show-section="navigation">Discovery history</button>
              </div>
              <div id="ae-journal"><p>No session reports yet.</p></div>
            `)}
            ${page('settings', `
              <h2>Settings</h2>
              <h3>Input and interface</h3>
              <p><kbd>Esc</kbd> opens/closes management without automatically pausing.</p>
              <p><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrow keys fly. <kbd>Shift</kbd> boosts manual flight. <kbd>E</kbd> emits the scan pulse. <kbd>P</kbd> manually pauses/resumes during normal gameplay. Mouse wheel over the galaxy zooms.</p>
              <p class="sm-muted">The menu blocks gameplay keyboard input. Autopilot and ship/Cargo updates continue if running. Close the menu to use P. Closing it does not resume a paused game.</p>

              <h3>Save and load expedition</h3>
              <p class="sm-muted">One browser-local slot. Saves include managed ship systems, Cargo, recorded store history, flight, scan timing, personnel totals, navigation discoveries, and the active course. No automatic saving or loading.</p>
              <p id="sm-save-connection" class="sm-muted" role="status">Expedition save/load is waiting for startup.</p>
              <div class="sm-actions">
                <button type="button" id="sm-save-expedition" data-expedition-action disabled>Save expedition</button>
                <button type="button" id="sm-load-expedition" data-expedition-action disabled>Load expedition</button>
                <button type="button" id="sm-export-expedition" data-expedition-action disabled>Export save file</button>
                <button type="button" id="sm-import-expedition" data-expedition-action disabled>Import save file</button>
              </div>
              <input type="file" id="sm-expedition-file"
                accept=".json,application/json" hidden
                aria-label="Choose an expedition save file">
              <p id="sm-save-message" role="status" aria-live="polite"></p>
              <p class="sm-muted">Load and Import replace the current expedition and leave it paused. Close management, then press P to resume. Import does not overwrite the browser slot; use Save afterward if desired.</p>
              <p class="sm-muted">Export captures the current expedition, not an older browser slot. Keep exported files as separate backups. Browser saves are specific to this site/browser and can be lost if site data is cleared.</p>
              <p class="sm-muted">UI session reports, camera/zoom, graphics settings, and offline catch-up are not included. The individual Crew roster is not implemented.</p>

              <h3>Store connection</h3>
              <p id="sm-store-diagnostics">Central store not connected. The UI never initializes it.</p>
              <h3>Diagnostics</h3>
              <p id="ae-engine-status">Waiting for game startup.</p>
              <pre id="boot-error"></pre>
            `)}
          </div>
        </div>
        <footer class="sm-footer">Esc: close · Opening management does not pause the simulation · No minimap</footer>
      </div>
    </section>
    <div id="toast" aria-hidden="true"></div>
    <div id="starbase-panel" hidden inert>
      <button type="button" id="btn-refuel" disabled>Unavailable</button>
      <button type="button" id="btn-tank" disabled>Unavailable</button>
      <button type="button" id="btn-crew" disabled>Unavailable</button>
    </div>
  `;
  document.body.appendChild(root);

  const $ = selector => root.querySelector(selector);
  const disposers = [];
  const observers = [];
  const reports = [];
  const downloadURLs = new Set();

  let opened = false;
  let active = 'overview';
  let disposed = false;
  let nextID = 0;
  let unread = 0;
  let timer = null;
  let lastFocus = null;
  let discoverySignature = '';
  let navSignature = '';
  let connectedStore = null;
  let unsubscribeStore = null;
  let historyDirty = true;
  let historyAttention = false;
  let fileReading = false;
  let saveOperation = false;

  const managed = {
    engineering: {
      domain: 'shipSystems',
      label: 'Engineering',
      adapter: getEngineeringPanel,
      renderer: null,
      signature: '',
      dirty: true,
      error: ''
    },
    cargo: {
      domain: 'cargo',
      label: 'Cargo',
      adapter: getCargoPanel,
      renderer: null,
      signature: '',
      dirty: true,
      error: ''
    }
  };

  function listen(element, type, handler, options) {
    element.addEventListener(type, handler, options);
    disposers.push(() =>
      element.removeEventListener(type, handler, options)
    );
  }

  function clearFlightKeys() {
    for (const key in keys) delete keys[key];
  }

  function releaseMouseFocus(event) {
    if (event.detail > 0) event.currentTarget.blur();
  }

  function setText(id, value) {
    const element = $('#' + id);
    if (element) element.textContent = String(value);
  }

  function syncUnread() {
    $('#sm-tab-captains-log').dataset.attention =
      String(unread > 0 || historyAttention);

    setText(
      'sm-report-summary',
      reports.length
        ? `${reports.length} session report${reports.length === 1 ? '' : 's'} · ${unread} unread`
        : 'No session reports yet.'
    );
  }

  function markRead() {
    unread = 0;
    historyAttention = false;
    syncUnread();
  }

  function clearSessionReports() {
    reports.length = 0;
    nextID = 0;
    unread = 0;
    historyAttention = false;
    $('#ae-journal').innerHTML = '<p>No session reports yet.</p>';
    syncUnread();

    // Remove any previous expedition's copyable discovery document.
    const box = $('#sm-discovery-export');
    box.value = '';
    box.hidden = true;
  }

  function report(message, {
    side = 'left',
    source = 'Crew report',
    level = 'info'
  } = {}) {
    if (
      disposed
      || typeof message !== 'string'
      || !message.trim()
    ) {
      return null;
    }

    if (!['info', 'warning', 'error'].includes(level)) level = 'info';

    const entry = {
      id: ++nextID,
      text: message.trim(),
      side,
      source: String(source),
      level,
      time: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit'
      })
    };

    reports.push(entry);
    if (reports.length > MAX_REPORTS) reports.shift();

    if (!(opened && active === 'captains-log')) {
      unread = Math.min(reports.length, unread + 1);
    }

    $('#ae-journal').innerHTML = reports.slice().reverse().map(r => `
      <article class="sm-report" data-level="${r.level}">
        <header>${escapeHTML(r.source)} · ${escapeHTML(r.time)}${
          r.level === 'info' ? '' : ` · ${escapeHTML(r.level)}`
        }</header>
        <p>${escapeHTML(r.text)}</p>
      </article>
    `).join('');

    syncUnread();
    return entry.id;
  }

  function panelFailure(key, error) {
    const panel = managed[key];
    const message = error?.message || String(error);

    $('#sm-' + key + '-connection').hidden = false;
    setText(
      'sm-' + key + '-connection',
      panel.label + ' unavailable: ' + message
    );
    $('#sm-' + key + '-renderer').hidden = true;
    panel.renderer?.setBusy(true);

    setText(
      'sm-store-diagnostics',
      'Store connection requires attention: ' + message
    );

    if (panel.error !== message) {
      panel.error = message;
      report(message, {
        source: panel.label + ' integration',
        level: 'error'
      });
    }
  }

  function attachStore(store) {
    if (disposed) return;
    validateStore(store);
    if (connectedStore === store) return;

    const off = store.subscribe(change => {
      if (disposed || connectedStore !== store) return;

      for (const panel of Object.values(managed)) {
        panel.dirty = true;
      }

      const recorded = Array.isArray(change?.events)
        && change.events.some(event => event.record !== false);

      if (change?.kind === 'restore') {
        clearSessionReports();
        historyDirty = true;
        discoverySignature = '';
        navSignature = '';
      }

      if (recorded) {
        historyDirty = true;

        if (!(opened && active === 'captains-log')) {
          historyAttention = true;
          syncUnread();
        }
      }
    });

    if (typeof off !== 'function') {
      throw new Error(
        'Store subscriptions must return an unsubscribe function.'
      );
    }

    unsubscribeStore?.();
    unsubscribeStore = off;
    connectedStore = store;
    historyDirty = true;

    for (const panel of Object.values(managed)) {
      panel.renderer?.destroy();
      panel.renderer = null;
      panel.signature = '';
      panel.dirty = true;
      panel.error = '';
    }

    setText(
      'sm-store-diagnostics',
      'Central store connected. Owners: shipSystems for equipment/Engineering '
      + 'and cargo for food, ammunition, and repair material.'
    );

    if (opened && managed[active]) refreshManagedPanel(active);
    if (opened && active === 'captains-log') refreshStoreHistory();
  }

  function discoverStore() {
    if (connectedStore) return;

    try {
      if (requestedStore) {
        attachStore(requestedStore);
      } else if (isGameStoreInitialized()) {
        attachStore(getGameStore());
      }
    } catch (error) {
      panelFailure('engineering', error);
      panelFailure('cargo', error);
    }
  }

  function refreshManagedPanel(key) {
    const panel = managed[key];
    if (disposed || !connectedStore || !panel.dirty) return;

    try {
      const snapshot = connectedStore.getState();

      if (
        !snapshot
        || !Object.prototype.hasOwnProperty.call(snapshot, panel.domain)
      ) {
        throw new Error(
          'Startup has not initialized the ' + panel.domain
          + ' domain. Install the coordinated files; '
          + 'the UI will not create placeholder inventory.'
        );
      }

      const data = panel.adapter(snapshot);
      const signature = JSON.stringify(data);

      if (!panel.renderer) {
        const targetStore = connectedStore;

        panel.renderer = mountManagementPanel(
          $('#sm-' + key + '-renderer'),
          {
            dispatch: request => {
              if (disposed || connectedStore !== targetStore) {
                return {
                  ok: false,
                  message: 'The store connection changed. Submit the order again.'
                };
              }
              return targetStore.dispatch(request);
            },
            onError: error => report(
              error?.message || String(error),
              { source: panel.label + ' order', level: 'warning' }
            )
          }
        );
      }

      if (signature !== panel.signature) {
        panel.renderer.render(data);
        panel.signature = signature;
      }

      panel.renderer.setBusy(false);
      $('#sm-' + key + '-renderer').hidden = false;
      $('#sm-' + key + '-connection').hidden = false;

      setText(
        'sm-' + key + '-connection',
        'Connected to ' + panel.domain
        + '. This panel reads managed data and does not advance simulation time.'
      );

      panel.error = '';
      panel.dirty = false;
    } catch (error) {
      panelFailure(key, error);
    }
  }

  function eventDescription(event) {
    const specialist = getEngineeringEventDescription(event)
      ?? getCargoEventDescription(event);

    if (specialist) return specialist;
    const payload = event.payload ?? {};

    switch (event.type) {
      case 'ship.environment.changed':
        return 'Ship environment: ' + String(payload.environment) + '.';
      case 'ship.damage.received':
        return 'Impact ' + String(payload.impactID)
          + ': hull damage ' + String(payload.hullDamage)
          + ', shield absorption ' + String(payload.shieldAbsorbed) + '.';
      case 'weapon.phaser.fired':
        return 'Phaser fired at ' + String(payload.targetID) + '.';
      case 'weapon.torpedo.launched':
        return 'Torpedo launched at ' + String(payload.targetID) + '.';
      case 'shields.raised':
        return 'Shields raised.';
      case 'shields.lowered':
        return 'Shields lowered.';
      case 'shields.power-lost':
        return 'Shields lowered after power loss.';
      case 'damage.incident.reported':
        return 'Damage incident: ' + String(payload.type)
          + ' on deck ' + String(payload.deck) + '.';
      case 'hull-breach.contained':
        return 'Hull breach contained: ' + String(payload.incidentID) + '.';
      case 'hull-breach.containment-lost':
        return 'Hull-breach containment lost: '
          + String(payload.incidentID) + '.';
      case 'fire.automatically-suppressed':
        return 'Fire automatically suppressed: '
          + String(payload.incidentID) + '.';
      default:
        return String(event.type || 'Recorded event');
    }
  }

  function refreshStoreHistory() {
    if (!connectedStore || !historyDirty || disposed) return;

    try {
      if (typeof connectedStore.getHistory !== 'function') {
        setText(
          'sm-store-history-status',
          'This store does not expose event history.'
        );
        return;
      }

      const events = connectedStore.getHistory();
      const visible = events.slice(-MAX_VISIBLE_EVENTS).reverse();
      const fragment = document.createDocumentFragment();

      for (const event of visible) {
        const article = document.createElement('article');
        article.className = 'sm-report';

        const header = document.createElement('header');
        const summary = document.createElement('p');
        const when = new Date(event.recordedAt);

        header.textContent =
          `#${event.sequence} · ${event.domain || 'system'} · ${
            Number.isNaN(when.getTime())
              ? 'time unavailable'
              : when.toLocaleString()
          }`;

        summary.textContent = eventDescription(event);
        article.append(header, summary);

        if (event.payload && Object.keys(event.payload).length) {
          const details = document.createElement('details');
          const label = document.createElement('summary');
          const body = document.createElement('pre');

          label.textContent = 'Structured event data';
          body.textContent = JSON.stringify(event.payload, null, 2);
          details.append(label, body);
          article.append(details);
        }

        fragment.append(article);
      }

      $('#sm-store-history').replaceChildren(fragment);

      setText(
        'sm-store-history-status',
        events.length
          ? `Showing ${visible.length} of ${events.length} recorded store events, newest first. This managed history is included in expedition saves.`
          : 'Store connected. No meaningful events recorded yet.'
      );

      historyDirty = false;
    } catch (error) {
      setText(
        'sm-store-history-status',
        'Unable to read store history: ' + (error?.message || String(error))
      );
    }
  }

  function refreshSaveControls() {
    if (disposed) return;

    const status = getExpeditionSaveLoadStatus();
    const disabled = !status.ready || status.busy
      || fileReading || saveOperation;

    for (const button of root.querySelectorAll('[data-expedition-action]')) {
      button.disabled = disabled;
    }

    setText(
      'sm-save-connection',
      fileReading
        ? 'Reading the selected save file. Simulation retains its current pause state.'
        : !status.ready
          ? 'Expedition save/load is waiting for runtime startup.'
          : status.busy || saveOperation
            ? 'Expedition operation in progress.'
            : `Expedition save/load ready · format version ${status.schemaVersion}.`
    );
  }

  function showSaveResult(result) {
    if (disposed) return;

    const element = $('#sm-save-message');
    element.dataset.level = result.ok ? 'info' : 'error';
    element.textContent = result.message
      || (result.ok ? 'Operation completed.' : 'Operation failed.');

    if (result.ok && result.savedAt) {
      const when = new Date(result.savedAt);
      element.textContent += '\nSnapshot time: ' + when.toLocaleString();
    }

    if (result.warning) {
      element.textContent += '\n' + result.warning;
    }

    if (!result.ok) {
      report(element.textContent, {
        source: 'Expedition save/load',
        level: 'warning'
      });
    }

    for (const panel of Object.values(managed)) panel.dirty = true;
    historyDirty = true;
    refreshLive();
  }

  function runSaveAction(action) {
    if (disposed || fileReading || saveOperation) return;

    saveOperation = true;
    refreshSaveControls();

    try {
      showSaveResult(action());
    } catch (error) {
      showSaveResult({
        ok: false,
        message: error?.message || String(error)
      });
    } finally {
      saveOperation = false;
      refreshSaveControls();
    }
  }

  function downloadExpedition() {
    const result = exportExpeditionJSON();
    if (!result.ok) return result;

    const blob = new Blob([result.json], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    downloadURLs.add(url);

    const anchor = document.createElement('a');
    const timestamp = new Date(result.savedAt)
      .toISOString()
      .replace(/[:.]/g, '-');

    anchor.href = url;
    anchor.download = `andromeda-expedition-${timestamp}.json`;
    anchor.hidden = true;

    try {
      document.body.appendChild(anchor);
      anchor.click();
    } catch (error) {
      URL.revokeObjectURL(url);
      downloadURLs.delete(url);
      throw error;
    } finally {
      anchor.remove();
    }

    // Keep the object URL alive briefly for the browser download handoff.
    setTimeout(() => {
      URL.revokeObjectURL(url);
      downloadURLs.delete(url);
    }, 30000);

    return {
      ok: true,
      savedAt: result.savedAt,
      message: 'Save-file download requested. Confirm the file appears in your browser downloads. The browser save slot was not changed.'
    };
  }

  function selectSection(key, focus = false) {
    key = normalize(key);
    const tab = sections.some(([id]) => id === key)
      ? $('#sm-tab-' + key)
      : null;

    if (!tab) return;

    for (const button of root.querySelectorAll('[data-section]')) {
      const selected = button === tab;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
      $('#' + button.getAttribute('aria-controls')).hidden = !selected;
    }

    active = key;
    $('.sm-pages').scrollTop = 0;

    if (opened && key === 'captains-log') markRead();
    if (opened) refreshLive();
    if (focus) tab.focus({ preventScroll: true });
  }

  function setOpen(value, section) {
    if (disposed) return;
    const next = Boolean(value);

    if (next === opened) {
      if (next && section) selectSection(section);
      return;
    }

    clearFlightKeys();
    if (next) lastFocus = document.activeElement;

    opened = next;
    $('#ship-management').hidden = !opened;
    root.dataset.managementOpen = String(opened);

    if (opened) {
      if (section) selectSection(section);
      else if (active === 'captains-log') markRead();

      refreshLive();
      timer = setInterval(refreshLive, 250);
      $('#sm-close').focus({ preventScroll: true });
    } else {
      clearInterval(timer);
      timer = null;

      if (root.contains(document.activeElement)) {
        document.activeElement.blur();
      }

      if (lastFocus?.isConnected && !root.contains(lastFocus)) {
        lastFocus.focus?.({ preventScroll: true });
      }

      lastFocus = null;
    }

    window.dispatchEvent(new CustomEvent(
      'andromeda:management-changed',
      { detail: { open: opened } }
    ));
  }

  function refreshLive() {
    if (disposed) return;
    discoverStore();

    const percent = value => Math.max(0, Math.min(100, num(value)));
    const food = ship.food;

    setText('ui-hull-txt', `${Math.ceil(num(ship.hull))}%`);
    $('#ui-hull-bar').style.width = percent(ship.hull) + '%';
    setText('ui-food-txt', `${num(food).toFixed(3)}%`);
    $('#ui-food-bar').style.width = percent(food) + '%';

    const crew = `${num(ship.crew)}/${num(ship.maxCrew)}`;
    setText('ui-crew', crew);
    setText(
      'ui-quad',
      ship.x < 0
        ? (ship.y >= 0 ? 'ALPHA' : 'GAMMA')
        : (ship.y >= 0 ? 'BETA' : 'DELTA')
    );

    const state = getNavigationState();
    const live = {
      crew,
      course: state.targetID || 'No active course',
      'discovery-count': `${state.discoveredCount} / 25`
    };

    for (const element of root.querySelectorAll('[data-live]')) {
      element.textContent = live[element.dataset.live] ?? '—';
    }

    for (const button of root.querySelectorAll('[data-cancel-course]')) {
      button.disabled = !state.targetID;
    }

    setText(
      'sm-discovery-storage',
      !state.configured
        ? 'Navigation is not configured yet.'
        : state.expeditionScoped
          ? 'Discoveries belong to the loaded expedition. Use Settings → Save expedition or Export save file to preserve progress. Standalone discovery storage is not merged.'
          : state.storageAvailable
            ? 'Standalone discovery records are stored locally. Use expedition saving to preserve the rest of the game.'
            : 'Standalone discovery persistence is unavailable. Save or export the expedition to preserve discoveries.'
    );

    const navKey = JSON.stringify([
      state.configured,
      state.allowUndiscoveredTargets,
      state.expeditionScoped,
      state.message
    ]);

    if (navKey !== navSignature) {
      navSignature = navKey;

      setText(
        'sm-navigation-message',
        !state.configured
          ? 'Navigation is waiting for startup.'
          : state.message || (
            state.allowUndiscoveredTargets
              ? 'Testing: all 25 destinations are selectable. Discovery still requires proximity.'
              : 'Automatic travel is limited to discovered destinations.'
          )
      );
    }

    const records = getDiscoveryRecords();
    const signature = JSON.stringify(records);

    if (signature !== discoverySignature) {
      discoverySignature = signature;

      $('#sm-discoveries').innerHTML = records.length
        ? records.map(record => `
          <article class="sm-discovery">
            <button type="button" data-navigate="${escapeHTML(record.systemID)}">Navigate to ${escapeHTML(record.systemID)}</button>
            <p class="sm-muted">Discovered ${escapeHTML(new Date(record.discoveredAt).toLocaleString())}</p>
            <p class="sm-muted">Coordinates: ${escapeHTML(record.x)}, ${escapeHTML(record.y)}</p>
          </article>
        `).join('')
        : '<p>No systems discovered yet. Approach a destination star to record it.</p>';
    }

    if (managed[active]) refreshManagedPanel(active);
    if (active === 'captains-log') refreshStoreHistory();
    refreshSaveControls();
  }

  for (const tab of root.querySelectorAll('[data-section]')) {
    listen(tab, 'click', event => {
      selectSection(tab.dataset.section);
      releaseMouseFocus(event);
    });

    listen(tab, 'keydown', event => {
      const tabs = [...root.querySelectorAll('[data-section]')];
      const index = tabs.indexOf(tab);
      const delta = {
        ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1
      }[event.key];

      if (!delta && !['Home', 'End'].includes(event.key)) return;

      event.preventDefault();
      event.stopPropagation();

      const next = event.key === 'Home'
        ? tabs[0]
        : event.key === 'End'
          ? tabs.at(-1)
          : tabs[(index + delta + tabs.length) % tabs.length];

      selectSection(next.dataset.section, true);
    });
  }

  for (const button of root.querySelectorAll('[data-show-section]')) {
    listen(button, 'click', () =>
      selectSection(button.dataset.showSection, true)
    );
  }

  listen($('#sm-close'), 'click', () => setOpen(false));

  listen($('#sm-mark-read'), 'click', event => {
    markRead();
    releaseMouseFocus(event);
  });

  for (const button of root.querySelectorAll('[data-cancel-course]')) {
    listen(button, 'click', event => {
      cancelNavigation('Auto-navigation cancelled from ship management.');
      refreshLive();
      releaseMouseFocus(event);
    });
  }

  listen($('#sm-discoveries'), 'click', event => {
    const button = event.target.closest?.('button[data-navigate]');
    if (!button) return;

    const accepted = navigateTo(button.dataset.navigate);
    refreshLive();

    setText(
      'sm-navigation-message',
      accepted
        ? `Course set: ${button.dataset.navigate}. It remains active while management is open.`
        : 'Course could not be set. Check pause state and navigation availability.'
    );

    if (event.detail > 0) button.blur();
  });

  listen($('#sm-copy-discoveries'), 'click', async event => {
    const contents = exportDiscoveryJSON();
    const button = event.currentTarget;

    try {
      await navigator.clipboard.writeText(contents);
      if (!disposed) {
        setText('sm-navigation-message', 'Discovery record copied.');
      }
    } catch {
      if (disposed) return;

      const box = $('#sm-discovery-export');
      box.hidden = false;
      box.value = contents;
      box.focus();
      box.select();

      setText(
        'sm-navigation-message',
        'Record selected. Press Ctrl+C or Command+C to copy.'
      );
      return;
    }

    if (event.detail > 0) button.blur();
  });

  listen($('#sm-save-expedition'), 'click', event => {
    if (fileReading || saveOperation) return;

    clearFlightKeys();

    if (!window.confirm(
      'Save the current expedition?\n\n'
      + 'This replaces the single expedition save slot in this browser. '
      + 'Export first if you want a separate backup.'
    )) {
      releaseMouseFocus(event);
      return;
    }

    runSaveAction(saveExpedition);
    releaseMouseFocus(event);
  });

  listen($('#sm-load-expedition'), 'click', event => {
    if (fileReading || saveOperation) return;

    clearFlightKeys();

    if (!window.confirm(
      'Load the browser-saved expedition?\n\n'
      + 'Unsaved progress in the current expedition will be replaced. '
      + 'A successful load leaves the simulation paused.'
    )) {
      releaseMouseFocus(event);
      return;
    }

    runSaveAction(loadExpedition);
    releaseMouseFocus(event);
  });

  listen($('#sm-export-expedition'), 'click', event => {
    clearFlightKeys();
    runSaveAction(downloadExpedition);
    releaseMouseFocus(event);
  });

  listen($('#sm-import-expedition'), 'click', event => {
    if (fileReading || saveOperation) return;

    clearFlightKeys();
    const input = $('#sm-expedition-file');
    input.value = '';
    input.click();
    releaseMouseFocus(event);
  });

  listen($('#sm-expedition-file'), 'change', async () => {
    const input = $('#sm-expedition-file');
    const file = input.files?.[0];
    input.value = '';

    if (!file || disposed || fileReading || saveOperation) return;

    if (file.size > MAX_IMPORT_BYTES) {
      showSaveResult({
        ok: false,
        message: 'The selected file exceeds the 16 MiB import limit.'
      });
      return;
    }

    fileReading = true;
    clearFlightKeys();
    refreshSaveControls();

    try {
      const text = await file.text();
      if (disposed) return;

      const validation = validateExpeditionSave(text);

      if (!validation.ok) {
        showSaveResult(validation);
        return;
      }

      const when = new Date(validation.savedAt).toLocaleString();

      if (!window.confirm(
        `Import and load this expedition?\n\n`
        + `File: ${file.name}\nSnapshot time: ${when}\n\n`
        + 'Unsaved progress will be replaced and simulation will be paused. '
        + 'The browser save slot will not be overwritten.'
      )) {
        showSaveResult({
          ok: true,
          message: 'Import cancelled. The running expedition was not replaced.'
        });
        return;
      }

      // Synchronous application revalidates the file against current state.
      showSaveResult(importExpeditionJSON(text));
    } catch (error) {
      if (!disposed) {
        showSaveResult({
          ok: false,
          message: 'Unable to import save file: '
            + (error?.message || String(error))
        });
      }
    } finally {
      fileReading = false;
      if (!disposed) refreshSaveControls();
    }
  });

  // Registered before main.js. Target controls keep their normal behavior.
  listen(window, 'keydown', event => {
    if (event.key === 'Escape' || event.code === 'Escape') {
      if (event.isComposing) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) setOpen(!opened);
      return;
    }

    if (!opened) return;
    event.stopImmediatePropagation();

    if (event.key === 'Tab') {
      const focusables = [
        ...$('#ship-management').querySelectorAll(
          'button:not(:disabled),input:not(:disabled),'
          + 'textarea:not(:disabled),select:not(:disabled),'
          + 'summary,[tabindex="0"]'
        )
      ].filter(element =>
        element.getClientRects().length > 0 && element.tabIndex >= 0
      );

      const first = focusables[0];
      const last = focusables.at(-1);

      if (
        event.shiftKey
        && (
          document.activeElement === first
          || !root.contains(document.activeElement)
        )
      ) {
        event.preventDefault();
        last?.focus();
      } else if (
        !event.shiftKey
        && (
          document.activeElement === last
          || !root.contains(document.activeElement)
        )
      ) {
        event.preventDefault();
        first?.focus();
      }
    }
  });

  listen(window, 'keyup', event => {
    if (opened) {
      clearFlightKeys();
      event.stopImmediatePropagation();
    }
  });

  listen($('#ship-management'), 'pointerdown', event => {
    clearFlightKeys();
    event.stopPropagation();
  });

  for (const type of ['pointerup', 'click', 'dblclick', 'contextmenu']) {
    listen($('#ship-management'), type, event => event.stopPropagation());
  }

  listen(
    $('#ship-management'),
    'wheel',
    event => event.stopPropagation(),
    { passive: true }
  );

  listen(window, 'andromeda:toggle-management', () => setOpen(!opened));
  listen(window, 'andromeda:open-management', event =>
    setOpen(true, normalize(event.detail?.section))
  );
  listen(window, 'andromeda:close-management', () => setOpen(false));

  listen(window, 'andromeda:navigation-change', () => {
    if (opened) refreshLive();
  });

  listen(window, 'andromeda:game-store-ready', event => {
    try {
      if (event.detail?.store) connectGameStore(event.detail.store);
      else discoverStore();
    } catch (error) {
      panelFailure('engineering', error);
      panelFailure('cargo', error);
    }
  });

  listen(
    window,
    'andromeda:save-load-ready',
    refreshSaveControls
  );

  const toastObserver = new MutationObserver(records => {
    if (records.some(record =>
      record.type === 'childList' || record.type === 'characterData'
    )) {
      const message = $('#toast').textContent.trim();
      if (message) report(message, { source: 'Ship computer' });
    }
  });

  toastObserver.observe($('#toast'), {
    childList: true,
    characterData: true,
    subtree: true
  });
  observers.push(toastObserver);

  let lastError = '';

  const errorObserver = new MutationObserver(() => {
    const message = $('#boot-error').textContent.trim();

    if (message && message !== lastError) {
      lastError = message;
      report(message, {
        side: 'right',
        source: 'Diagnostics',
        level: 'error'
      });
      $('#sm-tab-settings').dataset.attention = 'true';
    }
  });

  errorObserver.observe($('#boot-error'), {
    childList: true,
    characterData: true,
    subtree: true
  });
  observers.push(errorObserver);

  instance = {
    report,
    open: section => setOpen(
      true,
      sections.some(([id]) => id === normalize(section))
        ? normalize(section)
        : undefined
    ),
    close: () => setOpen(false),
    toggle: () => setOpen(!opened),
    isOpen: () => opened,
    select: (sideOrSection, key) => selectSection(key || sideOrSection),
    connectGameStore: attachStore,
    refresh() {
      for (const panel of Object.values(managed)) panel.dirty = true;
      historyDirty = true;
      refreshLive();
    },
    connectScan() {},
    setEngineStatus(message) {
      if (!disposed) setText('ae-engine-status', message);
    },
    dispose() {
      if (disposed) return;
      disposed = true;

      clearInterval(timer);
      clearFlightKeys();
      unsubscribeStore?.();
      unsubscribeStore = null;
      connectedStore = null;

      for (const panel of Object.values(managed)) {
        panel.renderer?.destroy();
        panel.renderer = null;
      }

      for (const observer of observers) observer.disconnect();
      for (const off of disposers) off();

      for (const url of downloadURLs) URL.revokeObjectURL(url);
      downloadURLs.clear();

      opened = false;
      root.remove();
      style.remove();
      instance = null;

      window.dispatchEvent(new CustomEvent(
        'andromeda:management-changed',
        { detail: { open: false } }
      ));
    }
  };

  refreshLive();
  syncUnread();
  return instance;
}

async function start() {
  const ui = createUI();

  try {
    await import('./main.js');
    ui.refresh();

    ui.setEngineStatus(
      'Game entry module loaded. Management UI ready. '
      + 'Engineering and Cargo read the central store; '
      + 'the main loop schedules updates. '
      + 'Expedition controls are in Settings. '
      + 'Review diagnostics for runtime errors.'
    );
  } catch (error) {
    ui.setEngineStatus('Startup failed. Review Settings → Diagnostics.');

    const panel = document.querySelector('#boot-error');

    if (panel) {
      panel.style.display = 'block';
      panel.textContent =
        `Unable to load the game: ${error?.message || String(error)}\n`
        + 'See the browser console for details.';
    }

    console.error('Unable to load Andromeda', error);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener(
    'DOMContentLoaded',
    () => { void start(); },
    { once: true }
  );
} else {
  void start();
}