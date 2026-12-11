import { ship, keys } from './state.js';
import {
  getNavigationState, getDiscoveryRecords, exportDiscoveryJSON,
  navigateTo, enterSystem, cancelNavigation
} from './navigation.js';
import { mountManagementPanel } from './uiRenderer.js';
import { getEngineeringEventDescription } from './engineering.js';
import { getCargoPanel, getCargoEventDescription } from './cargo.js';
import { getGameStore, isGameStoreInitialized } from './gameStore.js';
import {
  SHIP_IDENTITY,
  resupplyCargo,
  resupplyFuel
} from './ship.js';
import {
  BRIDGE_CANDIDATES,
  getBridgeSeats,
  setBridgeSeat,
  getCrewRoster,
  getCrewSummary,
  toggleCrewSickbay,
  clearCrewAssignment,
  syncCompletedRepairs
} from './crew.js';
import { ANDROMEDA_RACES, getSystemFaction } from './andromedaData.js';
import {
  getVoiceSettings,
  saveVoiceSettings,
  resetVoiceSettings,
  stopSpeaking,
  speakTextWithSettings,
  getVoiceEngineState,
  onVoiceStateChanged,
  preloadKokoroModel,
  retryKokoroModel,
  runAudioSelfTest,
  runStage1RawKokoroTest,
  runStage2AudioContextTest,
  runStage3WorkerRawTest,
  runStage4EffectsTest,
  playAllRaceSamples,
  clearVoiceCache,
  speakSampleLine,
  unlockVoiceAudio,
  resumeBlockedVoice,
  isVoiceDebugEnabled,
  setVoiceDebugEnabled
} from './voiceSettings.js';
import {
  loadVoiceProfiles,
  getVoiceProfilesSync,
  getRacePortraitUrl
} from './audio/voiceProfiles.js';
import {
  getProceduralVisualSettings,
  saveProceduralVisualSettings,
  resetProceduralVisualSettings,
  onProceduralVisualSettingsChanged
} from './proceduralVisualSettings.js';
import {
  getAllRaceStatuses,
  getTradeCredits,
  getDiplomacyLog,
  TRADE_CATALOG,
  getMarketContext,
  executeMarketPurchase
} from './diplomacy.js';
import {
  getExpeditionSaveLoadStatus,
  saveExpedition,
  loadExpedition,
  exportExpeditionJSON,
  importExpeditionJSON,
  validateExpeditionSave
} from './saveLoad.js';
import {
  createConsoleDock,
  isConsoleMuted,
  setConsoleMuted,
  CONSOLE_SFX,
  unlockConsoleAudio
} from './consoles/lcarsHost.js';
import { createConnOverlays } from './consoles/connOverlays.js';
import { createEngineeringConsole } from './consoles/engineeringConsole.js';
import { createTacticalConsole } from './consoles/tacticalConsole.js';
import { createScienceConsole } from './consoles/scienceConsole.js';

/**
 * Management UI — expedition save/load & Captain's Command Panel integration.
 *
 * HTML still loads ui.js only. Do not add a main.js script tag.
 * Opening management does not pause or cancel a course.
 */
export const MANAGEMENT_UI_VERSION = 5;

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
    #hud.ae-management select{padding:7px 10px;border:1px solid #ffffff40;border-radius:6px;background:rgba(24,26,28,.92);color:#fff}
    #hud.ae-management .sm-nf-badge{display:inline-block;padding:2px 6px;margin-left:6px;border:1px solid #ffffff48;border-radius:4px;background:#ffffff14;color:#d0d0d0;font-size:10px;font-weight:600;letter-spacing:.7px;vertical-align:middle;text-transform:uppercase}
    #hud.ae-management .sm-card{margin:10px 0;padding:12px;border:1px solid #ffffff2b;border-radius:8px;background:#ffffff08}
    #hud.ae-management .sm-seat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin:12px 0}
    #hud.ae-management .sm-seat{padding:12px;border:1px solid #ffffff30;border-radius:8px;background:#ffffff0b;display:flex;flex-direction:column;gap:8px}
    #hud.ae-management .sm-seat label{font-size:11px;font-weight:600;letter-spacing:.9px;color:#d0d0d0;text-transform:uppercase}
    #hud.ae-management .sm-seat select{width:100%}
    #hud.ae-management .sm-seat-status{font-size:12px;color:#fff}
    #hud.ae-management .gm-panel{color:#fff;font:inherit}
    #hud.ae-management .gm-panel .gm-card{background:#ffffff09;border-color:#fff3}
    #hud.ae-management .gm-panel .gm-value,#hud.ae-management .gm-panel h3,#hud.ae-management .gm-panel .gm-meta,#hud.ae-management .gm-panel .gm-notes{color:#d0d0d0}
    #hud.ae-management #sm-save-message{white-space:pre-wrap;overflow-wrap:anywhere}
    #hud.ae-management #sm-save-message[data-level=error]{border-left:2px solid #fff;padding-left:10px}
    #hud.ae-management .sm-live-badge{display:inline-block;padding:2px 6px;margin-left:6px;border:1px solid rgba(153,204,255,.55);border-radius:4px;background:rgba(153,204,255,.16);color:#e8f4ff;font-size:10px;font-weight:600;letter-spacing:.7px;vertical-align:middle;text-transform:uppercase}
    #hud.ae-management .sm-crew-filters{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}
    #hud.ae-management .sm-crew-filters button[aria-pressed=true]{background:#ffffff2e;border-color:#fff}
    #hud.ae-management .sm-list{display:flex;flex-direction:column;gap:6px;margin:10px 0}
    #hud.ae-management .sm-crew-row,#hud.ae-management .sm-rep-row,#hud.ae-management .sm-trade-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:9px 11px;border:1px solid #ffffff26;border-radius:7px;background:#ffffff08}
    #hud.ae-management .sm-row-main{min-width:190px;flex:1}
    #hud.ae-management .sm-row-title{font-weight:600;color:#fff}
    #hud.ae-management .sm-row-sub{font-size:11px;color:#cfcfcf}
    #hud.ae-management .sm-row-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
    #hud.ae-management .sm-chip{padding:2px 6px;border:1px solid #ffffff36;border-radius:4px;font-size:10px;color:#e0e0e0;background:#ffffff10;text-transform:uppercase;letter-spacing:.4px}
    #hud.ae-management .sm-chip.warn{border-color:rgba(255,153,0,.65);color:#ffd48a;background:rgba(255,153,0,.14)}
    #hud.ae-management .sm-chip.good{border-color:rgba(153,204,255,.65);color:#cfe9ff;background:rgba(153,204,255,.14)}
    #hud.ae-management .sm-chip.bad{border-color:rgba(255,95,95,.65);color:#ffb3b3;background:rgba(210,10,21,.18)}
    #hud.ae-management .sm-status-msg{min-height:18px;font-size:12px;color:#99ccff;margin:6px 0}
    #hud.ae-management .sm-tts-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;margin:10px 0}
    #hud.ae-management .sm-tts-ctrl{display:flex;flex-direction:column;gap:5px}
    #hud.ae-management .sm-tts-ctrl label{display:flex;justify-content:space-between;gap:8px;font-size:12px;color:#d0d0d0}
    #hud.ae-management .sm-tts-val{font-family:monospace;font-variant-numeric:tabular-nums;color:#fff}
    #hud.ae-management .sm-tts-progress-track{width:100%;height:5px;border-radius:999px;background:rgba(255,255,255,.14);overflow:hidden;margin:6px 0}
    #hud.ae-management .sm-tts-progress-fill{height:100%;width:0%;background:#99ccff;transition:width .18s ease}
    #hud.ae-management .sm-tts-subtitle{padding:7px 10px;border-radius:6px;border:1px solid rgba(255,255,255,.16);background:rgba(0,0,0,.28);font-size:12px;color:#f3f6fb;margin:6px 0}
    #hud.ae-management .sm-tts-diag{font-size:11px;color:#b8c7da;font-family:monospace;margin:4px 0 6px}
    #hud.ae-management .sm-tts-debug-panel{margin-top:12px;padding-top:12px;border-top:1px solid #ffffff29}
    #hud.ae-management .sm-tts-debug-row{display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid #ffffff24;border-radius:7px;background:#ffffff07}
    #hud.ae-management .sm-tts-debug-thumb{width:44px;height:44px;border-radius:6px;object-fit:contain;background:#0d121a;border:1px solid #ffffff26;flex:none}
    #hud.ae-management .sm-vis-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin:4px 0}
    #hud.ae-management .sm-vis-row .sm-actions{margin:0}
    #hud.ae-management .sm-vis-seg{display:inline-flex;flex-wrap:wrap;gap:6px}
    #hud.ae-management .sm-vis-seg button[aria-pressed=true]{background:#ffffff2e;border-color:#fff;color:#fff}
    #hud.ae-management button[data-vis-active=true]{border-color:#99ccff;background:rgba(153,204,255,.16);color:#e8f4ff}
    @media(max-width:650px){
      #hud.ae-management .sm-tts-faction-controls{grid-template-columns:1fr}
    }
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
    ['overview', 'Command overview'],
    ['crew', 'Crew management'],
    ['cargo', 'Cargo management'],
    ['navigation', 'Navigation & stars'],
    ['diplomacy', 'Diplomacy'],
    ['reputation', 'Reputation status'],
    ['trade', 'Trade'],
    ['captains-log', 'Captain’s Log'],
    ['settings', 'Game settings']
  ];
  const aliases = {
    science: 'navigation',
    operations: 'diplomacy',
    tactical: 'overview',
    "captain's-log": 'captains-log'
  };
  const normalize = key => aliases[key] || key;
  const unavailable = message =>
    `<p class="sm-unavailable"><span class="sm-nf-badge">NON-FUNCTIONAL</span> ${message}</p>`;
  const page = (id, contents) =>
    `<section id="sm-page-${id}" role="tabpanel"
      aria-labelledby="sm-tab-${id}"
      ${id === 'overview' ? '' : 'hidden'}>${contents}</section>`;

  let bridgeSeats = getBridgeSeats();
  let previewHailActive = false;
  let currentEnvironment = 'galaxy';
  let currentSystemID = null;
  let hailTradeSystemID = null;
  let crewFilter = 'All';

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
            <h1 id="sm-title">CAPTAIN'S COMMAND PANEL</h1>
            <p id="sm-running">STAR TREK : ANDROMEDA · ${escapeHTML(SHIP_IDENTITY.name)} · ${escapeHTML(String(SHIP_IDENTITY.lengthMeters))} m · ${escapeHTML(String(SHIP_IDENTITY.decks))} decks · ${escapeHTML(String(SHIP_IDENTITY.crewComplement))} crew · Does not pause simulation.</p>
          </div>
          <button type="button" id="sm-close">Close · 1 / Esc</button>
        </header>
        <div class="sm-body">
          <nav class="sm-tabs" role="tablist"
            aria-label="Captain command sections" aria-orientation="vertical">
            ${sections.map(([id, label], index) => `
              <button type="button" role="tab" id="sm-tab-${id}"
                data-section="${id}" aria-controls="sm-page-${id}"
                aria-selected="${index === 0}"
                tabindex="${index === 0 ? '0' : '-1'}">${label}</button>
            `).join('')}
          </nav>
          <div class="sm-pages">
            ${page('overview', `
              <h2>Captain’s Command Overview</h2>
              <p class="sm-muted">${escapeHTML(SHIP_IDENTITY.name)} (${escapeHTML(SHIP_IDENTITY.registry)}) — ${escapeHTML(SHIP_IDENTITY.classification)}. Powered by Emergency Backup Warp Core + Twin Impulse Engines; QTD remains locked under Captain code <code>ALPHA8978</code>.</p>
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
                <dt>Vessel scale & decks</dt><dd>${escapeHTML(String(SHIP_IDENTITY.lengthMeters))} m · ${escapeHTML(String(SHIP_IDENTITY.decks))} decks</dd>
                <dt>Armament configuration</dt><dd>${escapeHTML(String(SHIP_IDENTITY.phaserArrays))} phasers · ${escapeHTML(String(SHIP_IDENTITY.torpedoLaunchers))} torpedo launchers</dd>
                <dt>Bridge stations assigned</dt><dd id="sm-bridge-summary">—</dd>
                <dt>Current course</dt><dd data-live="course">—</dd>
                <dt>Discovered systems</dt><dd data-live="discovery-count">—</dd>
              </dl>
              <h3>Bottom bridge stations</h3>
              <div class="sm-actions">
                <button type="button" data-open-console="tactical">Tactical Console [3]</button>
                <button type="button" data-open-console="science">Science Console [4]</button>
              </div>
              <div class="sm-actions">
                <button type="button" data-cancel-course>Cancel course</button>
                <button type="button" data-show-section="crew">Assign Bridge Officers</button>
                <button type="button" data-show-section="cargo">View Cargo</button>
              </div>
              <h3>Session reports</h3>
              <p id="sm-report-summary">No session reports yet.</p>
              <button type="button" data-show-section="captains-log">View reports and event history</button>
            `)}
            ${page('crew', `
              <h2>Crew Management & Bridge Officer Seats</h2>
              <dl class="sm-stats">
                <dt>Personnel / capacity</dt><dd data-live="crew">—</dd>
                <dt>Active bridge seats</dt><dd id="sm-seat-count">—</dd>
                <dt>Duty status</dt><dd id="sm-crew-summary-line">—</dd>
              </dl>
              <h3>Bridge Officer Assignments (3 Seats)</h3>
              <p class="sm-muted">Assign senior bridge officers to the Engineering, Tactical, and Science seats. Assignments persist locally and prepare the future 3D Bridge NPC stations.</p>
              <div class="sm-seat-grid" id="sm-bridge-seats">
                ${['engineering', 'tactical', 'science'].map(seat => `
                  <div class="sm-seat" data-seat-card="${seat}">
                    <label for="sm-seat-${seat}">${seat.toUpperCase()} OFFICER SEAT</label>
                    <select id="sm-seat-${seat}" data-bridge-seat="${seat}">
                      <option value="">Unassigned</option>
                      ${BRIDGE_CANDIDATES.map(c => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)} (${escapeHTML(c.specialty)})</option>`).join('')}
                    </select>
                    <div class="sm-seat-status" id="sm-seat-status-${seat}">—</div>
                  </div>
                `).join('')}
              </div>
              <h3>50-Crew Duty Roster & Sickbay (3 Beds)</h3>
              <p class="sm-muted">Admit or clear injured crew from Sickbay (up to 3 beds) and manage department duty rosters. System repairs are dispatched directly from the Engineering Station [2].</p>
              <div class="sm-crew-filters" id="sm-crew-filters">
                ${['All', 'Engineering', 'Tactical', 'Science', 'Operations', 'Medical', 'Command'].map(dept => `
                  <button type="button" data-crew-dept="${dept}" aria-pressed="${dept === 'All'}">${dept}</button>
                `).join('')}
              </div>
              <p id="sm-crew-message" class="sm-status-msg" role="status"></p>
              <div id="sm-crew-roster" class="sm-list"></div>
            `)}
            ${page('cargo', `
              <p id="sm-cargo-connection" class="sm-unavailable" role="status">Cargo is waiting for startup.</p>
              <div id="sm-cargo-renderer" hidden></div>
            `)}
            ${page('navigation', `
              <h2>Navigation & Discovered Systems</h2>
              <dl class="sm-stats">
                <dt>Current course</dt><dd data-live="course">—</dd>
                <dt>Discovered systems</dt><dd data-live="discovery-count">—</dd>
              </dl>
              <div class="sm-actions">
                <button type="button" data-cancel-course>Cancel course</button>
                <button type="button" data-open-console="science">Open Science Console [4]</button>
                <button type="button" id="sm-copy-discoveries">Copy discovery record</button>
              </div>
              <p id="sm-discovery-storage" class="sm-muted"></p>
              <p id="sm-navigation-message" role="status"></p>
              <textarea id="sm-discovery-export" readonly hidden aria-label="Copyable discovery history"></textarea>
              <p class="sm-muted">Select stars directly in the galaxy with left-click to fly, or right-click stars/planets for target options. Discovery is proximity-based.</p>
              <div id="sm-discoveries"><p>No discovery records yet.</p></div>
            `)}
            ${page('diplomacy', `
              <h2>Diplomacy & CONN Subspace Hails <span class="sm-live-badge">LIVE</span></h2>
              <p class="sm-muted">Communications (CONN) opens live First Contact and D20 diplomatic dialogue with the 10 Andromeda civilizations whenever you enter an inhabited system or hail a star/planet.</p>
              <div class="sm-card">
                <p><strong>Active Subspace Channel:</strong> <span id="sm-hail-state">Standby (no active hail)</span></p>
                <div class="sm-actions">
                  <select id="sm-diplo-race-select" aria-label="Select Andromeda faction to hail"></select>
                  <button type="button" id="sm-open-faction-hail">Open CONN Hail Channel</button>
                  <button type="button" id="sm-toggle-hail">Close Channel</button>
                </div>
              </div>
              <h3>Recent Diplomacy & First Contact Log</h3>
              <div id="sm-diplomacy-log" class="sm-list"><p class="sm-muted">No subspace contacts logged yet.</p></div>
            `)}
            ${page('reputation', `
              <h2>Reputation Status · 10 Andromeda Civilizations <span class="sm-live-badge">LIVE</span></h2>
              <p class="sm-muted">Live standing across the 5 Major (Warp 9.95) and 5 Minor (Warp 2.5) Andromeda powers, scaled from -100 (Band -5 Enemy) to +100 (Band +5 Allied). Higher standing unlocks Trade and lowers prices.</p>
              <div id="sm-reputation-list" class="sm-list"></div>
            `)}
            ${page('trade', `
              <h2>Trade & Supply Barter <span class="sm-live-badge">LIVE</span></h2>
              <p class="sm-muted">Purchase rations, hull repair alloy, Class 7 photon torpedoes, antimatter, and deuterium directly into Cargo and Engineering tanks using Trade Credits earned from Science surveys and Diplomacy.</p>
              <div class="sm-card">
                <dl class="sm-stats">
                  <dt>Available Trade Credits</dt><dd id="sm-trade-credits">—</dd>
                  <dt>Active Trading Partner</dt><dd id="sm-trade-partner">—</dd>
                </dl>
                <p id="sm-trade-note" class="sm-muted"></p>
                <div class="sm-actions">
                  <button type="button" id="sm-trade-reset-partner">Use Shipboard Replicator Exchange</button>
                  <button type="button" data-show-section="reputation">View Faction Standings</button>
                </div>
              </div>
              <p id="sm-trade-message" class="sm-status-msg" role="status"></p>
              <div id="sm-trade-catalog" class="sm-list"></div>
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
              <h2>Game Settings & Controls</h2>
              <h3>Input and station hotkeys</h3>
              <p><kbd>1</kbd> or <kbd>Esc</kbd> opens/closes the Captain’s Command Panel without pausing simulation.</p>
              <p><kbd>2</kbd> Engineering Console · <kbd>3</kbd> Tactical Console · <kbd>4</kbd> Science Console (centered at bottom; never blocks flight keys).</p>
              <p><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrow keys fly manually. <kbd>Shift</kbd> boosts flight. <kbd>E</kbd> emits scan pulse. <kbd>P</kbd> pauses/resumes. Left-click navigates/enters systems; Right-click opens Target Options Menu; Right-drag orbits camera; Mouse wheel zooms.</p>

              <h3>Console audio</h3>
              <div class="sm-actions">
                <button type="button" id="sm-audio-toggle">Console SFX: Enabled</button>
              </div>
              <p class="sm-muted">Controls bridge sound effects (Warp, Scans, Alerts, Shields, Transporters, Weapons, and UI selection cues) across stations and flight.</p>

              <h3>Procedural Solar System Visuals</h3>
              <p class="sm-muted">Seeded procedural stars, rocky/ocean/ice terrains with clouds and scattering atmospheres, storm-banded gas giants with shadowed rings, cratered moons, displaced asteroid belts, and sharper deep-space stars. Changes apply immediately.</p>
              <div class="sm-card" id="sm-visuals-card">
                <div class="sm-vis-row">
                  <div class="sm-actions">
                    <button type="button" id="sm-visuals-toggle" data-vis-active="true">Procedural Visuals: Enabled</button>
                    <button type="button" id="sm-visuals-bloom" data-vis-active="true">Bloom Glow: On</button>
                    <button type="button" id="sm-visuals-flare" data-vis-active="true">Star Lens Flare: On</button>
                    <button type="button" id="sm-visuals-reset">Reset</button>
                  </div>
                  <div class="sm-vis-seg" role="group" aria-label="Procedural visual quality preset">
                    <button type="button" data-visual-quality="low" aria-pressed="false">Low</button>
                    <button type="button" data-visual-quality="medium" aria-pressed="false">Medium</button>
                    <button type="button" data-visual-quality="high" aria-pressed="true">High</button>
                  </div>
                </div>
                <p id="sm-visuals-message" class="sm-status-msg" role="status"></p>
              </div>

              <h3 id="sm-tts-heading" title="Subspace Voice Settings">Subspace Voice (Alien Translator)</h3>
              <p class="sm-muted">Neural alien voices powered locally by Kokoro-82M (packaged with the game — no external download required). Plays independently of Console SFX mute.</p>
              <div class="sm-card" id="sm-tts-global-card">
                <div class="sm-actions">
                  <button type="button" id="sm-tts-toggle">Voice Audio: Enabled</button>
                  <button type="button" id="sm-tts-preload">Pre-load Voice Model</button>
                  <button type="button" id="sm-tts-test">Test Voice</button>
                  <button type="button" id="sm-tts-resume-audio" hidden>Play Voice</button>
                  <button type="button" id="sm-tts-stop">Skip / Stop Voice</button>
                  <button type="button" id="sm-tts-selftest">Audio Self-Test</button>
                  <button type="button" id="sm-tts-retry" hidden>Retry Kokoro</button>
                  <button type="button" id="sm-tts-reset">Reset Defaults</button>
                </div>
                <div class="sm-tts-grid">
                  <div class="sm-tts-ctrl">
                    <label for="sm-tts-test-race"><span>Alien Civilization Voice</span></label>
                    <select id="sm-tts-test-race" aria-label="Select alien civilization voice to test"></select>
                  </div>
                  <div class="sm-tts-ctrl">
                    <label for="sm-tts-volume"><span>Voice Volume</span><span id="sm-tts-volume-val" class="sm-tts-val">85%</span></label>
                    <input type="range" id="sm-tts-volume" min="0" max="1" step="0.05" value="0.85">
                  </div>
                </div>
                <p id="sm-tts-engine-status" class="sm-muted">Starting packaged Kokoro alien voice engine...</p>
                <p id="sm-tts-diagnostics" class="sm-tts-diag"></p>
                <div class="sm-tts-progress-track" id="sm-tts-progress-track" hidden>
                  <div class="sm-tts-progress-fill" id="sm-tts-progress-fill"></div>
                </div>
                <div class="sm-tts-subtitle" id="sm-tts-subtitle" hidden></div>
                <p id="sm-tts-message" class="sm-status-msg" role="status"></p>
                <div id="sm-tts-stages" class="sm-tts-debug-panel">
                  <div class="sm-vis-row">
                    <strong>Kokoro Step-by-Step Diagnostics (Stage 1–4 · logs prefixed <code>[voice]</code> in Console)</strong>
                  </div>
                  <div class="sm-actions">
                    <button type="button" id="sm-tts-stage1">Stage 1: Raw Kokoro (No Worker/FX)</button>
                    <button type="button" id="sm-tts-stage2">Stage 2: AudioContext &amp; Gain</button>
                    <button type="button" id="sm-tts-stage3">Stage 3: Worker Raw Audio</button>
                    <select id="sm-tts-stage4-step" aria-label="Select Stage 4 DSP step">
                      <option value="bypass">Stage 4 DSP: bypass (raw buffer)</option>
                      <option value="pitch">Stage 4 DSP: +pitch &amp; scale</option>
                      <option value="filter">Stage 4 DSP: +filter/ring/dist/warble</option>
                      <option value="chorus">Stage 4 DSP: +layer/chorus</option>
                      <option value="full">Stage 4 DSP: full (echo/reverb/comp)</option>
                    </select>
                    <button type="button" id="sm-tts-stage4">Run Stage 4 DSP</button>
                  </div>
                  <p id="sm-tts-stage-report" class="sm-tts-diag"></p>
                </div>
                <div id="sm-tts-debug-panel" class="sm-tts-debug-panel" hidden>
                  <div class="sm-vis-row">
                    <strong>Voice Debug Lab (All 10 Civilization Sample Lines)</strong>
                    <div class="sm-actions">
                      <button type="button" id="sm-tts-play-all">Play All 10 Races</button>
                      <button type="button" id="sm-tts-clear-cache">Clear Speech Cache</button>
                      <button type="button" id="sm-tts-debug-hide">Hide Lab</button>
                    </div>
                  </div>
                  <p class="sm-muted">Plays each race's tuned profile and <code>sampleLine</code> directly from <code>voices_acff40ec.json</code>.</p>
                  <div id="sm-tts-debug-list" class="sm-list"></div>
                </div>
              </div>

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
              <p class="sm-muted">Load and Import replace the current expedition and leave it paused. Close Command, then press P to resume. Import does not overwrite the browser slot; use Save afterward if desired.</p>

              <h3>Store connection</h3>
              <p id="sm-store-diagnostics">Central store not connected. The UI never initializes it.</p>
              <h3>Diagnostics</h3>
              <p id="ae-engine-status">Waiting for game startup.</p>
              <pre id="boot-error"></pre>
            `)}
          </div>
        </div>
        <footer class="sm-footer">1 / Esc: Command Panel · 2: Engineering · 3: Tactical · 4: Science · Opening panels does not pause simulation</footer>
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

  const consoleDock = createConsoleDock();
  const engineeringConsole = createEngineeringConsole({
    getStore: () => connectedStore,
    onReport: msg => report(msg, { source: 'Engineering Station' })
  });
  const tacticalConsole = createTacticalConsole({
    getStore: () => connectedStore,
    onReport: msg => report(msg, { source: 'Tactical Station' })
  });
  const scienceConsole = createScienceConsole({
    onReport: msg => report(msg, { source: 'Science Station' })
  });

  consoleDock.registerStation('engineering', engineeringConsole);
  consoleDock.registerStation('tactical', tacticalConsole);
  consoleDock.registerStation('science', scienceConsole);

  let crewSignature = '';
  let diploSignature = '';
  let repSignature = '';
  let tradeSignature = '';
  let ttsSignature = '';
  let visualsSignature = '';

  const connOverlays = createConnOverlays({
    onApproach(target) {
      if (!target) return;
      if (target.kind === 'planet') {
        window.dispatchEvent(new CustomEvent('andromeda:navigate-planet', {
          detail: { planetID: target.id }
        }));
      } else if (target.id) {
        navigateTo(target.id);
      }
      refreshLive();
    },
    onEnterSystem(target) {
      if (!target?.id) return;
      enterSystem(target.id);
      refreshLive();
    },
    onInspectScience(target) {
      if (opened) setOpen(false);
      consoleDock.setActive('science');
      scienceConsole.inspectTarget(target);
    },
    onOpenTrade(target) {
      const sysId = target?.systemID || (target?.kind === 'star' ? target?.id : null);
      if (sysId && getSystemFaction(sysId)) {
        hailTradeSystemID = sysId;
      }
      tradeSignature = '';
      setOpen(true, 'trade');
    },
    onReport(msg) {
      report(msg, { source: 'CONN' });
    }
  });

  const managed = {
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

      const snapShip = change?.state?.shipSystems;
      if (snapShip) syncCompletedRepairs(snapShip);

      if (recorded) {
        historyDirty = true;

        if (!(opened && active === 'captains-log')) {
          historyAttention = true;
          syncUnread();
        }
      }

      crewSignature = '';
      tradeSignature = '';
      engineeringConsole.refresh();
      tacticalConsole.refresh();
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
    engineeringConsole.refresh();
    tacticalConsole.refresh();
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
      case 'cargo.resupplied':
        return `Cargo resupplied: +${payload.amount} ${payload.itemID} (${payload.reason || 'Trade'}).`;
      case 'fuel.resupplied':
        return `Reactor fuel resupplied: +${Number(payload.antimatter || 0).toFixed(1)} AM, +${Number(payload.deuterium || 0).toFixed(1)} D2.`;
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
    if (active === 'crew') renderCrewPage();
    if (active === 'diplomacy') renderDiplomacyPage();
    if (active === 'reputation') renderReputationPage();
    if (active === 'trade') renderTradePage();
    if (active === 'settings') {
      renderVisualSettings();
      renderTtsSettings();
    }
    syncBridgeSeatsUI();
    syncAudioButton();
    refreshSaveControls();
  }

  function renderCrewPage() {
    if (disposed) return;
    const summary = getCrewSummary();
    setText(
      'sm-crew-summary-line',
      `${summary.healthy} healthy · ${summary.sickbay}/${summary.maxSickbay} Sickbay · ${summary.repairing} repairing · ${summary.idle} idle`
    );

    const roster = getCrewRoster().filter(c => crewFilter === 'All' || c.dept === crewFilter);
    const sig = JSON.stringify([crewFilter, summary, roster]);
    if (sig === crewSignature) return;
    crewSignature = sig;

    const listEl = $('#sm-crew-roster');
    if (!listEl) return;
    listEl.innerHTML = roster.map(c => {
      const seatBadge = c.bridgeSeat ? `<span class="sm-chip good">Bridge: ${escapeHTML(c.bridgeSeat)}</span>` : '';
      const sickBadge = c.sickbay ? '<span class="sm-chip bad">Sickbay</span>' : '';
      const jobBadge = c.assignment?.active
        ? `<span class="sm-chip warn">Assigned: ${escapeHTML(c.assignment.systemID)}</span>`
        : '';
      return `
        <div class="sm-crew-row" data-crew-id="${escapeHTML(c.id)}">
          <div class="sm-row-main">
            <div class="sm-row-title">${escapeHTML(c.name)} ${seatBadge} ${sickBadge} ${jobBadge}</div>
            <div class="sm-row-sub">${escapeHTML(c.dept)} · ${escapeHTML(c.specialty)} · Repair Skill Lvl ${c.repairSkill}</div>
          </div>
          <div class="sm-row-actions">
            <button type="button" data-crew-sickbay="${escapeHTML(c.id)}">${c.sickbay ? 'Discharge Sickbay' : 'Admit Sickbay'}</button>
            ${c.assignment?.active
              ? `<button type="button" data-crew-standdown="${escapeHTML(c.id)}">Stand Down</button>`
              : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  function renderDiplomacyPage() {
    if (disposed) return;
    const races = getAllRaceStatuses();
    const discoveredSet = new Set(getDiscoveryRecords().map(r => r.systemID));
    const localFaction = currentSystemID ? getSystemFaction(currentSystemID) : null;
    const log = getDiplomacyLog();

    const sig = JSON.stringify([currentSystemID, previewHailActive, races.map(r => [r.id, r.contacted, r.band]), log.slice(0, 12)]);
    if (sig === diploSignature) return;
    diploSignature = sig;

    const selectEl = $('#sm-diplo-race-select');
    if (selectEl) {
      const prev = selectEl.value;
      const available = races.filter(r => r.contacted || discoveredSet.has(r.homeSystemID) || localFaction?.id === r.id);
      const list = available.length ? available : races;
      selectEl.innerHTML = list.map(r => {
        const homeTag = (r.contacted || discoveredSet.has(r.homeSystemID)) ? ` · ${r.homeSystemID}` : '';
        return `<option value="${escapeHTML(r.homeSystemID || '')}">${escapeHTML(r.name)} (${escapeHTML(r.leader)}${escapeHTML(homeTag)})</option>`;
      }).join('');
      if (localFaction && list.some(r => r.id === localFaction.id)) {
        selectEl.value = currentSystemID;
      } else if (prev && [...selectEl.options].some(o => o.value === prev)) {
        selectEl.value = prev;
      }
    }

    const logEl = $('#sm-diplomacy-log');
    if (logEl) {
      logEl.innerHTML = log.length
        ? log.slice(0, 20).map(entry => `
          <article class="sm-report">
            <header>${escapeHTML(new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</header>
            <p>${escapeHTML(entry.text)}</p>
          </article>
        `).join('')
        : '<p class="sm-muted">No subspace contacts logged yet. Enter an inhabited solar system or right-click a star to Hail.</p>';
    }
  }

  function renderReputationPage() {
    if (disposed) return;
    const races = getAllRaceStatuses();
    const discoveredSet = new Set(getDiscoveryRecords().map(r => r.systemID));
    const sig = JSON.stringify([races.map(r => [r.id, r.score, r.band, r.contacted]), [...discoveredSet]]);
    if (sig === repSignature) return;
    repSignature = sig;

    const listEl = $('#sm-reputation-list');
    if (!listEl) return;
    listEl.innerHTML = races.map(r => {
      const bandClass = r.band >= 1 ? 'good' : r.band <= -2 ? 'bad' : '';
      const pctAdj = Math.round((r.priceMultiplier - 1) * 100);
      const priceStr = pctAdj === 0 ? 'Standard (0%)' : `${pctAdj > 0 ? '+' : ''}${pctAdj}% price`;
      const knownSystem = r.contacted || discoveredSet.has(r.homeSystemID);
      return `
        <div class="sm-rep-row">
          <div class="sm-row-main">
            <div class="sm-row-title">${escapeHTML(r.name)} <span class="sm-chip">${escapeHTML(r.tier)} · Warp ${r.maxWarp}</span> <span class="sm-chip ${bandClass}">${r.band >= 0 ? '+' : ''}${r.band} · ${escapeHTML(r.bandLabel)}</span></div>
            <div class="sm-row-sub">${escapeHTML(r.leader)} · ${escapeHTML(r.archetype)} · Sector: ${knownSystem ? escapeHTML(r.homeSystemID) : 'Uncharted'}</div>
            <div class="sm-row-sub">Score: ${r.score} / 100 · Trade: ${r.tradeAllowed ? `Permitted (${priceStr})` : `Locked (Needs Band +${r.tradeThreshold})`}</div>
          </div>
          <div class="sm-row-actions">
            <span class="sm-chip ${r.contacted ? 'good' : ''}">${r.contacted ? 'Contacted' : 'No Contact'}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderTradePage() {
    if (disposed) return;
    const activeTradeSys = currentSystemID || hailTradeSystemID;
    const ctx = getMarketContext(activeTradeSys);
    const credits = getTradeCredits();
    setText('sm-trade-credits', `${credits} CR`);
    setText('sm-trade-partner', ctx.partnerLabel);
    setText('sm-trade-note', ctx.note);

    const resetBtn = $('#sm-trade-reset-partner');
    if (resetBtn) resetBtn.hidden = !hailTradeSystemID || Boolean(currentSystemID);

    const cargoItems = connectedStore?.getState?.()?.cargo?.items || {};
    const shipRes = connectedStore?.getState?.()?.shipSystems?.resources || {};
    const sig = JSON.stringify([credits, ctx, cargoItems, shipRes]);
    if (sig === tradeSignature) return;
    tradeSignature = sig;

    const catEl = $('#sm-trade-catalog');
    if (!catEl) return;
    catEl.innerHTML = TRADE_CATALOG.map(offer => {
      const price = Math.max(10, Math.round(offer.basePrice * ctx.priceMultiplier));
      const disabled = !ctx.tradeAllowed || credits < price || !connectedStore;
      let stockNote = '';
      if (offer.kind === 'cargo') {
        const cur = cargoItems[offer.itemID]?.amount;
        if (Number.isFinite(cur)) stockNote = `In Cargo: ${offer.itemID === 'food' ? cur.toFixed(1) + '%' : cur}`;
      } else {
        const cur = shipRes[offer.itemID];
        if (Number.isFinite(cur)) stockNote = `In Tank: ${cur.toFixed(1)} u`;
      }
      return `
        <div class="sm-trade-row">
          <div class="sm-row-main">
            <div class="sm-row-title">${escapeHTML(offer.label)}</div>
            <div class="sm-row-sub">${escapeHTML(stockNote || 'Shipboard transfer')} · Price: ${price} CR</div>
          </div>
          <div class="sm-row-actions">
            <button type="button" data-buy-offer="${escapeHTML(offer.id)}" ${disabled ? 'disabled' : ''}>Buy · ${price} CR</button>
          </div>
        </div>
      `;
    }).join('');
  }

  function syncBridgeSeatsUI() {
    if (disposed) return;
    bridgeSeats = getBridgeSeats();
    let assignedCount = 0;
    const summaryParts = [];

    for (const seat of ['engineering', 'tactical', 'science']) {
      const sel = $('#sm-seat-' + seat);
      const status = $('#sm-seat-status-' + seat);
      const officerId = bridgeSeats[seat] || '';
      if (sel && sel.value !== officerId) sel.value = officerId;

      const officer = BRIDGE_CANDIDATES.find(c => c.id === officerId) || null;
      if (officer) {
        assignedCount += 1;
        if (status) status.textContent = `${officer.name} — ${officer.specialty}`;
        summaryParts.push(`${seat.toUpperCase()}: ${officer.name}`);
      } else {
        if (status) status.textContent = 'Vacant — Assign from roster';
        summaryParts.push(`${seat.toUpperCase()}: Vacant`);
      }
    }

    setText('sm-seat-count', `${assignedCount} / 3 assigned`);
    setText('sm-bridge-summary', summaryParts.join(' · '));
  }

  function syncAudioButton() {
    const btn = $('#sm-audio-toggle');
    if (btn) {
      btn.textContent = isConsoleMuted()
        ? 'Console SFX: Muted (Click to Enable)'
        : 'Console SFX: Enabled (Click to Mute)';
    }
  }

  function renderVisualSettings(force = false) {
    if (disposed) return;
    const cfg = getProceduralVisualSettings();
    const sig = JSON.stringify(cfg);
    if (!force && sig === visualsSignature) return;
    visualsSignature = sig;

    const toggleBtn = $('#sm-visuals-toggle');
    if (toggleBtn) {
      toggleBtn.textContent = cfg.enabled
        ? 'Procedural Visuals: Enabled'
        : 'Procedural Visuals: Disabled';
      toggleBtn.dataset.visActive = String(cfg.enabled);
    }

    const bloomBtn = $('#sm-visuals-bloom');
    if (bloomBtn) {
      bloomBtn.textContent = cfg.bloom ? 'Bloom Glow: On' : 'Bloom Glow: Off';
      bloomBtn.dataset.visActive = String(cfg.enabled && cfg.bloom);
      bloomBtn.disabled = !cfg.enabled;
    }

    const flareBtn = $('#sm-visuals-flare');
    if (flareBtn) {
      flareBtn.textContent = cfg.lensFlare ? 'Star Lens Flare: On' : 'Star Lens Flare: Off';
      flareBtn.dataset.visActive = String(cfg.enabled && cfg.lensFlare);
      flareBtn.disabled = !cfg.enabled;
    }

    for (const qBtn of root.querySelectorAll('[data-visual-quality]')) {
      const q = qBtn.dataset.visualQuality;
      qBtn.setAttribute('aria-pressed', String(cfg.quality === q));
      qBtn.disabled = !cfg.enabled;
    }
  }

  function renderTtsSettings(force = false) {
    if (disposed) return;
    const cfg = getVoiceSettings();
    const vState = getVoiceEngineState();
    const debugOn = isVoiceDebugEnabled();
    const profiles = getVoiceProfilesSync();
    if (!profiles) {
      void loadVoiceProfiles().then(() => {
        ttsSignature = '';
        if (!disposed && opened && active === 'settings') renderTtsSettings(true);
      }).catch(() => {});
    }

    const raceOptions = profiles
      ? Object.entries(profiles).map(([id, p]) => ({
        id,
        label: `${p.name || id} — ${p.leader || id}`
      }))
      : ANDROMEDA_RACES.map(r => ({
        id: r.id,
        label: `${r.name} — ${r.leader}`
      }));
    const selectedRaceId = raceOptions.some(r => r.id === cfg.selectedTestRace)
      ? cfg.selectedTestRace
      : (raceOptions[0]?.id || 'vorrak');

    const sig = JSON.stringify([
      cfg.enabled,
      cfg.volume,
      selectedRaceId,
      vState.status,
      vState.stage,
      vState.progress,
      vState.sentenceIndex,
      vState.sentenceTotal,
      vState.elapsedSec,
      vState.lastLatencyMs,
      vState.voicesWarmed,
      vState.voicesTotal,
      vState.audioContextState,
      vState.workerReady,
      vState.device,
      vState.needsAudioUnlock,
      vState.cacheSize,
      vState.error,
      vState.stageReport,
      vState.subtitle,
      debugOn,
      Boolean(profiles)
    ]);
    if (!force && sig === ttsSignature) return;
    ttsSignature = sig;

    const toggleBtn = $('#sm-tts-toggle');
    if (toggleBtn) {
      toggleBtn.textContent = cfg.enabled
        ? 'Voice Audio: Enabled'
        : 'Voice Audio: Disabled';
    }

    const preloadBtn = $('#sm-tts-preload');
    if (preloadBtn) {
      preloadBtn.disabled = vState.status === 'loading' || Boolean(vState.device);
      preloadBtn.textContent = vState.status === 'loading'
        ? `Loading (${vState.progress}% · ${vState.elapsedSec}s)...`
        : vState.device
          ? `Kokoro Ready (${vState.device.toUpperCase()})`
          : 'Pre-load Voice Model';
    }

    const retryBtn = $('#sm-tts-retry');
    if (retryBtn) {
      const showRetry = vState.status === 'error'
        || Boolean(vState.error)
        || (vState.status === 'loading' && vState.elapsedSec >= 30);
      retryBtn.hidden = !showRetry;
    }

    const resumeAudioBtn = $('#sm-tts-resume-audio');
    if (resumeAudioBtn) {
      resumeAudioBtn.hidden = !vState.needsAudioUnlock && vState.status !== 'blocked';
    }

    const stopBtn = $('#sm-tts-stop');
    if (stopBtn) {
      const busy = vState.status === 'loading' || vState.status === 'generating' || vState.status === 'speaking' || vState.status === 'blocked';
      stopBtn.disabled = !busy;
    }

    const raceSel = $('#sm-tts-test-race');
    if (raceSel) {
      const optionsHTML = raceOptions
        .map(r => `<option value="${escapeHTML(r.id)}">${escapeHTML(r.label)}</option>`)
        .join('');
      if (raceSel.innerHTML !== optionsHTML) {
        raceSel.innerHTML = optionsHTML;
      }
      raceSel.value = selectedRaceId;
    }

    const volInput = $('#sm-tts-volume');
    if (volInput && document.activeElement !== volInput) volInput.value = String(cfg.volume);
    setText('sm-tts-volume-val', `${Math.round(cfg.volume * 100)}%`);

    setText(
      'sm-tts-engine-status',
      `${vState.statusText}${vState.cacheSize ? ` · ${vState.cacheSize} line${vState.cacheSize === 1 ? '' : 's'} cached` : ''}`
    );

    const latencyNote = vState.lastLatencyMs
      ? ` · First-chunk: ${(vState.lastLatencyMs / 1000).toFixed(1)}s`
      : '';
    setText(
      'sm-tts-diagnostics',
      `Stage: ${vState.stage || vState.status} · Worker: ${vState.workerReady ? 'active' : 'off'} · Voices warmed: ${vState.voicesWarmed}/${vState.voicesTotal} · Speaker output: ${vState.audioContextState}${latencyNote}`
    );
    setText(
      'sm-tts-stage-report',
      vState.stageReport || 'Click Stage 1 → Stage 2 → Stage 3 → Stage 4 in order to isolate Kokoro generation, worker transfer, and DSP effects.'
    );

    const progressTrack = $('#sm-tts-progress-track');
    const progressFill = $('#sm-tts-progress-fill');
    if (progressTrack && progressFill) {
      const isLoading = vState.status === 'loading';
      const isSynthChunks = vState.status === 'generating' && vState.sentenceTotal > 0;
      progressTrack.hidden = !isLoading && !isSynthChunks;
      if (isLoading) {
        progressFill.style.width = `${Math.max(4, Math.min(100, vState.progress || 0))}%`;
      } else if (isSynthChunks) {
        const pct = Math.round(((Math.max(1, vState.sentenceIndex) - 0.5) / vState.sentenceTotal) * 100);
        progressFill.style.width = `${Math.max(8, Math.min(98, pct))}%`;
      } else {
        progressFill.style.width = '0%';
      }
    }

    const subtitleEl = $('#sm-tts-subtitle');
    if (subtitleEl) {
      const showSub = Boolean(vState.subtitle?.visible && vState.subtitle?.text);
      subtitleEl.hidden = !showSub;
      if (showSub) {
        const spk = vState.subtitle.speaker ? `${vState.subtitle.speaker}: ` : '';
        subtitleEl.textContent = `${spk}${vState.subtitle.text}`;
      }
    }

    const debugPanel = $('#sm-tts-debug-panel');
    const debugList = $('#sm-tts-debug-list');
    if (debugPanel && debugList) {
      debugPanel.hidden = !debugOn;
      if (debugOn) {
        if (!profiles) {
          debugList.innerHTML = '<p class="sm-muted">Loading voice profiles from voices_acff40ec.json...</p>';
          void loadVoiceProfiles().then(() => {
            ttsSignature = '';
            if (!disposed) renderTtsSettings(true);
          }).catch(err => {
            if (!disposed && debugList) {
              debugList.innerHTML = `<p class="sm-muted">Could not load voice profiles: ${escapeHTML(err?.message || String(err))}</p>`;
            }
          });
        } else {
          debugList.innerHTML = Object.entries(profiles).map(([raceId, p]) => {
            const imgUrl = getRacePortraitUrl(raceId);
            return `
              <div class="sm-tts-debug-row" data-debug-race="${escapeHTML(raceId)}">
                ${imgUrl ? `<img class="sm-tts-debug-thumb" src="${escapeHTML(imgUrl)}" alt="${escapeHTML(p.leader || raceId)}" referrerpolicy="no-referrer">` : ''}
                <div class="sm-row-main">
                  <div class="sm-row-title">${escapeHTML(p.name || raceId)} · ${escapeHTML(p.leader || '')}</div>
                  <div class="sm-row-sub">${escapeHTML(p.voice)} · pace ${p.pace} · scale ${p.scale} · pitch ${p.pitch} · ${escapeHTML(p.filt || 'none')} · gain ${p.gain}</div>
                  <div class="sm-row-sub">“${escapeHTML(p.sampleLine || '')}”</div>
                </div>
                <div class="sm-row-actions">
                  <button type="button" data-tts-debug-speak="${escapeHTML(raceId)}">Speak Sample</button>
                </div>
              </div>
            `;
          }).join('');
        }
      }
    }
  }

  for (const sel of root.querySelectorAll('[data-bridge-seat]')) {
    listen(sel, 'change', event => {
      const seat = sel.dataset.bridgeSeat;
      const nextId = sel.value || '';
      bridgeSeats = setBridgeSeat(seat, nextId);
      crewSignature = '';
      syncBridgeSeatsUI();
      if (active === 'crew') renderCrewPage();

      const officer = BRIDGE_CANDIDATES.find(c => c.id === nextId);
      report(
        officer
          ? `Assigned ${officer.name} to ${seat.toUpperCase()} bridge station.`
          : `Cleared ${seat.toUpperCase()} bridge station assignment.`,
        { source: 'Command Roster' }
      );
      releaseMouseFocus(event);
    });
  }

  listen($('#sm-crew-filters'), 'click', event => {
    const btn = event.target.closest('[data-crew-dept]');
    if (!btn) return;
    crewFilter = btn.dataset.crewDept || 'All';
    for (const b of root.querySelectorAll('[data-crew-dept]')) {
      b.setAttribute('aria-pressed', String(b === btn));
    }
    crewSignature = '';
    renderCrewPage();
    releaseMouseFocus(event);
  });

  listen($('#sm-crew-roster'), 'click', event => {
    const sickBtn = event.target.closest('[data-crew-sickbay]');
    if (sickBtn) {
      const res = toggleCrewSickbay(sickBtn.dataset.crewSickbay);
      setText('sm-crew-message', res.ok ? (res.sickbay ? 'Crew member admitted to Sickbay.' : 'Crew member cleared for duty.') : res.message);
      crewSignature = '';
      renderCrewPage();
      releaseMouseFocus(event);
      return;
    }

    const standBtn = event.target.closest('[data-crew-standdown]');
    if (standBtn) {
      clearCrewAssignment(standBtn.dataset.crewStanddown);
      setText('sm-crew-message', 'Crew repair assignment cleared.');
      crewSignature = '';
      renderCrewPage();
      releaseMouseFocus(event);
      return;
    }
  });

  listen($('#sm-open-faction-hail'), 'click', event => {
    const sysId = $('#sm-diplo-race-select')?.value;
    if (!sysId) return;
    const faction = getSystemFaction(sysId);
    connOverlays.setIncomingHail({
      active: true,
      systemID: sysId,
      from: faction?.name || sysId,
      openCard: true
    });
    setOpen(false);
    releaseMouseFocus(event);
  });

  listen($('#sm-trade-reset-partner'), 'click', event => {
    hailTradeSystemID = null;
    tradeSignature = '';
    renderTradePage();
    releaseMouseFocus(event);
  });

  listen($('#sm-trade-catalog'), 'click', event => {
    const btn = event.target.closest('[data-buy-offer]');
    if (!btn) return;
    const activeTradeSys = currentSystemID || hailTradeSystemID;
    const res = executeMarketPurchase(btn.dataset.buyOffer, {
      currentSystemID: activeTradeSys,
      store: connectedStore,
      resupplyCargo,
      resupplyFuel
    });
    setText('sm-trade-message', res.message);
    if (res.ok) {
      report(res.message, { source: 'Trade Exchange' });
      for (const panel of Object.values(managed)) panel.dirty = true;
      engineeringConsole.refresh();
    }
    tradeSignature = '';
    renderTradePage();
    releaseMouseFocus(event);
  });

  listen(window, 'andromeda:environment-changed', event => {
    currentEnvironment = event.detail?.environment || 'galaxy';
    currentSystemID = event.detail?.systemID || null;
    if (currentEnvironment === 'solar-system') {
      hailTradeSystemID = null;
    }
    diploSignature = '';
    tradeSignature = '';
    if (opened && active === 'diplomacy') renderDiplomacyPage();
    if (opened && active === 'trade') renderTradePage();
  });

  listen(window, 'andromeda:crew-changed', () => {
    crewSignature = '';
    if (opened && active === 'crew') renderCrewPage();
  });

  listen(window, 'andromeda:diplomacy-changed', () => {
    diploSignature = '';
    repSignature = '';
    tradeSignature = '';
    if (opened && active === 'diplomacy') renderDiplomacyPage();
    if (opened && active === 'reputation') renderReputationPage();
    if (opened && active === 'trade') renderTradePage();
  });

  listen(window, 'andromeda:bridge-officers-changed', () => {
    bridgeSeats = getBridgeSeats();
    crewSignature = '';
    syncBridgeSeatsUI();
    if (opened && active === 'crew') renderCrewPage();
  });

  for (const btn of root.querySelectorAll('[data-open-console]')) {
    listen(btn, 'click', event => {
      const station = btn.dataset.openConsole;
      setOpen(false);
      unlockConsoleAudio();
      CONSOLE_SFX.select();
      consoleDock.setActive(station);
      releaseMouseFocus(event);
    });
  }

  listen($('#sm-toggle-hail'), 'click', event => {
    connOverlays.setIncomingHail(null);
    diploSignature = '';
    if (opened && active === 'diplomacy') renderDiplomacyPage();
    releaseMouseFocus(event);
  });

  listen(window, 'andromeda:incoming-hail-changed', event => {
    previewHailActive = Boolean(event.detail?.active);
    setText(
      'sm-hail-state',
      previewHailActive
        ? `Incoming hail active (${event.detail?.from || 'CONN'} — see bottom-right HAIL button)`
        : 'Standby (no active hail)'
    );
    diploSignature = '';
    if (opened && active === 'diplomacy') renderDiplomacyPage();
  });

  listen($('#sm-audio-toggle'), 'click', event => {
    const nextMuted = !isConsoleMuted();
    setConsoleMuted(nextMuted);
    if (!nextMuted) {
      unlockConsoleAudio();
      CONSOLE_SFX.select();
    }
    syncAudioButton();
    releaseMouseFocus(event);
  });

  listen(window, 'andromeda:console-audio-changed', syncAudioButton);

  listen($('#sm-visuals-toggle'), 'click', event => {
    const nextEnabled = !getProceduralVisualSettings().enabled;
    saveProceduralVisualSettings({ enabled: nextEnabled });
    unlockConsoleAudio();
    CONSOLE_SFX.select();
    setText(
      'sm-visuals-message',
      nextEnabled
        ? 'Procedural Solar System Visuals enabled.'
        : 'Procedural Solar System Visuals disabled (classic look active).'
    );
    visualsSignature = '';
    renderVisualSettings(true);
    releaseMouseFocus(event);
  });

  listen($('#sm-visuals-bloom'), 'click', event => {
    const nextBloom = !getProceduralVisualSettings().bloom;
    saveProceduralVisualSettings({ bloom: nextBloom });
    unlockConsoleAudio();
    CONSOLE_SFX.select();
    setText('sm-visuals-message', nextBloom ? 'HDR star bloom enabled.' : 'HDR star bloom disabled.');
    visualsSignature = '';
    renderVisualSettings(true);
    releaseMouseFocus(event);
  });

  listen($('#sm-visuals-flare'), 'click', event => {
    const nextFlare = !getProceduralVisualSettings().lensFlare;
    saveProceduralVisualSettings({ lensFlare: nextFlare });
    unlockConsoleAudio();
    CONSOLE_SFX.select();
    setText('sm-visuals-message', nextFlare ? 'Star lens flare enabled.' : 'Star lens flare disabled.');
    visualsSignature = '';
    renderVisualSettings(true);
    releaseMouseFocus(event);
  });

  listen($('#sm-visuals-reset'), 'click', event => {
    resetProceduralVisualSettings();
    unlockConsoleAudio();
    CONSOLE_SFX.select();
    setText('sm-visuals-message', 'Restored default procedural visual settings (High, Bloom On, Lens Flare On).');
    visualsSignature = '';
    renderVisualSettings(true);
    releaseMouseFocus(event);
  });

  for (const qBtn of root.querySelectorAll('[data-visual-quality]')) {
    listen(qBtn, 'click', event => {
      const quality = qBtn.dataset.visualQuality;
      saveProceduralVisualSettings({ quality });
      unlockConsoleAudio();
      CONSOLE_SFX.select();
      setText('sm-visuals-message', `Visual quality set to ${quality.toUpperCase()}.`);
      visualsSignature = '';
      renderVisualSettings(true);
      releaseMouseFocus(event);
    });
  }

  disposers.push(onProceduralVisualSettingsChanged(() => {
    visualsSignature = '';
    if (opened && active === 'settings') renderVisualSettings(true);
  }));

  let debugHeadingClicks = 0;
  let debugHeadingTimer = null;

  listen($('#sm-tts-heading'), 'click', () => {
    debugHeadingClicks += 1;
    clearTimeout(debugHeadingTimer);
    debugHeadingTimer = setTimeout(() => { debugHeadingClicks = 0; }, 1800);
    if (debugHeadingClicks >= 5) {
      debugHeadingClicks = 0;
      const next = !isVoiceDebugEnabled();
      setVoiceDebugEnabled(next);
      setText('sm-tts-message', next ? 'Voice Debug Lab unlocked.' : 'Voice Debug Lab hidden.');
      ttsSignature = '';
      renderTtsSettings(true);
    }
  });

  listen($('#sm-tts-toggle'), 'click', event => {
    unlockVoiceAudio();
    const nextEnabled = !getVoiceSettings().enabled;
    saveVoiceSettings({ enabled: nextEnabled });
    if (!nextEnabled) stopSpeaking();
    setText('sm-tts-message', nextEnabled ? 'Subspace voice audio enabled.' : 'Subspace voice audio disabled (subtitles still show).');
    ttsSignature = '';
    renderTtsSettings(true);
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-preload'), 'click', async event => {
    unlockVoiceAudio();
    setText('sm-tts-message', 'Loading packaged Kokoro alien voice model...');
    const res = await preloadKokoroModel();
    if (!res.ok) setText('sm-tts-message', res.reason);
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-test-race'), 'change', event => {
    const raceId = event.currentTarget.value || 'vorrak';
    saveVoiceSettings({ selectedTestRace: raceId });
    setText('sm-tts-message', `Selected ${raceId} voice profile. Click Test Voice to play.`);
    ttsSignature = '';
    renderTtsSettings(true);
  });

  listen($('#sm-tts-volume'), 'input', event => {
    unlockVoiceAudio();
    const val = Number(event.currentTarget.value);
    saveVoiceSettings({ volume: val });
    setText('sm-tts-volume-val', `${Math.round(val * 100)}%`);
  });

  listen($('#sm-tts-test'), 'click', async event => {
    unlockVoiceAudio();
    const selectedId = $('#sm-tts-test-race')?.value || getVoiceSettings().selectedTestRace || 'vorrak';
    const profiles = getVoiceProfilesSync();
    if (profiles?.[selectedId]) {
      const res = await speakSampleLine(selectedId);
      setText('sm-tts-message', res.ok ? `Testing ${profiles[selectedId].name} (${profiles[selectedId].leader})...` : res.reason);
    } else {
      const raceMeta = ANDROMEDA_RACES.find(r => r.id === selectedId);
      const res = speakTextWithSettings(
        raceMeta?.greeting || 'Subspace hail received from the Andromeda frontier. U.S.S. Causality, standing by.',
        { raceId: selectedId, speaker: raceMeta?.leader || 'Subspace Envoy' }
      );
      setText('sm-tts-message', res.ok ? `Testing ${raceMeta?.name || selectedId}...` : res.reason);
    }
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-resume-audio'), 'click', async event => {
    const res = await resumeBlockedVoice();
    setText('sm-tts-message', res.ok ? 'Playing alien transmission...' : res.reason);
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-stop'), 'click', event => {
    stopSpeaking();
    setText('sm-tts-message', 'Stopped voice playback.');
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-selftest'), 'click', async event => {
    const res = await runAudioSelfTest();
    setText(
      'sm-tts-message',
      res.ok
        ? `Web Audio self-test passed (state: ${res.audioContextState}; heard 2-tone starship chime).`
        : res.reason
    );
    ttsSignature = '';
    renderTtsSettings(true);
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-stage1'), 'click', async event => {
    setText('sm-tts-message', 'Stage 1: Loading raw Kokoro on main thread (no worker, no effects)...');
    const res = await runStage1RawKokoroTest();
    if (!res.ok && !res.cancelled) {
      setText('sm-tts-message', res.reason);
    } else if (res.ok) {
      setText('sm-tts-message', `Stage 1 playing raw "Hello from Andromeda" (${res.stats.sampleCount} samples, peak ${res.stats.peak.toFixed(4)}).`);
    }
    ttsSignature = '';
    renderTtsSettings(true);
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-stage2'), 'click', async event => {
    const res = await runStage2AudioContextTest();
    setText(
      'sm-tts-message',
      res.ok
        ? `Stage 2 passed: AudioContext=${res.audioContextState}, gain=${res.gain.toFixed(3)}.`
        : res.reason
    );
    ttsSignature = '';
    renderTtsSettings(true);
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-stage3'), 'click', async event => {
    setText('sm-tts-message', 'Stage 3: Requesting raw Float32Array from Web Worker (no effects)...');
    const res = await runStage3WorkerRawTest();
    if (!res.ok && !res.cancelled) {
      setText('sm-tts-message', res.reason);
    } else if (res.ok) {
      setText('sm-tts-message', `Stage 3 playing worker raw PCM (${res.stats.sampleCount} samples, peak ${res.stats.peak.toFixed(4)}).`);
    }
    ttsSignature = '';
    renderTtsSettings(true);
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-stage4'), 'click', async event => {
    const selectedId = $('#sm-tts-test-race')?.value || getVoiceSettings().selectedTestRace || 'vorrak';
    const effectStage = $('#sm-tts-stage4-step')?.value || 'bypass';
    setText('sm-tts-message', `Stage 4: Running "${effectStage}" DSP test on ${selectedId}...`);
    const res = await runStage4EffectsTest(effectStage, selectedId);
    if (!res.ok && !res.cancelled) {
      setText('sm-tts-message', res.reason);
    }
    ttsSignature = '';
    renderTtsSettings(true);
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-retry'), 'click', async event => {
    setText('sm-tts-message', 'Retrying Kokoro neural voice engine...');
    const res = await retryKokoroModel();
    if (!res.ok) setText('sm-tts-message', res.reason);
    ttsSignature = '';
    renderTtsSettings(true);
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-reset'), 'click', event => {
    stopSpeaking();
    resetVoiceSettings();
    setText('sm-tts-message', 'Restored default subspace voice settings.');
    ttsSignature = '';
    renderTtsSettings(true);
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-play-all'), 'click', async event => {
    unlockVoiceAudio();
    setText('sm-tts-message', 'Starting sequential playback of all 10 race sample lines...');
    const res = await playAllRaceSamples({
      onRaceStart: ({ index, total, profile }) => {
        if (!disposed) {
          setText('sm-tts-message', `Playing ${index}/${total}: ${profile.name} (${profile.leader})...`);
        }
      }
    });
    if (!disposed) {
      setText(
        'sm-tts-message',
        res.ok
          ? `Finished playing all ${res.played} alien voices.`
          : (res.cancelled ? 'Sequential playback stopped.' : (res.reason || 'Sequential playback stopped.'))
      );
    }
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-clear-cache'), 'click', event => {
    clearVoiceCache();
    setText('sm-tts-message', 'Cleared in-memory speech cache.');
    ttsSignature = '';
    renderTtsSettings(true);
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-debug-hide'), 'click', event => {
    setVoiceDebugEnabled(false);
    setText('sm-tts-message', 'Voice Debug Lab hidden.');
    ttsSignature = '';
    renderTtsSettings(true);
    releaseMouseFocus(event);
  });

  listen($('#sm-tts-debug-list'), 'click', async event => {
    const btn = event.target.closest('[data-tts-debug-speak]');
    if (!btn) return;
    unlockVoiceAudio();
    const raceId = btn.dataset.ttsDebugSpeak;
    const res = await speakSampleLine(raceId);
    setText('sm-tts-message', res.ok ? `Speaking ${raceId} sample line...` : res.reason);
    releaseMouseFocus(event);
  });

  disposers.push(onVoiceStateChanged(() => {
    ttsSignature = '';
    if (opened && active === 'settings') renderTtsSettings();
  }));

  listen(window, 'andromeda:voice-debug-changed', () => {
    ttsSignature = '';
    if (opened && active === 'settings') renderTtsSettings(true);
  });

  listen(window, 'andromeda:tts-settings-changed', () => {
    ttsSignature = '';
    if (opened && active === 'settings') renderTtsSettings();
  });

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

  function isEditableTarget(event) {
    const path = typeof event?.composedPath === 'function' ? event.composedPath() : [];
    for (const node of path) {
      if (node instanceof Element && (node.matches('input, textarea, select') || node.isContentEditable)) {
        return true;
      }
    }
    let activeEl = document.activeElement;
    while (activeEl?.shadowRoot?.activeElement) {
      activeEl = activeEl.shadowRoot.activeElement;
    }
    return Boolean(
      activeEl instanceof Element
      && (activeEl.matches('input, textarea, select') || activeEl.isContentEditable)
    );
  }

  // Registered before main.js. Target controls keep their normal behavior.
  listen(window, 'keydown', event => {
    if (event.isComposing) return;

    const editing = isEditableTarget(event);
    const hasModifier = event.ctrlKey || event.metaKey || event.altKey;

    if (event.key === 'Escape' || event.code === 'Escape') {
      if (!opened && connOverlays.isMenuOpen()) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) setOpen(!opened);
      return;
    }

    if (!editing && !hasModifier && (event.code === 'Digit1' || event.code === 'Numpad1')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) setOpen(!opened);
      return;
    }

    if (!editing && !hasModifier) {
      const stationByCode = {
        Digit2: 'engineering',
        Numpad2: 'engineering',
        Digit3: 'tactical',
        Numpad3: 'tactical',
        Digit4: 'science',
        Numpad4: 'science'
      }[event.code];

      if (stationByCode) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat) {
          unlockConsoleAudio();
          CONSOLE_SFX.select();
          if (opened) {
            setOpen(false);
            consoleDock.setActive(stationByCode);
          } else {
            consoleDock.toggle(stationByCode);
          }
        }
        return;
      }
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
    scienceConsole.refresh();
  });

  listen(window, 'andromeda:game-store-ready', event => {
    try {
      if (event.detail?.store) connectGameStore(event.detail.store);
      else discoverStore();
    } catch (error) {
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

      consoleDock.dispose();
      engineeringConsole.dispose();
      tacticalConsole.dispose();
      scienceConsole.dispose();
      connOverlays.dispose();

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

  renderVisualSettings();
  renderTtsSettings();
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