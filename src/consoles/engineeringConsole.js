import {
  assignBestRepairCrew,
  findAssigneeForJob,
  clearCrewAssignment,
  syncCompletedRepairs
} from '../crew.js';
import {
  startSystemRepair,
  applyIncomingDamage,
  getRepairMaterialCost,
  getInstalledSystemDefinitions
} from '../ship.js';
import {
  CORE_DEFAULTS,
  loadDriveTuning,
  saveDriveTuning
} from '../driveTuning.js';
import {
  SHARED_FROSTED_CSS,
  CONSOLE_SFX,
  renderGlassArtwork,
  unlockConsoleAudio
} from './lcarsHost.js';

const LAYOUT = {
  canvas: { width: 1920, height: 280 },
  elements: [
    { id: 'part-43f19b6e-22fb-4e2b-8f51-361528a3c3ca', type: 'frame', label: 'RIGHT PANEL FRAME', x: 1440, y: 10, width: 480, height: 330, angle: 0, flipX: false, flipY: true, readable: true, text: '', fontSize: 18, align: 'end', colors: { fill: '#999999', accent: '#555555', secondary: '#cccccc', text: '#ffffff', background: '#000000', border: '#999999' } },
    { id: 'part-9b014233-5148-4e15-b294-cd04fe3e3ee3', type: 'frame', label: 'LEFT PANEL FRAME', x: 0, y: 10, width: 480, height: 330, angle: 0, flipX: true, flipY: true, readable: true, text: '', fontSize: 18, align: 'end', colors: { fill: '#999999', accent: '#555555', secondary: '#cccccc', text: '#ffffff', background: '#000000', border: '#999999' } },
    { id: 'part-8421752f-d23c-4d61-9a96-401f1887a652', type: 'subheader', label: 'ENGINEERING PANEL HEADER', x: 475, y: 10, width: 965, height: 30, angle: 0, flipX: false, flipY: false, readable: true, text: 'ENGINEERING STATION', fontSize: 15, align: 'center', colors: { fill: '#999999', accent: '#555555', secondary: '#cccccc', text: '#ffffff', background: '#000000', border: '#999999' } },
    { id: 'part-09550362-072e-4985-91fb-91d40d84ff5a', type: 'scanner', label: 'LIVE ENGINE ANIMATION WINDOW', x: 1270, y: 35, width: 250, height: 255, angle: 270, flipX: false, flipY: true, readable: true, text: 'ENGINE', fontSize: 18, align: 'end', colors: { fill: '#999999', accent: '#555555', secondary: '#cccccc', text: '#cccccc', background: '#000000', border: '#999999' }, target: { x: 50, y: 50 } },
    { id: 'part-c77d493d-3ef8-44a9-b173-4d888d8b045a', type: 'subheader', label: 'SENSOR SCAN INFORMATION PANEL', x: 260, y: 40, width: 1010, height: 240, angle: 0, flipX: false, flipY: false, readable: true, text: 'SENSOR SCAN TARGET INFORMATION', fontSize: 15, align: 'center', colors: { fill: '#cccccc', accent: '#555555', secondary: '#cccccc', text: '#ffffff', background: '#000000', border: '#999999' } },
    { id: 'part-2c5acc8e-bf8a-480b-bbc4-c15d7fc26871', type: 'readout', label: 'NUMBER READOUT 1', x: 1795, y: 65, width: 60, height: 190, angle: 0, flipX: false, flipY: false, readable: true, text: '11023\n11402\n11781', fontSize: 15, align: 'end', colors: { fill: '#cccccc', accent: '#555555', secondary: '#cccccc', text: '#cccccc', background: '#000000', border: '#999999' } },
    { id: 'part-323de14c-ee46-413b-a348-747afb33ddb5', type: 'subheader', label: 'QUANTUM TRAJECTORY DRIVE BUTTON', x: 1535, y: 80, width: 250, height: 45, angle: 0, flipX: false, flipY: false, readable: true, text: 'QUANTUM TRAJECTORY DRIVE', fontSize: 14, align: 'center', colors: { fill: '#cccccc', accent: '#555555', secondary: '#cccccc', text: '#ffffff', background: '#000000', border: '#999999' } },
    { id: 'part-6b72ab9a-2ce6-4113-9bda-45cae8cdcaab', type: 'subheader', label: 'WARP DRIVE BUTTON', x: 1535, y: 140, width: 250, height: 45, angle: 0, flipX: false, flipY: false, readable: true, text: 'EMERGENCY BACKUP WARP CORE', fontSize: 12, align: 'center', colors: { fill: '#cccccc', accent: '#555555', secondary: '#cccccc', text: '#ffffff', background: '#000000', border: '#999999' } },
    { id: 'part-a056c60c-c212-4db2-93fc-338cca33b5c1', type: 'subheader', label: 'IMPULSE DRIVE BUTTON', x: 1535, y: 200, width: 250, height: 45, angle: 0, flipX: false, flipY: false, readable: true, text: 'IMPULSE DRIVE', fontSize: 14, align: 'center', colors: { fill: '#cccccc', accent: '#555555', secondary: '#cccccc', text: '#ffffff', background: '#000000', border: '#999999' } },
    { id: 'part-448fc7ce-66d8-4943-9188-713aaf3d9988', type: 'header', label: 'SCROLL UP BUTTON', x: 130, y: 50, width: 120, height: 40, angle: 0, flipX: false, flipY: false, readable: true, text: 'UP', fontSize: 15, align: 'center', colors: { fill: '#cccccc', accent: '#555555', secondary: '#cccccc', text: '#ffffff', background: '#000000', border: '#999999' } },
    { id: 'part-fbfc148e-7797-4e6d-9c2b-7ab34c9c9165', type: 'readout', label: 'NUMBER READOUT 2', x: 50, y: 70, width: 60, height: 190, angle: 0, flipX: false, flipY: false, readable: true, text: '11023\n11402\n11781', fontSize: 15, align: 'end', colors: { fill: '#cccccc', accent: '#555555', secondary: '#cccccc', text: '#cccccc', background: '#000000', border: '#999999' } },
    { id: 'part-50f88136-f375-455c-bfc3-8a443da0aba3', type: 'header', label: 'DIAGNOSTIC SYSTEM SCAN BUTTON', x: 130, y: 100, width: 115, height: 125, angle: 0, flipX: false, flipY: false, readable: true, text: 'DIAGNOSTIC SCAN', fontSize: 14, align: 'center', colors: { fill: '#555555', accent: '#555555', secondary: '#cccccc', text: '#ffffff', background: '#000000', border: '#999999' } },
    { id: 'part-dafcfc16-3f79-4077-82c5-07e2bda0fc1b', type: 'header', label: 'SCROLL DOWN BUTTON', x: 130, y: 235, width: 120, height: 40, angle: 0, flipX: false, flipY: false, readable: true, text: 'DOWN', fontSize: 15, align: 'center', colors: { fill: '#cccccc', accent: '#555555', secondary: '#cccccc', text: '#ffffff', background: '#000000', border: '#999999' } }
  ]
};

const SHIP_SPEC = {
  klass: 'PROTOTYPE EXPLORER',
  decks: '4.5 DECKS',
  lengthM: '120 M',
  crew: '50 CREW',
  commandCode: 'ALPHA8978',
  maxWarp: 9.9975,
  minWarp: 1.0,
  boostWarp: 10.0,
  qtdRangeLY: 100
};

const GROUPS = ['PROPULSION', 'POWER & EPS', 'DEFENSE & WEAPONS', 'SUPPORT & CREW', 'SENSORS & COMMAND'];

const SYS_DEF = [
  { id: 'warp', name: 'Emergency Backup Warp Core', group: 0, drive: true, storeIDs: ['warp-core', 'emergency-warp-drive', 'nacelle-field-generators'], toggleIDs: ['warp-core', 'emergency-warp-drive', 'nacelle-field-generators'], desc: 'Single Emergency Backup Warp Core generating primary EPS power and interstellar warp propulsion.', subs: [['Backup Warp Core', 'warp-core'], ['Warp Propulsion', 'emergency-warp-drive'], ['Nacelle Coils', 'nacelle-field-generators']] },
  { id: 'impulse', name: 'Impulse Drive', group: 0, drive: true, storeIDs: ['impulse', 'rcs'], toggleIDs: ['impulse', 'rcs'], desc: 'Twin fusion impulse engines and reaction control thrusters.', subs: [['Impulse Engines', 'impulse'], ['RCS Thrusters', 'rcs']] },
  { id: 'qtd', name: 'Quantum Trajectory Drive', group: 0, drive: true, storeIDs: ['quantum-trajectory-drive'], toggleIDs: [], desc: 'Experimental quantum jump drive. Captain lockout engaged in Andromeda.', subs: [['Quantum Core', 'quantum-trajectory-drive']] },
  { id: 'deflector', name: 'Navigational Deflector', group: 0, storeIDs: ['navigational-deflector'], toggleIDs: ['navigational-deflector'], desc: 'Clears interstellar debris and dust ahead of the vessel.', subs: [['Deflector Dish', 'navigational-deflector']] },
  { id: 'eps', name: 'EPS Power Grid', group: 1, storeIDs: ['eps'], toggleIDs: ['eps'], desc: 'Electro-plasma distribution grid and reserve routing.', subs: [['Primary EPS Grid', 'eps']] },
  { id: 'fusion', name: 'Fusion Reactors', group: 1, storeIDs: ['aux-fusion'], toggleIDs: ['aux-fusion'], desc: 'Auxiliary deuterium fusion generators.', subs: [['Aux Fusion', 'aux-fusion']] },
  { id: 'shields', name: 'Deflector Shields', group: 2, storeIDs: ['shields'], toggleIDs: ['shields'], desc: 'Ship-wide regenerative deflector shield grid.', subs: [['Shield Grid', 'shields']] },
  { id: 'phasers', name: 'Phaser Arrays (6)', group: 2, storeIDs: ['phaser-1', 'phaser-2', 'phaser-3', 'phaser-4', 'phaser-5', 'phaser-6'], toggleIDs: ['phaser-1', 'phaser-2', 'phaser-3', 'phaser-4', 'phaser-5', 'phaser-6'], desc: '6 phaser strips: 2 fwd top, 2 fwd bottom, 1 aft top, 1 aft bottom.', subs: [['Fwd Top Port', 'phaser-1'], ['Fwd Top Stbd', 'phaser-2'], ['Fwd Bot Port', 'phaser-3'], ['Fwd Bot Stbd', 'phaser-4'], ['Aft Top', 'phaser-5'], ['Aft Bottom', 'phaser-6']] },
  { id: 'torps', name: 'Torpedo Launchers (3)', group: 2, storeIDs: ['torpedo-forward-1', 'torpedo-forward-2', 'torpedo-aft-1'], toggleIDs: ['torpedo-forward-1', 'torpedo-forward-2', 'torpedo-aft-1'], desc: '2 forward launchers, 1 aft launcher, Class 7 photon magazine.', subs: [['Fwd Launcher 1', 'torpedo-forward-1'], ['Fwd Launcher 2', 'torpedo-forward-2'], ['Aft Launcher', 'torpedo-aft-1']] },
  { id: 'security', name: 'Internal Security', group: 2, storeIDs: ['internal-security'], toggleIDs: ['internal-security'], desc: 'Internal sensors, intruder containment, and security forcefields.', subs: [['Security Grid', 'internal-security']] },
  { id: 'life', name: 'Life Support', group: 3, storeIDs: ['life-support', 'recycling'], toggleIDs: ['life-support', 'recycling'], desc: 'Atmosphere, thermal regulation, and resource recycling.', subs: [['Life Support', 'life-support'], ['Recycling', 'recycling']] },
  { id: 'dampers', name: 'Inertial Dampeners', group: 3, storeIDs: ['inertial-dampeners'], toggleIDs: ['inertial-dampeners'], desc: 'Cancels acceleration forces on the crew.', subs: [['Inertial Dampeners', 'inertial-dampeners']] },
  { id: 'hull', name: 'Structural Integrity', group: 3, storeIDs: ['structural-integrity', 'breach-forcefields', 'fire-suppression'], toggleIDs: ['structural-integrity', 'breach-forcefields', 'fire-suppression'], desc: 'SIF generators, hull-breach forcefields, and automatic fire suppression.', subs: [['SIF Grid', 'structural-integrity'], ['Breach Forcefields', 'breach-forcefields'], ['Fire Suppression', 'fire-suppression']] },
  { id: 'trans', name: 'Transporters', group: 3, storeIDs: ['transporters'], toggleIDs: ['transporters'], desc: 'Personnel and cargo transporter pattern buffers.', subs: [['Transporters', 'transporters']] },
  { id: 'repl', name: 'Replicators', group: 3, storeIDs: ['replicators'], toggleIDs: ['replicators'], desc: 'Food and equipment replication systems.', subs: [['Replicator Core', 'replicators']] },
  { id: 'tractor', name: 'Tractor Beam', group: 3, storeIDs: ['tractor-beam'], toggleIDs: ['tractor-beam'], desc: 'Graviton tractor-beam emitters for towing and docking.', subs: [['Tractor Emitters', 'tractor-beam']] },
  { id: 'medical', name: 'Sickbay & Medical', group: 3, storeIDs: ['medical'], toggleIDs: ['medical'], desc: 'Sickbay bio-beds and emergency medical hologram support.', subs: [['Medical Systems', 'medical']] },
  { id: 'holodecks', name: 'Holodecks', group: 3, storeIDs: ['holodecks'], toggleIDs: ['holodecks'], desc: 'Holographic simulation and training suites.', subs: [['Holodeck Suites', 'holodecks']] },
  { id: 'landing', name: 'Planetary Landing System', group: 3, storeIDs: ['landing-system'], toggleIDs: ['landing-system'], desc: 'Atmospheric landing struts, thrusters, and hull stabilization.', subs: [['Landing System', 'landing-system']] },
  { id: 'shuttlebay', name: 'Shuttlebay & Aux Craft', group: 3, storeIDs: ['shuttlebay'], toggleIDs: ['shuttlebay'], desc: 'Shuttlebay depressurization doors and Causality 01 support.', subs: [['Shuttlebay', 'shuttlebay']] },
  { id: 'escapepods', name: 'Escape Pods', group: 3, storeIDs: ['escape-pods'], toggleIDs: ['escape-pods'], desc: 'Emergency crew evacuation pod readiness systems.', subs: [['Escape Pods', 'escape-pods']] },
  { id: 'sensors', name: 'Sensor Arrays', group: 4, storeIDs: ['sensors', 'astrometrics', 'probe-launcher'], toggleIDs: ['sensors', 'astrometrics', 'probe-launcher'], desc: 'Long-range, astrometrics lab, and scientific probe launcher.', subs: [['Main Sensors', 'sensors'], ['Astrometrics', 'astrometrics'], ['Probe Launcher', 'probe-launcher']] },
  { id: 'comp', name: 'Computer, Nav & Comms', group: 4, storeIDs: ['computer', 'navigation', 'communications'], toggleIDs: ['computer', 'navigation', 'communications'], desc: 'Bio-neural computer core, astrogator nav, and subspace comms.', subs: [['Computer Core', 'computer'], ['Navigation', 'navigation'], ['Subspace Comms', 'communications']] }
];

const SLIDERS = [
  ['speed', 'ANIM SPEED', 0.1, 3, 0.05, v => 'x' + Number(v).toFixed(2)],
  ['size', 'WAVE SIZE', 40, 220, 2, v => v + ' px'],
  ['round', 'ROUNDNESS', 0.1, 1, 0.02, v => Number(v).toFixed(2)],
  ['blur', 'BLUR', 0, 20, 0.5, v => v + ' px'],
  ['layers', 'LAYERS', 4, 20, 1, v => v],
  ['opacity', 'OPACITY', 0.15, 1, 0.02, v => Number(v).toFixed(2)]
];

const CONSOLE_CSS = `
  ${SHARED_FROSTED_CSS}
  .part.active .art svg path,
  .part.active .art svg rect {
    fill: rgba(238, 195, 49, 0.42) !important;
    stroke: rgba(255, 220, 110, 0.85) !important;
  }
  .part.offline .art svg path,
  .part.offline .art svg rect {
    fill: rgba(255, 255, 255, 0.08) !important;
  }
  .part.locked .art svg path,
  .part.locked .art svg rect {
    fill: rgba(184, 80, 80, 0.36) !important;
    stroke: rgba(255, 120, 120, 0.72) !important;
  }
  .part.busy .art svg path,
  .part.busy .art svg rect {
    fill: rgba(255, 204, 102, 0.45) !important;
    animation: engPulse 0.5s infinite alternate;
  }
  @keyframes engPulse { from { opacity: 0.6; } to { opacity: 1; } }

  .part { pointer-events: none; }
  .part.btn { pointer-events: auto; z-index: 14; }

  #engine-wrap {
    position: absolute;
    z-index: 10;
    background: rgba(12, 15, 18, 0.72);
    border: 1px solid rgba(255, 255, 255, 0.18);
    overflow: hidden;
    border-radius: 6px;
  }
  #engine-wrap canvas { width: 100%; height: 100%; display: block; }
  #engine-tag {
    position: absolute;
    left: 6px;
    right: 6px;
    bottom: 4px;
    font: bold 10px 'Segoe UI', Arial, sans-serif;
    letter-spacing: 0.8px;
    color: #e6e6e6;
    text-shadow: 0 1px 3px #000;
    display: flex;
    justify-content: space-between;
    pointer-events: none;
  }
  #sensor {
    position: absolute;
    z-index: 12;
    pointer-events: auto;
    color: #ffffff;
  }
  .sp-title {
    height: 26px;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 10px;
    padding: 0 12px;
    font: 600 10px 'Segoe UI', Arial, sans-serif;
    letter-spacing: 0.4px;
    color: #ffffff;
  }
  .sp-title .c {
    font-size: 13px;
    letter-spacing: 1.6px;
    text-align: center;
    white-space: nowrap;
  }
  .sp-title .sp-ship { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #d8d8d8; }
  .sp-title .sp-mats { text-align: right; white-space: nowrap; color: #d8d8d8; }
  .sp-body {
    position: absolute;
    left: 8px;
    right: 8px;
    top: 28px;
    bottom: 8px;
    background: rgba(16, 19, 22, 0.68);
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 8px;
    display: grid;
    grid-template-columns: 292px 1fr;
    gap: 8px;
    padding: 6px;
    color: #e4e4e4;
    font: 12px/1.25 'Segoe UI', Arial, sans-serif;
  }
  .sp-list {
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: rgba(255,255,255,0.3) transparent;
    padding-right: 4px;
  }
  .grp {
    font: 600 10px 'Segoe UI', Arial, sans-serif;
    letter-spacing: 1.6px;
    color: #ffd584;
    margin: 6px 0 2px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.16);
  }
  .grp:first-child { margin-top: 0; }
  .row {
    display: grid;
    grid-template-columns: 1fr 70px 38px;
    gap: 6px;
    align-items: center;
    height: 22px;
    padding: 0 6px;
    border-left: 3px solid transparent;
    cursor: pointer;
    border-radius: 0 6px 6px 0;
  }
  .row:hover { background: rgba(255, 255, 255, 0.12); }
  .row.sel {
    background: rgba(255, 255, 255, 0.2);
    border-left-color: #eec331;
  }
  .row .n { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bar { height: 7px; background: rgba(255, 255, 255, 0.12); border-radius: 4px; overflow: hidden; }
  .bar i { display: block; height: 100%; }
  .pct { text-align: right; font-variant-numeric: tabular-nums; }
  .sp-detail { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .tabs { display: flex; gap: 6px; height: 22px; margin-bottom: 6px; align-items: center; }
  .tab {
    padding: 2px 12px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.25);
    background: rgba(255, 255, 255, 0.08);
    color: #e6e6e6;
    font: 600 10px 'Segoe UI', Arial, sans-serif;
    letter-spacing: 0.9px;
    cursor: pointer;
  }
  .tab.on {
    background: rgba(238, 195, 49, 0.34);
    border-color: rgba(255, 220, 110, 0.8);
    color: #ffffff;
  }
  .tabs .sys {
    margin-left: auto;
    font: 600 12px 'Segoe UI', Arial, sans-serif;
    letter-spacing: 0.8px;
    color: #d0e4f8;
    white-space: nowrap;
  }
  .cols { flex: 1; display: grid; gap: 8px; min-height: 0; }
  .cols.drive { grid-template-columns: 222px 212px 1fr; }
  .cols.plain { grid-template-columns: 245px 1fr; }
  .cols.tune { grid-template-columns: 244px 236px 186px; }
  .cols.power { grid-template-columns: 1fr 1fr; }
  .tune-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 8px; }
  .col {
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: rgba(255,255,255,0.28) transparent;
  }
  .kv { display: flex; justify-content: space-between; gap: 6px; line-height: 1.3; font-size: 11px; margin-bottom: 2px; font-variant-numeric: tabular-nums; }
  .kv b { color: #b6d9f8; font-weight: 500; text-align: right; }
  .kv span { color: #b8b8b8; }
  .sub-card { border-bottom: 1px solid rgba(255, 255, 255, 0.1); padding: 3px 0 4px; margin-bottom: 2px; }
  .sub { display: grid; grid-template-columns: 1fr 48px 34px; gap: 5px; align-items: center; height: 20px; }
  .sub .n { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 11px; }
  .sub-meta { display: flex; justify-content: space-between; align-items: center; gap: 4px; font-size: 10px; color: #b8b8b8; font-family: 'Courier New', monospace; font-variant-numeric: tabular-nums; margin-top: 2px; }
  .sub-modes { display: flex; gap: 3px; }
  .lc-xs {
    border: 1px solid rgba(255, 255, 255, 0.22);
    border-radius: 4px;
    padding: 1px 5px;
    background: rgba(255, 255, 255, 0.08);
    color: #dcdcdc;
    font: 600 9px 'Segoe UI', Arial, sans-serif;
    letter-spacing: 0.4px;
    cursor: pointer;
  }
  .lc-xs:hover:not(:disabled) { background: rgba(255, 255, 255, 0.24); color: #fff; }
  .lc-xs.on { background: rgba(153, 204, 255, 0.3); border-color: rgba(153, 204, 255, 0.8); color: #fff; }
  .lc-xs:disabled { opacity: 0.35; cursor: default; }
  .eps-box { border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 6px; background: rgba(255, 255, 255, 0.04); padding: 5px 7px; margin-bottom: 5px; }
  .eps-box .hd { font: 600 10px 'Segoe UI', Arial, sans-serif; letter-spacing: 0.9px; color: #ffd584; margin-bottom: 3px; }
  .pbar-row { margin-bottom: 6px; font-size: 11px; }
  .pbar-top { display: flex; justify-content: space-between; gap: 6px; margin-bottom: 2px; font-variant-numeric: tabular-nums; }
  .pbar-top span { color: #b8b8b8; }
  .pbar-top b { color: #b6d9f8; font-weight: 500; font-family: 'Courier New', monospace; }
  .btns { display: flex; gap: 5px; flex-wrap: wrap; margin-top: 6px; align-items: center; }
  .lc {
    border: 1px solid rgba(255, 255, 255, 0.28);
    border-radius: 6px;
    padding: 4px 10px;
    background: rgba(255, 255, 255, 0.14);
    color: #ffffff;
    font: 600 10px 'Segoe UI', Arial, sans-serif;
    letter-spacing: 0.8px;
    cursor: pointer;
  }
  .lc:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.28);
    border-color: rgba(255, 255, 255, 0.72);
  }
  .lc:disabled { opacity: 0.48; cursor: default; }
  .lc.red { background: rgba(184, 80, 80, 0.36); border-color: rgba(255, 130, 130, 0.6); }
  .lc.red:hover:not(:disabled) { background: rgba(210, 80, 80, 0.55); }
  .code {
    width: 100%;
    margin-top: 6px;
    background: rgba(0, 0, 0, 0.4);
    border: 1px solid rgba(255, 255, 255, 0.28);
    color: #ffd584;
    border-radius: 6px;
    padding: 4px 7px;
    font: 12px 'Courier New', monospace;
    text-transform: uppercase;
    user-select: text;
  }
  .msg { margin-top: 5px; color: #ffd584; font-size: 11px; min-height: 14px; }
  .msg.bad { color: #ff8e8e; }
  .tcanvas { width: 100%; height: 100%; display: block; background: rgba(8, 10, 12, 0.7); border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 6px; }
  .cwrap { position: relative; min-height: 0; }
  .slide { display: grid; grid-template-columns: 1fr auto; gap: 0 6px; margin-bottom: 5px; font-size: 10.5px; }
  .slide input { grid-column: 1/3; width: 100%; height: 14px; margin: 1px 0 0; accent-color: #eec331; cursor: pointer; }
  .slide b { color: #fff; font-weight: normal; font-variant-numeric: tabular-nums; font-family: 'Courier New', monospace; }
  .rep { display: grid; grid-template-columns: 1fr 70px 48px; gap: 6px; align-items: center; min-height: 22px; border-bottom: 1px solid rgba(255,255,255,0.12); padding: 0 4px; border-radius: 4px; }
  .rep.hd { color: #ffd584; font-weight: 600; font-size: 10.5px; letter-spacing: 0.8px; }
  .rep[data-sys] { cursor: pointer; }
  .rep[data-sys]:hover { background: rgba(255, 255, 255, 0.14); }
  .prog { height: 10px; background: rgba(255,255,255,0.14); border-radius: 5px; overflow: hidden; margin: 8px 0; }
  .prog i { display: block; height: 100%; background: #eec331; width: 0; }
`;

export function createEngineeringConsole({ getStore, onReport } = {}) {
  let root = null;
  let board = null;
  let stage = null;
  let sensorEl = null;
  let engineCanvas = null;
  let engineTag = null;
  let visible = false;
  let boardScale = 1;
  let rafId = null;
  let diagTimer = null;
  let lastFrame = performance.now();
  let readTimer = 0;
  let listScroll = 0;
  const partEls = {};
  const PH = { warp: 0, impulse: 0, qtd: 0 };

  let tune = loadDriveTuning();

  const saveTune = () => {
    tune = saveDriveTuning(tune);
  };

  const SYSTEM_CATALOG = new Map(getInstalledSystemDefinitions().map(d => [d.id, d]));

  let isSliding = false;
  let renderedDetailSig = '';
  let renderedListSig = '';
  let hadActiveRepairs = false;
  const pendingPowerRequests = new Map();
  let cleanupSlideListeners = null;

  const state = {
    selected: 'warp',
    sel: 'warp',
    tab: 'status',
    qtdPreviewUnlocked: false,
    diag: { running: false, idx: 0, report: null, scanned: new Set() },
    msg: '',
    msgBad: false,
    codeMsg: '',
    codeBad: false
  };

  const sysById = id => SYS_DEF.find(s => s.id === id) || SYS_DEF[0];

  function storeSnapshot() {
    try {
      return getStore?.()?.getState?.() ?? null;
    } catch {
      return null;
    }
  }

  function conditionOf(sys, snap) {
    const installed = snap?.shipSystems?.installed;
    if (!installed) return 100;
    const vals = sys.storeIDs
      .map(id => installed[id]?.condition)
      .filter(v => typeof v === 'number' && Number.isFinite(v));
    if (!vals.length) return 100;
    return Math.floor(vals.reduce((a, b) => a + b, 0) / vals.length);
  }

  function isOnline(sys, snap) {
    if (sys.id === 'qtd') return state.qtdPreviewUnlocked;
    const installed = snap?.shipSystems?.installed;
    if (!installed) return sys.id === 'eps' || sys.id === 'life' || sys.id === 'hull' || sys.id === 'comp';
    return sys.storeIDs.some(id => installed[id]?.mode === 'active');
  }

  function powerOf(id, snap) {
    const sys = sysById(id);
    if (id === 'qtd') return state.qtdPreviewUnlocked ? conditionOf(sys, snap) : 0;
    if (!isOnline(sys, snap)) return 0;
    return conditionOf(sys, snap);
  }

  function statusOf(sys, snap) {
    if (sys.id === 'qtd') {
      return state.qtdPreviewUnlocked
        ? { t: 'CODE RELEASED (PREVIEW)', c: '#ffd584' }
        : { t: 'LOCKED OUT', c: '#ff8a8a' };
    }
    const h = conditionOf(sys, snap);
    const on = isOnline(sys, snap);
    if (sys.drive && !on) return { t: 'OFFLINE', c: '#a6a6a6' };
    if (!on) return { t: 'STANDBY / OFF', c: '#a6a6a6' };
    if (h >= 90) return { t: 'OPERATIONAL', c: '#99ccff' };
    if (h >= 60) return { t: 'DEGRADED', c: '#ffcc66' };
    if (h >= 30) return { t: 'DAMAGED', c: '#ff9966' };
    if (h > 0) return { t: 'CRITICAL', c: '#ff5555' };
    return { t: 'INOPERABLE', c: '#8a8a8a' };
  }

  const hcol = h =>
    h >= 90 ? '#99ccff' : h >= 60 ? '#ffcc66' : h >= 30 ? '#ff9966' : '#ff5555';
  const bar = (h, attr = '') =>
    `<div class="bar"><i ${attr} style="width:${h}%;background:${hcol(h)}"></i></div>`;

  function repairMaterialsText(snap) {
    const sub = snap?.cargo?.items?.repairMaterial?.amount;
    if (typeof sub !== 'number') return '—';
    return (sub / 1000).toFixed(3) + ' UNITS';
  }

  function fuelHeaderText(snap) {
    const ss = snap?.shipSystems;
    if (!ss) return `MATS ${repairMaterialsText(snap)}`;
    const amCap = (ss.balance?.totalFuelCapacity || 1000) * 0.25;
    const d2Cap = (ss.balance?.totalFuelCapacity || 1000) * 0.75;
    const amPct = Math.round(((ss.resources?.antimatter ?? 0) / amCap) * 100);
    const d2Pct = Math.round(((ss.resources?.deuterium ?? 0) / d2Cap) * 100);
    return `AM ${amPct}% · D2 ${d2Pct}% · MATS ${repairMaterialsText(snap)}`;
  }

  function applySavedPowerRequest(store, systemID) {
    const nom = Number(SYSTEM_CATALOG.get(systemID)?.nominalPower || 0);
    let targetAmt = nom;
    if (pendingPowerRequests.has(systemID)) {
      targetAmt = Math.max(nom, Number(pendingPowerRequests.get(systemID) ?? nom));
    } else if (systemID === 'emergency-warp-drive' || systemID === 'impulse') {
      const boost = systemID === 'impulse' ? (tune.impulse?.boost ?? 1) : (tune.warp?.boost ?? 1);
      targetAmt = Math.max(nom, Math.round(nom * boost * 2) / 2);
    }
    if (targetAmt > 0) {
      store.dispatch({
        type: 'ship.setPowerRequest',
        payload: { systemID, amount: targetAmt }
      });
    }
  }

  function setSingleSubsystemMode(systemID, mode) {
    const store = getStore?.();
    if (!store) return;
    const res = store.dispatch({
      type: 'ship.setSystemMode',
      payload: { systemID, mode }
    });
    if (res?.ok === false) {
      CONSOLE_SFX.deny();
      state.msg = res.message || `Could not set ${systemID} to ${mode}.`;
      state.msgBad = true;
    } else {
      if (mode === 'active') applySavedPowerRequest(store, systemID);
      if (systemID === 'transporters' && mode === 'active') CONSOLE_SFX.transporter();
      else CONSOLE_SFX.select();
      state.msg = `${SYSTEM_CATALOG.get(systemID)?.name || systemID}: ${mode.toUpperCase()}.`;
      state.msgBad = false;
    }
    renderedDetailSig = '';
    renderSensor();
  }

  function setSubsystemPowerRequest(systemID, amount) {
    const store = getStore?.();
    if (!store) return;
    const res = store.dispatch({
      type: 'ship.setPowerRequest',
      payload: { systemID, amount }
    });
    if (res?.ok === false) {
      CONSOLE_SFX.deny();
      state.msg = res.message || `Power request rejected for ${systemID}.`;
      state.msgBad = true;
    } else {
      pendingPowerRequests.set(systemID, amount);
      state.msg = '';
      state.msgBad = false;
    }
  }

  function subsHTML(sys, snap) {
    const installed = snap?.shipSystems?.installed;
    return sys.subs
      .map(([label, storeId]) => {
        const entry = installed?.[storeId];
        const def = SYSTEM_CATALOG.get(storeId);
        const h = Math.floor(entry?.condition ?? 100);
        const mode = entry?.mode || 'off';
        const locked = Boolean(def?.locked);
        const deliv = Number(entry?.deliveredPower ?? 0).toFixed(1);
        const req = Number(entry?.requestedPower ?? 0).toFixed(1);
        const modeBtns = locked
          ? `<span class="lc-xs">LOCKED</span>`
          : ['active', 'standby', 'off'].map(m => {
              const short = m === 'active' ? 'ON' : m === 'standby' ? 'STBY' : 'OFF';
              return `<button type="button" class="lc-xs ${mode === m ? 'on' : ''}" data-sub-id="${storeId}" data-sub-mode="${m}" ${m === 'active' && h <= 0 ? 'disabled' : ''}>${short}</button>`;
            }).join('');
        return (
          `<div class="sub-card" data-sub-card="${storeId}">` +
          `<div class="sub"><div class="n" title="${label} (${mode.toUpperCase()})">${label}</div>${bar(h, `data-sub-bar="${storeId}"`)}<div class="pct" data-sub-pct="${storeId}" style="color:${hcol(h)}">${h}%</div></div>` +
          `<div class="sub-meta"><span data-sub-pwr="${storeId}">${deliv}/${req} EU/s</span><div class="sub-modes">${modeBtns}</div></div>` +
          `</div>`
        );
      })
      .join('');
  }

  function toggleSystemOnline(sys) {
    const store = getStore?.();
    const snap = storeSnapshot();
    if (!store || !snap) {
      state.msg = 'Ship store not connected yet.';
      state.msgBad = true;
      renderSensor();
      return;
    }

    if (sys.id === 'qtd') return;

    const currentlyOnline = isOnline(sys, snap);
    const nextMode = currentlyOnline ? 'off' : 'active';
    let anyFailed = false;
    let lastErr = '';

    for (const systemID of sys.toggleIDs) {
      const res = store.dispatch({
        type: 'ship.setSystemMode',
        payload: { systemID, mode: nextMode }
      });
      if (res?.ok === false) {
        anyFailed = true;
        lastErr = res.message || 'Rejected';
      } else if (nextMode === 'active') {
        applySavedPowerRequest(store, systemID);
      }
    }

    if (anyFailed) {
      CONSOLE_SFX.deny();
      state.msg = lastErr || 'Could not update all subsystems.';
      state.msgBad = true;
    } else {
      if (sys.id === 'trans' && nextMode === 'active') CONSOLE_SFX.transporter();
      else CONSOLE_SFX.select();
      state.msg = `${sys.name} set to ${nextMode.toUpperCase()}.`;
      state.msgBad = false;
    }
    renderedDetailSig = '';
    renderSensor();
  }

  function tryCode() {
    const el = root.getElementById('codeIn');
    const v = String(el?.value || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (v === SHIP_SPEC.commandCode) {
      state.qtdPreviewUnlocked = true;
      state.codeBad = false;
      state.codeMsg =
        'COMMAND CODE ACCEPTED (PREVIEW). Live QTD jump execution remains NON-FUNCTIONAL in galaxy flight.';
      CONSOLE_SFX.scanDone();
    } else {
      state.codeBad = true;
      state.codeMsg = 'ACCESS DENIED.';
      CONSOLE_SFX.deny();
    }
    renderSensor();
    refreshButtons();
  }

  function lockQTD() {
    state.qtdPreviewUnlocked = false;
    state.codeBad = false;
    state.codeMsg = 'Quantum Trajectory Drive lockout re-engaged.';
    CONSOLE_SFX.click();
    renderSensor();
    refreshButtons();
  }

  function buildReport(snap) {
    const rows = SYS_DEF.filter(s => conditionOf(s, snap) < 100).map(s => {
      const h = conditionOf(s, snap);
      return {
        s,
        h,
        worst: s.subs[0][0]
      };
    });
    rows.sort((a, b) => a.h - b.h);
    return {
      rows,
      ok: SYS_DEF.length - rows.length,
      count: SYS_DEF.length
    };
  }

  function runDiagnostic() {
    if (state.diag.running) return;
    CONSOLE_SFX.scanStart();
    state.diag = { running: true, idx: 0, report: null, scanned: new Set() };
    state.msg = '';
    partEls.diag?.classList.add('busy');
    renderSensor();

    diagTimer = setInterval(() => {
      const s = SYS_DEF[state.diag.idx];
      if (s) state.diag.scanned.add(s.id);
      state.diag.idx += 1;
      CONSOLE_SFX.scanTick();
      if (state.diag.idx >= SYS_DEF.length) {
        clearInterval(diagTimer);
        diagTimer = null;
        state.diag.running = false;
        state.diag.report = buildReport(storeSnapshot());
        state.tab = 'report';
        partEls.diag?.classList.remove('busy');
        CONSOLE_SFX.scanDone();
      }
      if (visible) renderSensor();
    }, 110);
  }

  function activeJobsFor(sys, snap) {
    const jobs = Object.values(snap?.shipSystems?.repairJobs || {});
    return jobs.filter(j => sys.storeIDs.includes(j.systemID) && j.status !== 'completed');
  }

  function repairStatusSummary(sys, snap) {
    const active = activeJobsFor(sys, snap);
    if (!active.length) return 'IDLE';
    return active
      .map(j => {
        const who = findAssigneeForJob(j.assignmentID);
        return `${who?.crewName || 'Tech'} (${j.status.toUpperCase()})`;
      })
      .join(', ');
  }

  function dispatchRepairForSystem(sys) {
    const snap = storeSnapshot();
    if (!snap?.shipSystems) {
      state.msg = 'Ship systems store not connected yet.';
      state.msgBad = true;
      renderSensor();
      return;
    }
    if (sys.id === 'qtd') {
      CONSOLE_SFX.deny();
      state.msg = 'QTD repair requires ancient Andromeda technology.';
      state.msgBad = true;
      renderSensor();
      return;
    }

    const installed = snap.shipSystems.installed;
    const damagedIds = sys.storeIDs.filter(id => (installed[id]?.condition ?? 100) < 100);
    if (!damagedIds.length) {
      CONSOLE_SFX.blip();
      state.msg = `${sys.name} is at 100% — no repair required.`;
      state.msgBad = false;
      renderSensor();
      return;
    }

    const existingJobs = Object.values(snap.shipSystems.repairJobs || {}).filter(
      j => j.status !== 'completed'
    );
    let started = 0;
    let lastMsg = '';
    for (const storeId of damagedIds) {
      if (existingJobs.some(j => j.systemID === storeId)) {
        lastMsg = `${storeId} already has an active repair team.`;
        continue;
      }
      const assignRes = assignBestRepairCrew(storeId);
      if (!assignRes.ok) {
        lastMsg = assignRes.message;
        break;
      }
      const res = startSystemRepair({
        systemID: storeId,
        assignmentID: assignRes.assignmentID
      });
      if (res?.ok) {
        started += 1;
        const cost = getRepairMaterialCost(assignRes.skillLevel);
        lastMsg = `${assignRes.crewMember.name} (Lvl ${assignRes.skillLevel}) repairing ${storeId} (-${cost.materialUnits.toFixed(3)} mats).`;
        onReport?.(`Repair started on ${storeId} by ${assignRes.crewMember.name}.`, { source: 'Engineering' });
      } else {
        clearCrewAssignment(assignRes.crewMember.id);
        lastMsg = res?.message || 'Could not dispatch repair team.';
      }
    }

    if (started > 0) {
      CONSOLE_SFX.select();
      state.msg = lastMsg;
      state.msgBad = false;
    } else {
      CONSOLE_SFX.deny();
      state.msg = lastMsg || 'No repair teams dispatched.';
      state.msgBad = true;
    }
    if (state.diag.report) state.diag.report = buildReport(storeSnapshot());
    renderedDetailSig = '';
    renderSensor();
  }

  function dispatchRepairAll() {
    const snap = storeSnapshot();
    if (!snap?.shipSystems) return;
    const damaged = SYS_DEF.filter(s => s.id !== 'qtd' && conditionOf(s, snap) < 100);
    if (!damaged.length) {
      CONSOLE_SFX.blip();
      state.msg = 'All ship systems are at 100%.';
      state.msgBad = false;
      renderedDetailSig = '';
      renderSensor();
      return;
    }
    let startedCount = 0;
    let lastError = '';
    for (const sys of damaged) {
      const installed = snap.shipSystems.installed;
      const existingJobs = Object.values(snap.shipSystems.repairJobs || {}).filter(j => j.status !== 'completed');
      for (const storeId of sys.storeIDs) {
        if ((installed[storeId]?.condition ?? 100) >= 100) continue;
        if (existingJobs.some(j => j.systemID === storeId)) continue;
        const assignRes = assignBestRepairCrew(storeId);
        if (!assignRes.ok) {
          lastError = assignRes.message;
          break;
        }
        const res = startSystemRepair({ systemID: storeId, assignmentID: assignRes.assignmentID });
        if (res?.ok) {
          startedCount += 1;
          existingJobs.push({ systemID: storeId, status: 'active' });
        } else {
          clearCrewAssignment(assignRes.crewMember.id);
          lastError = res?.message || 'Repair rejected.';
        }
      }
    }
    if (startedCount > 0) {
      CONSOLE_SFX.select();
      state.msg = `Dispatched ${startedCount} crew repair team${startedCount === 1 ? '' : 's'}.`;
      state.msgBad = false;
      onReport?.(`Engineering dispatched ${startedCount} repair teams.`, { source: 'Engineering' });
    } else {
      CONSOLE_SFX.deny();
      state.msg = lastError || 'Could not dispatch repair teams.';
      state.msgBad = true;
    }
    if (state.diag.report) state.diag.report = buildReport(storeSnapshot());
    renderedDetailSig = '';
    renderSensor();
  }

  function runFaultDrill(sys) {
    if (sys.id === 'qtd') return;
    const targetId = sys.storeIDs[0];
    if (!targetId) return;
    const res = applyIncomingDamage({
      impactID: `drill-${targetId}-${Date.now()}`,
      amount: 8,
      systemID: targetId,
      bypassShields: true,
      internalOnly: true
    });
    if (res?.ok) {
      CONSOLE_SFX.blip();
      state.msg = `Stress drill: 8% internal fault applied to ${targetId}. Click REPAIR to dispatch crew.`;
      state.msgBad = false;
      onReport?.(`Engineering stress drill applied to ${targetId}.`, { source: 'Engineering' });
    } else {
      CONSOLE_SFX.deny();
      state.msg = res?.message || 'Drill failed.';
      state.msgBad = true;
    }
    if (state.diag.report) state.diag.report = buildReport(storeSnapshot());
    renderedDetailSig = '';
    renderSensor();
  }

  function driveInfo(sys, snap) {
    const h = conditionOf(sys, snap);
    const st = statusOf(sys, snap);
    const pwr = powerOf(sys.id, snap);

    const boostPct = Math.round((tune[sys.id]?.boost ?? 1) * 100);
    let rows =
      `<div class="kv"><span>STATUS</span><b data-det-status style="color:${st.c}">${st.t}</b></div>` +
      `<div class="kv"><span>POWER OUTPUT</span><b data-det-pwr>${pwr}%</b></div>` +
      `<div class="kv"><span>DRIVE BOOST</span><b data-det-boost>${boostPct}%</b></div>`;

    if (sys.id === 'warp') {
      const maxW = pwr ? (SHIP_SPEC.minWarp + (SHIP_SPEC.maxWarp - SHIP_SPEC.minWarp) * (pwr / 100)).toFixed(2) : '--';
      rows += `<div class="kv"><span>MAX WARP</span><b data-det-maxw>${maxW}${pwr && boostPct !== 100 ? ` (${boostPct}%)` : ''}</b></div>`;
    } else if (sys.id === 'impulse') {
      rows += `<div class="kv"><span>MAX IMPULSE</span><b data-det-maxi>${pwr ? Math.round((pwr * boostPct) / 100) : 0}%</b></div>`;
    } else if (sys.id === 'qtd') {
      rows +=
        `<div class="kv"><span>JUMP RANGE</span><b>${state.qtdPreviewUnlocked ? Math.round((SHIP_SPEC.qtdRangeLY * h) / 100) + ' LY' : '--'}</b></div>` +
        `<div class="kv"><span>CAPTAIN LOCKOUT</span><b>${state.qtdPreviewUnlocked ? 'RELEASED' : 'ENGAGED'}</b></div>` +
        `<div class="kv"><span>FLIGHT JUMP</span><b><span class="nf-badge">NON-FUNCTIONAL</span></b></div>`;
    }
    rows += `<div class="kv"><span>DAMAGE</span><b data-det-dmg>${100 - h}%</b></div>`;
    if (sys.id !== 'qtd') {
      rows += `<div class="kv"><span>CREW REPAIR</span><b data-det-repair>${repairStatusSummary(sys, snap)}</b></div>`;
    }

    let btns = '';
    if (sys.id === 'qtd' && !state.qtdPreviewUnlocked) {
      btns =
        `<input id="codeIn" class="code" placeholder="CODE: ALPHA8978" maxlength="16" autocomplete="off">` +
        `<div class="btns"><button class="lc" data-act="code">ENTER CODE</button></div>`;
    } else {
      const on = isOnline(sys, snap);
      btns = `<div class="btns">`;
      if (sys.id === 'qtd') {
        btns += `<button class="lc red" data-act="lock">LOCK OUT</button></div>`;
      } else {
        btns += `<button class="lc ${on ? 'red' : ''}" data-act="toggle">${on ? 'TAKE OFFLINE' : 'BRING ONLINE'}</button>`;
        btns += `<button class="lc" data-act="repair">REPAIR</button>`;
        btns += `<button class="lc" data-act="drill">FAULT DRILL</button></div>`;
      }
    }
    return (
      rows +
      btns +
      `<div class="msg ${sys.id === 'qtd' ? (state.codeBad ? 'bad' : '') : state.msgBad ? 'bad' : ''}">${sys.id === 'qtd' ? state.codeMsg : state.msg}</div>`
    );
  }

  function epsControlsHTML(sys, snap) {
    const installed = snap?.shipSystems?.installed || {};
    const items = sys.subs.map(([label, storeId]) => {
      const def = SYSTEM_CATALOG.get(storeId);
      const entry = installed[storeId];
      if (!def || def.locked) {
        return `<div class="eps-box"><div class="hd">${label.toUpperCase()}</div><div class="kv"><span>EPS CONTROL</span><b style="color:#ff8a8a">LOCKED OUT</b></div></div>`;
      }
      const nom = Number(def.nominalPower || 0);
      const mode = entry?.mode || 'off';
      if (nom <= 0) {
        const cond = Math.floor(entry?.condition ?? 100);
        return (
          `<div class="eps-box" data-eps-box="${storeId}">` +
          `<div class="hd">${label.toUpperCase()} · ${mode.toUpperCase()}</div>` +
          `<div class="kv"><span>CORE OUTPUT</span><b>${mode === 'active' ? 'SUPPLYING EPS GRID' : 'OFFLINE'} (${cond}%)</b></div>` +
          `<div class="btns" style="margin-top:3px">` +
          `<button type="button" class="lc-xs ${mode === 'active' ? 'on' : ''}" data-sub-id="${storeId}" data-sub-mode="active" ${cond <= 0 ? 'disabled' : ''}>ON</button>` +
          `<button type="button" class="lc-xs ${mode === 'off' ? 'on' : ''}" data-sub-id="${storeId}" data-sub-mode="off">OFF</button>` +
          `</div></div>`
        );
      }
      const maxP = Math.max(10, nom * 4);
      const req = Number(entry?.requestedPower ?? 0);
      const deliv = Number(entry?.deliveredPower ?? 0);
      const minAllowed = mode === 'active' ? nom : 0;
      const clampedReq = Math.max(minAllowed, Math.min(maxP, req));
      return (
        `<div class="eps-box" data-eps-box="${storeId}">` +
        `<div class="hd">${label.toUpperCase()} · ${mode.toUpperCase()}</div>` +
        `<div class="slide"><span>EPS REQUEST (MIN ${minAllowed})</span><b data-eps-val="${storeId}">${req.toFixed(1)} EU/s</b>` +
        `<input type="range" data-eps-req="${storeId}" min="${minAllowed}" max="${maxP}" step="0.5" value="${clampedReq}"></div>` +
        `<div class="kv"><span>DELIVERED POWER</span><b data-eps-deliv="${storeId}">${deliv.toFixed(1)} EU/s</b></div>` +
        `<div class="btns" style="margin-top:3px"><button type="button" class="lc-xs" data-eps-nom="${storeId}" data-nom-val="${nom}">SET NOMINAL (${nom})</button></div>` +
        `</div>`
      );
    }).join('');
    return items || '<div class="kv"><span>EPS</span><b>NO SUBSYSTEMS</b></div>';
  }

  function powerTelemetryHTML(snap) {
    const ss = snap?.shipSystems;
    if (!ss) {
      return '<div class="cols power"><div class="col"><div class="kv"><span>STORE</span><b>WAITING FOR STARTUP</b></div></div></div>';
    }
    const b = ss.balance || {};
    const r = ss.resources || {};
    const e = ss.energy || {};
    const p = ss.power || {};
    const g = ss.generationStatus || {};
    const amCap = (b.totalFuelCapacity || 1000) * 0.25;
    const d2Cap = (b.totalFuelCapacity || 1000) * 0.75;
    const resCap = e.capacity || 850;
    const emgCap = e.emergencyCapacity || 150;

    const meter = (id, label, val, cap, color, unit) => {
      const pct = cap > 0 ? Math.max(0, Math.min(100, (val / cap) * 100)) : 0;
      return (
        `<div class="pbar-row">` +
        `<div class="pbar-top"><span>${label}</span><b data-pwr-txt="${id}">${Number(val || 0).toFixed(1)} / ${Number(cap || 0).toFixed(0)} ${unit} (${Math.round(pct)}%)</b></div>` +
        `<div class="bar"><i data-pwr-bar="${id}" style="width:${pct}%;background:${color}"></i></div>` +
        `</div>`
      );
    };

    const leftCol =
      `<div class="eps-box"><div class="hd">REACTOR FUEL STORAGE</div>` +
      meter('am', 'ANTIMATTER (25% CAP)', r.antimatter, amCap, '#99ccff', 'U') +
      meter('d2', 'DEUTERIUM (75% CAP)', r.deuterium, d2Cap, '#ffd584', 'U') +
      `</div>` +
      `<div class="eps-box"><div class="hd">ENERGY STORAGE</div>` +
      meter('eps-res', 'EPS OPERATING RESERVE', e.reserve, resCap, '#99ccff', 'EU') +
      meter('emg-res', 'EMERGENCY MAIN BATTERY', e.emergency, emgCap, '#ffcc66', 'EU') +
      `</div>`;

    const genToggleRow = (label, id, dataGenKey, statusText) => {
      const m = ss.installed?.[id]?.mode || 'off';
      const cond = ss.installed?.[id]?.condition ?? 100;
      return (
        `<div class="kv" style="align-items:center">` +
        `<span>${label}</span>` +
        `<span style="display:flex;align-items:center;gap:5px">` +
        `<b data-pwr-gen="${dataGenKey}">${statusText}</b>` +
        `<button type="button" class="lc-xs ${m === 'active' ? 'on' : ''}" data-sub-id="${id}" data-sub-mode="active" ${cond <= 0 ? 'disabled' : ''}>ON</button>` +
        `<button type="button" class="lc-xs ${m === 'off' ? 'on' : ''}" data-sub-id="${id}" data-sub-mode="off">OFF</button>` +
        `</span></div>`
      );
    };

    const rightCol =
      `<div class="eps-box"><div class="hd">CURRENT POWER FLOW</div>` +
      `<div class="kv"><span>GENERATION</span><b data-pwr-flow="gen">${Number(p.generated || 0).toFixed(2)} EU/s</b></div>` +
      `<div class="kv"><span>EQUIPMENT DELIVERY</span><b data-pwr-flow="del">${Number(p.delivered || 0).toFixed(2)} EU/s</b></div>` +
      `<div class="kv"><span>STORAGE DISCHARGE</span><b data-pwr-flow="dis">${Number(p.discharged || 0).toFixed(2)} EU/s</b></div>` +
      `<div class="kv"><span>UNMET DEMAND</span><b data-pwr-flow="unmet" style="color:${(p.unmet || 0) > 0.01 ? '#ff8e8e' : '#99ccff'}">${Number(p.unmet || 0).toFixed(2)} EU/s</b></div>` +
      `</div>` +
      `<div class="eps-box"><div class="hd">GENERATORS &amp; GRID STATUS</div>` +
      genToggleRow('EMERGENCY BACKUP WARP CORE', 'warp-core', 'main', String(g.main || 'off').toUpperCase()) +
      genToggleRow('AUX FUSION GENERATOR', 'aux-fusion', 'aux', String(g.auxiliary || 'off').toUpperCase()) +
      genToggleRow('EPS DISTRIBUTION', 'eps', 'eps', String(ss.installed?.eps?.mode || 'off').toUpperCase()) +
      `<div class="kv"><span>REPAIR MATERIALS</span><b data-pwr-gen="mats">${repairMaterialsText(snap)}</b></div>` +
      `</div>`;

    return `<div class="cols power"><div class="col">${leftCol}</div><div class="col">${rightCol}</div></div>`;
  }

  function detailHTML(snap) {
    const sys = sysById(state.sel);
    const isD = Boolean(sys.drive);
    const st = statusOf(sys, snap);

    if (state.diag.running) {
      const current = SYS_DEF[Math.min(state.diag.idx, SYS_DEF.length - 1)];
      const pct = Math.round((state.diag.idx / SYS_DEF.length) * 100);
      return (
        `<div class="tabs"><div class="sys">DIAGNOSTIC IN PROGRESS</div></div>` +
        `<div style="padding:14px">SCANNING: <b style="color:#ffd584">${current.name.toUpperCase()}</b>` +
        `<div class="prog"><i style="width:${pct}%"></i></div>` +
        `${state.diag.idx} / ${SYS_DEF.length} SYSTEMS POLLED</div>`
      );
    }

    const canTune = isD || sys.id !== 'qtd';
    const tabs =
      `<div class="tabs">` +
      `<div class="tab ${state.tab === 'status' ? 'on' : ''}" data-tab="status">STATUS</div>` +
      (canTune ? `<div class="tab ${state.tab === 'tune' ? 'on' : ''}" data-tab="tune">${isD ? 'TUNING & EPS' : 'EPS POWER'}</div>` : '') +
      `<div class="tab ${state.tab === 'power' ? 'on' : ''}" data-tab="power">REACTOR / GRID</div>` +
      (state.diag.report ? `<div class="tab ${state.tab === 'report' ? 'on' : ''}" data-tab="report">REPORT</div>` : '') +
      `<div class="sys">${sys.name.toUpperCase()} · <span style="color:${st.c}">${st.t}</span></div>` +
      `</div>`;

    if (state.tab === 'report' && state.diag.report) {
      const r = buildReport(snap);
      state.diag.report = r;
      let h =
        `<div class="tabs">` +
        `<div class="tab" data-tab="status">STATUS</div>` +
        (canTune ? `<div class="tab" data-tab="tune">${isD ? 'TUNING & EPS' : 'EPS POWER'}</div>` : '') +
        `<div class="tab" data-tab="power">REACTOR / GRID</div>` +
        `<div class="tab on" data-tab="report">REPORT</div>` +
        `<div class="sys">${r.ok}/${r.count} OPERATIONAL</div></div><div class="col" style="flex:1">`;
      if (!r.rows.length) {
        h += `<div style="padding:10px;color:#99ccff">ALL SYSTEMS OPERATIONAL. NO REPAIRS REQUIRED.</div>`;
      } else {
        h += `<div class="rep hd"><div>DAMAGED SYSTEM (CLICK TO INSPECT)</div><div>CONDITION</div><div>PCT</div></div>`;
        h += r.rows
          .map(
            x =>
              `<div class="rep" data-sys="${x.s.id}"><div>${x.s.name}</div>${bar(x.h)}<div class="pct" style="color:${hcol(x.h)}">${x.h}%</div></div>`
          )
          .join('');
        h +=
          `<div class="btns"><button class="lc" data-act="repairall">REPAIR ALL</button>` +
          `<span style="color:#aaa;font-size:11px">AVAILABLE: ${repairMaterialsText(snap)}</span></div>`;
      }
      return h + `<div class="msg ${state.msgBad ? 'bad' : ''}">${state.msg}</div></div>`;
    }

    if (state.tab === 'power') {
      return tabs + powerTelemetryHTML(snap);
    }

    const canvasBox = `<div class="cwrap"><canvas class="tcanvas" id="miniCore"></canvas></div>`;

    if (isD && state.tab === 'tune') {
      const all = SLIDERS.map(
        ([k, l, mn, mx, st2, f]) =>
          `<div class="slide"><span>${l}</span><b data-val="${k}">${f(tune[sys.id][k])}</b>` +
          `<input type="range" data-tune="${k}" min="${mn}" max="${mx}" step="${st2}" value="${tune[sys.id][k]}"></div>`
      );
      const boostPct = Math.round((tune[sys.id].boost ?? 1) * 100);
      const boostDelta = boostPct - 100;
      const boostNote = sys.id === 'warp'
        ? 'SCALES WARP BOOST THRUST &amp; DRAW'
        : sys.id === 'impulse'
          ? 'SCALES SUBLIGHT THRUST &amp; DRAW'
          : 'QTD CORE PREVIEW PULSE (LOCKED)';
      const boostBox =
        `<div class="eps-box">` +
        `<div class="hd">DRIVE BOOST TUNING</div>` +
        `<div class="slide"><span>BOOST OUTPUT</span><b data-boost-val="${sys.id}">${boostPct}% (${boostDelta >= 0 ? '+' : ''}${boostDelta}%)</b>` +
        `<input type="range" data-boost="${sys.id}" min="50" max="150" step="5" value="${boostPct}"></div>` +
        `<div class="sub-meta"><span>${boostNote}</span><button type="button" class="lc-xs" data-act="resetboost">100%</button></div>` +
        `</div>`;
      return (
        tabs +
        `<div class="cols tune">` +
        `<div class="col"><div class="eps-box"><div class="hd">CORE VISUAL TUNING</div><div class="tune-grid">${all.join('')}</div>` +
        `<div class="btns" style="margin-top:4px"><button type="button" class="lc-xs" data-act="resettune">RESET VISUAL</button><button type="button" class="lc-xs" data-act="resetalltune">RESET ALL</button></div></div></div>` +
        `<div class="col">${boostBox}${epsControlsHTML(sys, snap)}</div>` +
        `${canvasBox}</div>`
      );
    }

    if (!isD && state.tab === 'tune') {
      return (
        tabs +
        `<div class="cols plain"><div class="col">${epsControlsHTML(sys, snap)}<div class="msg ${state.msgBad ? 'bad' : ''}">${state.msg}</div></div>` +
        `<div class="col">${subsHTML(sys, snap)}</div></div>`
      );
    }

    if (isD) {
      return (
        tabs +
        `<div class="cols drive"><div class="col">${driveInfo(sys, snap)}</div><div class="col">${subsHTML(sys, snap)}</div>${canvasBox}</div>`
      );
    }

    const h = conditionOf(sys, snap);
    const on = isOnline(sys, snap);
    return (
      tabs +
      `<div class="cols plain"><div class="col">` +
      `<div class="kv"><span>STATUS</span><b data-det-status style="color:${st.c}">${st.t}</b></div>` +
      `<div class="kv"><span>CONDITION</span><b data-det-cond style="color:${hcol(h)}">${h}%</b></div>` +
      `<div class="kv"><span>CREW REPAIR</span><b data-det-repair>${repairStatusSummary(sys, snap)}</b></div>` +
      `<div style="margin:6px 0;color:#bdbdbd;font-size:11px">${sys.desc}</div>` +
      `<div class="btns">` +
      `<button class="lc ${on ? 'red' : ''}" data-act="toggle">${on ? 'TAKE OFFLINE' : 'BRING ONLINE'}</button>` +
      (sys.id === 'trans' ? `<button class="lc" data-act="transporter">ENERGIZE BEAM</button>` : '') +
      `<button class="lc" data-act="repair">REPAIR</button>` +
      `<button class="lc" data-act="drill">FAULT DRILL</button>` +
      `</div>` +
      `<div class="msg ${state.msgBad ? 'bad' : ''}">${state.msg}</div>` +
      `</div><div class="col">${subsHTML(sys, snap)}</div></div>`
    );
  }

  function listHTML(snap) {
    let h = '';
    GROUPS.forEach((g, gi) => {
      h += `<div class="grp">${g}</div>`;
      SYS_DEF.filter(s => s.group === gi).forEach(s => {
        const hh = conditionOf(s, snap);
        const st = statusOf(s, snap);
        const col = st.c === '#99ccff' ? '#e2e2e2' : st.c;
        h +=
          `<div class="row ${state.sel === s.id ? 'sel' : ''}" data-sys="${s.id}">` +
          `<div class="n" style="color:${col}">${s.name}${state.diag.running && state.diag.scanned.has(s.id) ? ' ✓' : ''}</div>` +
          `${bar(hh)}<div class="pct" style="color:${hcol(hh)}">${hh}%</div></div>`;
      });
    });
    return h;
  }

  function refreshButtons() {
    const snap = storeSnapshot();
    ['warp', 'impulse', 'qtd'].forEach(k => {
      const el = partEls[k];
      if (!el) return;
      const sys = sysById(k);
      const locked = k === 'qtd' && !state.qtdPreviewUnlocked;
      const online = isOnline(sys, snap);
      el.classList.toggle('active', state.selected === k && (online || !locked));
      el.classList.toggle('locked', locked);
      el.classList.toggle('offline', !locked && !online);
      const cap = el.querySelector('.caption');
      const base = {
        warp: 'EMERGENCY BACKUP WARP CORE',
        impulse: 'IMPULSE DRIVE',
        qtd: 'QUANTUM TRAJECTORY DRIVE'
      }[k];
      cap.textContent = base + (locked ? ' - LOCKED' : !online ? ' - OFFLINE' : '');
    });
  }

  function patchLiveTelemetry(snap) {
    const ss = snap?.shipSystems;
    if (!ss || !sensorEl) return;

    for (const sys of SYS_DEF) {
      const rowEl = sensorEl.querySelector(`.sp-list [data-sys="${sys.id}"]`);
      if (!rowEl) continue;
      const hh = conditionOf(sys, snap);
      const st = statusOf(sys, snap);
      const col = st.c === '#99ccff' ? '#e2e2e2' : st.c;
      rowEl.classList.toggle('sel', state.sel === sys.id);
      const nameEl = rowEl.querySelector('.n');
      if (nameEl) nameEl.style.color = col;
      const barFill = rowEl.querySelector('.bar i');
      if (barFill) {
        barFill.style.width = `${hh}%`;
        barFill.style.background = hcol(hh);
      }
      const pctEl = rowEl.querySelector('.pct');
      if (pctEl) {
        pctEl.textContent = `${hh}%`;
        pctEl.style.color = hcol(hh);
      }
    }

    const sys = sysById(state.sel);
    const h = conditionOf(sys, snap);
    const pwr = powerOf(sys.id, snap);
    const detSt = statusOf(sys, snap);
    const boostPct = Math.round((tune[sys.id]?.boost ?? 1) * 100);

    const statusEl = sensorEl.querySelector('[data-det-status]');
    if (statusEl) { statusEl.textContent = detSt.t; statusEl.style.color = detSt.c; }
    const condEl = sensorEl.querySelector('[data-det-cond]');
    if (condEl) { condEl.textContent = `${h}%`; condEl.style.color = hcol(h); }
    const dmgEl = sensorEl.querySelector('[data-det-dmg]');
    if (dmgEl) dmgEl.textContent = `${100 - h}%`;
    const pwrEl = sensorEl.querySelector('[data-det-pwr]');
    if (pwrEl) pwrEl.textContent = `${pwr}%`;
    const boostEl = sensorEl.querySelector('[data-det-boost]');
    if (boostEl) boostEl.textContent = `${boostPct}%`;
    const maxWEl = sensorEl.querySelector('[data-det-maxw]');
    if (maxWEl) {
      const maxW = pwr ? (SHIP_SPEC.minWarp + (SHIP_SPEC.maxWarp - SHIP_SPEC.minWarp) * (pwr / 100)).toFixed(2) : '--';
      maxWEl.textContent = `${maxW}${pwr && boostPct !== 100 ? ` (${boostPct}%)` : ''}`;
    }
    const maxIEl = sensorEl.querySelector('[data-det-maxi]');
    if (maxIEl) maxIEl.textContent = `${pwr ? Math.round((pwr * boostPct) / 100) : 0}%`;
    const repEl = sensorEl.querySelector('[data-det-repair]');
    if (repEl) repEl.textContent = repairStatusSummary(sys, snap);

    for (const [, storeId] of sys.subs) {
      const entry = ss.installed?.[storeId];
      if (!entry) continue;
      const subH = Math.floor(entry.condition ?? 100);
      const delivEl = sensorEl.querySelector(`[data-eps-deliv="${storeId}"]`);
      if (delivEl) delivEl.textContent = `${Number(entry.deliveredPower ?? 0).toFixed(1)} EU/s`;
      const epsSlider = sensorEl.querySelector(`input[data-eps-req="${storeId}"]`);
      const epsVal = sensorEl.querySelector(`[data-eps-val="${storeId}"]`);
      if (epsSlider && !isSliding && root.activeElement !== epsSlider) {
        epsSlider.value = String(Number(entry.requestedPower ?? 0));
      }
      if (epsVal && !isSliding) {
        epsVal.textContent = `${Number(entry.requestedPower ?? 0).toFixed(1)} EU/s`;
      }
      const subPwrEl = sensorEl.querySelector(`[data-sub-pwr="${storeId}"]`);
      if (subPwrEl) {
        subPwrEl.textContent = `${Number(entry.deliveredPower ?? 0).toFixed(1)}/${Number(entry.requestedPower ?? 0).toFixed(1)} EU/s`;
      }
      const subPctEl = sensorEl.querySelector(`[data-sub-pct="${storeId}"]`);
      if (subPctEl) {
        subPctEl.textContent = `${subH}%`;
        subPctEl.style.color = hcol(subH);
      }
      const subBarEl = sensorEl.querySelector(`[data-sub-bar="${storeId}"]`);
      if (subBarEl) {
        subBarEl.style.width = `${subH}%`;
        subBarEl.style.background = hcol(subH);
      }
    }

    if (state.tab === 'report') {
      sensorEl.querySelectorAll('.rep[data-sys]').forEach(repRow => {
        const repSys = sysById(repRow.dataset.sys);
        const rh = conditionOf(repSys, snap);
        const rBar = repRow.querySelector('.bar i');
        const rPct = repRow.querySelector('.pct');
        if (rBar) { rBar.style.width = `${rh}%`; rBar.style.background = hcol(rh); }
        if (rPct) { rPct.textContent = `${rh}%`; rPct.style.color = hcol(rh); }
      });
    }

    if (state.tab === 'power') {
      const b = ss.balance || {};
      const r = ss.resources || {};
      const e = ss.energy || {};
      const p = ss.power || {};
      const g = ss.generationStatus || {};
      const updateMeter = (id, val, cap, unit) => {
        const pct = cap > 0 ? Math.max(0, Math.min(100, (val / cap) * 100)) : 0;
        const txt = sensorEl.querySelector(`[data-pwr-txt="${id}"]`);
        const fill = sensorEl.querySelector(`[data-pwr-bar="${id}"]`);
        if (txt) txt.textContent = `${Number(val || 0).toFixed(1)} / ${Number(cap || 0).toFixed(0)} ${unit} (${Math.round(pct)}%)`;
        if (fill) fill.style.width = `${pct}%`;
      };
      updateMeter('am', r.antimatter, (b.totalFuelCapacity || 1000) * 0.25, 'U');
      updateMeter('d2', r.deuterium, (b.totalFuelCapacity || 1000) * 0.75, 'U');
      updateMeter('eps-res', e.reserve, e.capacity || 850, 'EU');
      updateMeter('emg-res', e.emergency, e.emergencyCapacity || 150, 'EU');
      const setFlow = (k, v, warn = false) => {
        const el = sensorEl.querySelector(`[data-pwr-flow="${k}"]`);
        if (!el) return;
        el.textContent = `${Number(v || 0).toFixed(2)} EU/s`;
        if (k === 'unmet') el.style.color = warn ? '#ff8e8e' : '#99ccff';
      };
      setFlow('gen', p.generated);
      setFlow('del', p.delivered);
      setFlow('dis', p.discharged);
      setFlow('unmet', p.unmet, (p.unmet || 0) > 0.01);
      const setGen = (k, v) => {
        const el = sensorEl.querySelector(`[data-pwr-gen="${k}"]`);
        if (el) el.textContent = v;
      };
      setGen('main', String(g.main || 'off').toUpperCase());
      setGen('aux', String(g.auxiliary || 'off').toUpperCase());
      setGen('eps', String(ss.installed?.eps?.mode || 'off').toUpperCase());
      setGen('mats', repairMaterialsText(snap));
      for (const genId of ['warp-core', 'aux-fusion', 'eps']) {
        const gm = ss.installed?.[genId]?.mode || 'off';
        sensorEl.querySelectorAll(`[data-sub-id="${genId}"][data-sub-mode]`).forEach(btn => {
          btn.classList.toggle('on', btn.dataset.subMode === gm);
        });
      }
    }
  }

  function renderSensor() {
    if (!sensorEl) return;
    const snap = storeSnapshot();
    const sys = sysById(state.sel);

    sensorEl.querySelector('.sp-ship').textContent = `${SHIP_SPEC.klass} · ${SHIP_SPEC.decks} · ${SHIP_SPEC.lengthM} · ${SHIP_SPEC.crew}`;
    sensorEl.querySelector('.sp-mats').textContent = fuelHeaderText(snap);

    const listSig = `${state.sel}|${state.diag.running}|${state.diag.scanned.size}|${state.qtdPreviewUnlocked}`;
    const nextList = sensorEl.querySelector('.sp-list');
    if (listSig !== renderedListSig || !nextList.children.length) {
      if (nextList) listScroll = nextList.scrollTop;
      nextList.innerHTML = listHTML(snap);
      nextList.scrollTop = listScroll;
      renderedListSig = listSig;
    }

    const modeKey = sys.storeIDs
      .map(id => `${snap?.shipSystems?.installed?.[id]?.mode || 'off'}:${(snap?.shipSystems?.installed?.[id]?.condition ?? 100) <= 0 ? 0 : 1}`)
      .join(',');
    const repairKey = activeJobsFor(sys, snap).map(j => `${j.id}:${j.status}`).join(',');
    const reportDamagedKey = state.tab === 'report'
      ? SYS_DEF.filter(s => conditionOf(s, snap) < 100).map(s => s.id).join(',')
      : '';
    const detailSig = `${state.sel}|${state.tab}|${state.diag.running}|${state.diag.idx}|${Boolean(state.diag.report)}|${state.qtdPreviewUnlocked}|${state.msg}|${state.msgBad}|${state.codeMsg}|${state.codeBad}|${modeKey}|${repairKey}|${reportDamagedKey}`;

    if (isSliding || detailSig === renderedDetailSig) {
      patchLiveTelemetry(snap);
      refreshButtons();
      return;
    }

    const keepEl = root.getElementById('codeIn');
    const keepCode = keepEl ? keepEl.value : '';
    const hadFocus = root.activeElement && root.activeElement.id === 'codeIn';

    sensorEl.querySelector('.sp-detail').innerHTML = detailHTML(snap);
    renderedDetailSig = detailSig;

    const ci = root.getElementById('codeIn');
    if (ci) {
      ci.value = keepCode;
      if (hadFocus) ci.focus();
    }
    patchLiveTelemetry(snap);
    refreshButtons();
  }

  /* ================= CORE ANIMATIONS ================= */
  const TONES = [
    { fill: '#ffffff', stroke: '#ffffff' },
    { fill: '#c4c4c4', stroke: '#dcdcdc' },
    { fill: '#757575', stroke: '#909090' },
    { fill: '#333333', stroke: '#4d4d4d' }
  ];
  const rr = (c, x, y, w, h, r) => {
    c.beginPath();
    if (c.roundRect) c.roundRect(x, y, w, h, Math.max(0, r));
    else c.rect(x, y, w, h);
  };
  function triPath(c, cx, cy, r) {
    c.beginPath();
    for (let i = 0; i < 3; i += 1) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3;
      const x = cx + r * Math.cos(a);
      const y = cy + r * Math.sin(a);
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
    c.closePath();
  }
  function fillStroke(c, f, s, lw) {
    if (f) { c.fillStyle = f; c.fill(); }
    if (s) { c.strokeStyle = s; c.lineWidth = lw; c.stroke(); }
  }
  const toneFor = (i, ph) => {
    const idx = Math.floor((i - Math.floor(ph)) % 4);
    return TONES[((idx % 4) + 4) % 4];
  };
  const edgeAlpha = t => (t < 0.08 ? t / 0.08 : t > 0.9 ? (1 - t) / 0.1 : 1);

  function drawWarp(c, p, ph, beat, am, k) {
    const cx = 190, cy = 194, coreR = 46, len = 112, hw = 24;
    const ang = [Math.PI / 2, -Math.PI / 6, (-5 * Math.PI) / 6];
    c.save();
    c.globalAlpha = am;
    ang.forEach(a => {
      c.save(); c.translate(cx, cy); c.rotate(a);
      c.fillStyle = '#1b1b1b'; c.strokeStyle = '#484848'; c.lineWidth = 2;
      c.beginPath(); c.rect(coreR * 0.45, -hw, len, hw * 2); c.fill(); c.stroke();
      c.fillStyle = '#2c2c2c'; c.strokeStyle = '#6e6e6e'; c.lineWidth = 1;
      c.fillRect(coreR * 0.55, -hw - 7, len - 14, 7); c.strokeRect(coreR * 0.55, -hw - 7, len - 14, 7);
      c.fillRect(coreR * 0.55, hw, len - 14, 7); c.strokeRect(coreR * 0.55, hw, len - 14, 7);
      c.restore();
    });
    triPath(c, cx, cy, coreR * 1.18); fillStroke(c, '#262626', '#666', 3);
    const n = Math.round(p.layers), rx = p.size * 0.5, ry = rx * p.round;
    const sd = coreR * 0.45 + len - 6, ed = coreR * 0.42, tr = sd - ed;
    c.save();
    if (p.blur > 0) c.filter = `blur(${p.blur * k}px)`;
    for (let i = 0; i < n; i += 1) {
      let t = ((i + ph) / n) % 1;
      if (t < 0) t += 1;
      const tone = toneFor(i, ph), dist = sd - t * tr;
      c.globalAlpha = Math.max(0, Math.min(1, p.opacity * edgeAlpha(t) * am));
      ang.forEach(a => {
        c.save(); c.translate(cx, cy); c.rotate(a); c.translate(dist, 0); c.rotate(Math.PI / 2);
        c.fillStyle = tone.fill; c.strokeStyle = tone.stroke; c.lineWidth = 1.5;
        c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); c.fill(); c.stroke();
        c.restore();
      });
    }
    c.restore();
    c.save();
    c.globalAlpha = am; c.shadowColor = '#fff'; c.shadowBlur = (14 + beat * 18) * k;
    c.translate(cx, cy); const sc = 1 + beat * 0.05; c.scale(sc, sc);
    const g = c.createRadialGradient(0, 0, 2, 0, 0, coreR);
    g.addColorStop(0, '#fff'); g.addColorStop(0.55, '#d4d4d4'); g.addColorStop(1, '#585858');
    triPath(c, 0, 0, coreR); fillStroke(c, g, '#fff', 2.5);
    triPath(c, 0, 0, coreR * 0.48); fillStroke(c, '#fff', '#e0e0e0', 1);
    c.restore();
    c.restore();
  }

  function drawQTD(c, p, ph, beat, am, k) {
    const cx = 190, cy = 190, ringR = 158, R = p.size * 0.5;
    c.save();
    c.globalAlpha = am;
    c.strokeStyle = '#1b1b1b'; c.lineWidth = 16;
    c.beginPath(); c.arc(cx, cy, ringR, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = '#484848'; c.lineWidth = 2;
    [ringR - 8, ringR + 8].forEach(r => { c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke(); });
    const n = Math.round(p.layers), r0 = ringR - 14, r1 = R * 0.4;
    c.save();
    if (p.blur > 0) c.filter = `blur(${p.blur * k}px)`;
    for (let i = 0; i < n; i += 1) {
      let t = ((i + ph) / n) % 1;
      if (t < 0) t += 1;
      const tone = toneFor(i, ph), r = r0 - t * (r0 - r1);
      c.globalAlpha = Math.max(0, Math.min(1, p.opacity * edgeAlpha(t) * am)) * 0.22;
      c.fillStyle = tone.fill; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
      c.globalAlpha = Math.max(0, Math.min(1, p.opacity * edgeAlpha(t) * am));
      c.strokeStyle = tone.stroke; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
    }
    c.restore();
    c.save();
    c.globalAlpha = am;
    [0, 1, 2].forEach(j => {
      c.save(); c.translate(cx, cy); c.rotate(ph * 0.5 + (j * Math.PI) / 3);
      const rx = R * 1.55, ry = Math.max(4, rx * p.round);
      c.strokeStyle = j === 0 ? '#fff' : j === 1 ? '#c4c4c4' : '#909090';
      c.lineWidth = 2; c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); c.stroke();
      const na = ph * 1.4 + j * 2;
      c.fillStyle = '#fff'; c.beginPath(); c.arc(rx * Math.cos(na), ry * Math.sin(na), 3.2, 0, Math.PI * 2); c.fill();
      c.restore();
    });
    c.shadowColor = '#fff'; c.shadowBlur = (16 + beat * 22) * k;
    const g = c.createRadialGradient(cx - R * 0.3, cy - R * 0.3, 2, cx, cy, R * (1 + beat * 0.05));
    g.addColorStop(0, '#fff'); g.addColorStop(0.5, '#d4d4d4'); g.addColorStop(1, '#585858');
    c.fillStyle = g; c.strokeStyle = '#fff'; c.lineWidth = 2;
    c.beginPath(); c.arc(cx, cy, R * (1 + beat * 0.05), 0, Math.PI * 2); c.fill(); c.stroke();
    c.restore();
    c.restore();
  }

  function drawImpulse(c, p, ph, beat, am, k) {
    const cx = 190, cy = 190, H = 150;
    c.save();
    c.globalAlpha = am;
    rr(c, cx - H - 8, cy - H - 8, (H + 8) * 2, (H + 8) * 2, 14); fillStroke(c, '#161616', '#484848', 3);
    rr(c, cx - H + 4, cy - H + 4, (H - 4) * 2, (H - 4) * 2, 8); fillStroke(c, '#101010', '#3b3b3b', 2);
    const n = Math.round(p.layers), outer = Math.min(2 * (H - 10), p.size * 2.2), inner = p.size * 0.28;
    c.save();
    if (p.blur > 0) c.filter = `blur(${p.blur * k}px)`;
    for (let i = 0; i < n; i += 1) {
      let t = ((i + ph) / n) % 1;
      if (t < 0) t += 1;
      const tone = toneFor(i, ph), side = outer - t * (outer - inner), rad = side * 0.5 * p.round;
      const a = Math.max(0, Math.min(1, p.opacity * edgeAlpha(t) * am));
      rr(c, cx - side / 2, cy - side / 2, side, side, rad);
      c.globalAlpha = a * 0.2; c.fillStyle = tone.fill; c.fill();
      c.globalAlpha = a; c.strokeStyle = tone.stroke; c.lineWidth = 2; c.stroke();
    }
    c.restore();
    c.save();
    c.globalAlpha = am; c.shadowColor = '#fff'; c.shadowBlur = (12 + beat * 18) * k;
    const s = inner * (1 + beat * 0.08);
    rr(c, cx - s / 2, cy - s / 2, s, s, s * 0.5 * p.round);
    const g = c.createRadialGradient(cx, cy, 2, cx, cy, s);
    g.addColorStop(0, '#fff'); g.addColorStop(0.6, '#d4d4d4'); g.addColorStop(1, '#707070');
    fillStroke(c, g, '#fff', 2);
    c.restore();
    c.restore();
  }

  function drawLock(c, txt) {
    c.save();
    c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(0, 0, 380, 360);
    c.strokeStyle = '#ff8a8a'; c.lineWidth = 7; c.beginPath(); c.arc(190, 150, 24, Math.PI, 0); c.stroke();
    c.fillStyle = '#ff8a8a'; rr(c, 160, 150, 60, 48, 6); c.fill();
    c.fillStyle = '#111'; c.beginPath(); c.arc(190, 172, 6, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ff8a8a'; c.font = 'bold 24px Segoe UI, Arial'; c.textAlign = 'center'; c.fillText(txt, 190, 232);
    c.restore();
  }

  const DRAW = { warp: drawWarp, qtd: drawQTD, impulse: drawImpulse };

  function renderCanvas(cv, id, snap) {
    if (!cv || !cv.clientWidth) return;
    const dpr = (window.devicePixelRatio || 1) * boardScale;
    const cw = cv.clientWidth, ch = cv.clientHeight;
    const pw = Math.max(1, Math.round(cw * dpr)), ph = Math.max(1, Math.round(ch * dpr));
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    const c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, pw, ph);
    const k = Math.min(cw / 380, ch / 360) * dpr;
    c.setTransform(k, 0, 0, k, (pw - 380 * k) / 2, (ph - 360 * k) / 2);
    const locked = id === 'qtd' && !state.qtdPreviewUnlocked;
    const online = isOnline(sysById(id), snap) && !locked;
    const am = online ? 1 : locked ? 0.22 : 0.3;
    const beat = online ? Math.pow(Math.sin(PH[id] * Math.PI), 2) : 0;
    DRAW[id](c, tune[id], PH[id], beat, am, k);
    if (locked) drawLock(c, 'LOCKED OUT');
    else if (!online) {
      c.save(); c.fillStyle = '#bbb'; c.font = 'bold 22px Segoe UI, Arial';
      c.textAlign = 'center'; c.fillText('OFFLINE', 190, 342); c.restore();
    }
  }

  function frame(now) {
    if (!visible) { rafId = null; return; }
    const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    const snap = storeSnapshot();

    for (const id of ['warp', 'impulse', 'qtd']) {
      const locked = id === 'qtd' && !state.qtdPreviewUnlocked;
      const online = isOnline(sysById(id), snap) && !locked;
      const boostScale = 0.65 + 0.35 * (tune[id].boost ?? 1);
      const eff = online ? 0.35 + 0.65 * (powerOf(id, snap) / 100) : 0;
      PH[id] += dt * tune[id].speed * boostScale * eff * 2.2;
    }

    renderCanvas(engineCanvas, state.selected, snap);
    const mc = root.getElementById('miniCore');
    if (mc) renderCanvas(mc, state.sel, snap);

    const locked = state.selected === 'qtd' && !state.qtdPreviewUnlocked;
    const online = isOnline(sysById(state.selected), snap) && !locked;
    const nm = {
      warp: 'EMERGENCY BACKUP WARP CORE',
      impulse: 'IMPULSE DRIVE',
      qtd: 'QUANTUM TRAJECTORY CORE'
    }[state.selected];
    engineTag.innerHTML = `<span>${nm}</span><span>${locked ? 'LOCKED OUT' : online ? 'OUTPUT ' + powerOf(state.selected, snap) + '%' : 'OFFLINE'}</span>`;

    readTimer += dt;
    if (readTimer > 0.6) {
      readTimer = 0;
      syncCompletedRepairs(snap?.shipSystems);
      const hasActiveRepairs = Object.values(snap?.shipSystems?.repairJobs || {}).some(j => j.status === 'active');
      if (hasActiveRepairs || hadActiveRepairs) {
        hadActiveRepairs = hasActiveRepairs;
        renderSensor();
      }
      const load = (powerOf('warp', snap) + powerOf('impulse', snap) + powerOf('qtd', snap)) / 100;
      ['NUMBER READOUT 1', 'NUMBER READOUT 2'].forEach(lab => {
        const el = board.querySelector('[aria-label="' + lab + '"] .caption');
        if (!el) return;
        const out = [];
        for (let i = 0; i < 11; i += 1) {
          const v = Math.floor((Math.random() * 8000 + 1000) * (0.3 + load * 0.35));
          out.push(String(v).padStart(4, '0'));
        }
        el.textContent = out.join('\n');
      });
    }

    rafId = requestAnimationFrame(frame);
  }

  function pickDrive(id) {
    unlockConsoleAudio();
    CONSOLE_SFX.select();
    state.selected = id;
    state.sel = id;
    state.tab = state.tab === 'tune' ? 'tune' : 'status';
    state.msg = '';
    renderSensor();
  }

  function mount(shadowRoot, { requestClose }) {
    root = shadowRoot;
    const style = document.createElement('style');
    style.textContent = CONSOLE_CSS;
    root.appendChild(style);

    stage = document.createElement('div');
    stage.id = 'stage';
    board = document.createElement('div');
    board.id = 'board';
    board.style.width = `${LAYOUT.canvas.width}px`;
    board.style.height = `${LAYOUT.canvas.height}px`;
    stage.appendChild(board);
    root.appendChild(stage);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'console-close-chip';
    closeBtn.textContent = 'Engineering · 2';
    closeBtn.title = 'Press 2 to hide Engineering Console';
    closeBtn.addEventListener('click', () => requestClose());
    stage.appendChild(closeBtn);

    const BTN = {
      warp: 'WARP DRIVE BUTTON',
      impulse: 'IMPULSE DRIVE BUTTON',
      qtd: 'QUANTUM TRAJECTORY DRIVE BUTTON',
      up: 'SCROLL UP',
      down: 'SCROLL DOWN',
      diag: 'DIAGNOSTIC SYSTEM SCAN'
    };

    LAYOUT.elements.forEach(i => {
      const e = document.createElement('div');
      e.className = 'part';
      e.dataset.id = i.id;
      e.setAttribute('aria-label', i.label);
      Object.assign(e.style, {
        left: i.x + 'px',
        top: i.y + 'px',
        width: i.width + 'px',
        height: i.height + 'px',
        transform: `rotate(${i.angle}deg)`
      });
      const art = document.createElement('div');
      art.className = 'art';
      art.style.transform = `scale(${i.flipX ? -1 : 1},${i.flipY ? -1 : 1})`;
      art.innerHTML = renderGlassArtwork(i);
      const text = document.createElement('div');
      text.className = 'caption';
      text.textContent = i.text;
      Object.assign(text.style, {
        fontSize: i.fontSize + 'px',
        justifyContent: { end: 'flex-end', start: 'flex-start', center: 'center' }[i.align] || 'center',
        alignItems: i.type === 'header' ? 'flex-end' : /readout/.test(i.type) ? 'flex-start' : 'center'
      });
      if (/readout/.test(i.type)) text.classList.add('readout-live');
      if (i.readable) text.style.transform = `rotate(${-i.angle}deg)`;
      if (i.label.startsWith('SENSOR SCAN INFORMATION') || i.label.startsWith('LIVE ENGINE')) {
        text.textContent = '';
      }
      e.append(art, text);
      board.appendChild(e);

      for (const k in BTN) {
        if (i.label.startsWith(BTN[k])) {
          partEls[k] = e;
          e.classList.add('btn');
          e.dataset.btn = k;
        }
      }
    });

    const eng = LAYOUT.elements.find(e => e.label.startsWith('LIVE ENGINE'));
    const swap = Math.abs(eng.angle % 180) === 90;
    const w = swap ? eng.height : eng.width;
    const h = swap ? eng.width : eng.height;
    const cx = eng.x + eng.width / 2;
    const cy = eng.y + eng.height / 2;
    const INS = { l: 22, r: 30, t: 16, b: 10 };
    const engineWrap = document.createElement('div');
    engineWrap.id = 'engine-wrap';
    Object.assign(engineWrap.style, {
      left: cx - w / 2 + INS.l + 'px',
      top: cy - h / 2 + INS.t + 'px',
      width: w - INS.l - INS.r + 'px',
      height: Math.min(h, LAYOUT.canvas.height - (cy - h / 2)) - INS.t - INS.b + 'px'
    });
    engineCanvas = document.createElement('canvas');
    engineTag = document.createElement('div');
    engineTag.id = 'engine-tag';
    engineWrap.append(engineCanvas, engineTag);
    board.appendChild(engineWrap);

    const spDef = LAYOUT.elements.find(e => e.label.startsWith('SENSOR SCAN INFORMATION'));
    sensorEl = document.createElement('div');
    sensorEl.id = 'sensor';
    Object.assign(sensorEl.style, {
      left: spDef.x + 'px',
      top: spDef.y + 'px',
      width: spDef.width + 'px',
      height: spDef.height + 'px'
    });
    sensorEl.innerHTML = `<div class="sp-title"><span class="sp-ship"></span><span class="c">ENGINEERING SYSTEMS TELEMETRY</span><span class="sp-mats"></span></div><div class="sp-body"><div class="sp-list"></div><div class="sp-detail"></div></div>`;
    board.appendChild(sensorEl);

    const clearSliding = () => { isSliding = false; };
    window.addEventListener('pointerup', clearSliding);
    window.addEventListener('pointercancel', clearSliding);
    window.addEventListener('blur', clearSliding);
    cleanupSlideListeners = () => {
      window.removeEventListener('pointerup', clearSliding);
      window.removeEventListener('pointercancel', clearSliding);
      window.removeEventListener('blur', clearSliding);
    };

    sensorEl.addEventListener('pointerdown', e => {
      if (e.target.matches('input[type="range"]')) {
        isSliding = true;
      }
    });

    sensorEl.addEventListener('click', e => {
      unlockConsoleAudio();
      const subBtn = e.target.closest('[data-sub-id][data-sub-mode]');
      if (subBtn) {
        setSingleSubsystemMode(subBtn.dataset.subId, subBtn.dataset.subMode);
        return;
      }
      const nomBtn = e.target.closest('[data-eps-nom]');
      if (nomBtn) {
        const id = nomBtn.dataset.epsNom;
        const nom = parseFloat(nomBtn.dataset.nomVal || '0');
        pendingPowerRequests.delete(id);
        setSubsystemPowerRequest(id, nom);
        pendingPowerRequests.delete(id);
        CONSOLE_SFX.select();
        const slider = sensorEl.querySelector(`input[data-eps-req="${id}"]`);
        if (slider) slider.value = String(nom);
        const valEl = sensorEl.querySelector(`[data-eps-val="${id}"]`);
        if (valEl) valEl.textContent = `${nom.toFixed(1)} EU/s`;
        return;
      }
      const rowEl = e.target.closest('[data-sys]');
      if (rowEl) {
        CONSOLE_SFX.click();
        state.sel = rowEl.dataset.sys;
        if (state.tab === 'tune' && !sysById(state.sel).drive && state.sel === 'qtd') state.tab = 'status';
        else if (state.tab === 'report') state.tab = 'status';
        if (sysById(state.sel).drive) state.selected = state.sel;
        state.msg = '';
        renderedDetailSig = '';
        renderSensor();
        return;
      }
      const tabEl = e.target.closest('[data-tab]');
      if (tabEl) {
        if (tabEl.dataset.tab === 'report') CONSOLE_SFX.textScroll();
        else CONSOLE_SFX.click();
        state.tab = tabEl.dataset.tab;
        renderedDetailSig = '';
        renderSensor();
        return;
      }
      const actEl = e.target.closest('[data-act]');
      if (!actEl) return;
      const act = actEl.dataset.act;
      const sys = sysById(state.sel);
      if (act === 'toggle') toggleSystemOnline(sys);
      else if (act === 'transporter') {
        CONSOLE_SFX.transporter();
        state.msg = 'Transporter pattern buffers energized & locked.';
        state.msgBad = false;
        renderedDetailSig = '';
        renderSensor();
        onReport?.('Transporter buffers energized.', { source: 'Engineering' });
      } else if (act === 'code') tryCode();
      else if (act === 'lock') lockQTD();
      else if (act === 'repair') dispatchRepairForSystem(sys);
      else if (act === 'repairall') dispatchRepairAll();
      else if (act === 'drill') runFaultDrill(sys);
      else if (act === 'resettune') {
        const keepBoost = tune[state.sel].boost ?? 1.0;
        Object.assign(tune[state.sel], CORE_DEFAULTS[state.sel], { boost: keepBoost });
        saveTune();
        CONSOLE_SFX.select();
        renderedDetailSig = '';
        renderSensor();
      } else if (act === 'resetboost') {
        tune[state.sel].boost = 1.0;
        saveTune();
        const boostTarget = state.sel === 'warp' ? 'emergency-warp-drive' : state.sel === 'impulse' ? 'impulse' : null;
        if (boostTarget) {
          const nom = Number(SYSTEM_CATALOG.get(boostTarget)?.nominalPower || 0);
          pendingPowerRequests.delete(boostTarget);
          setSubsystemPowerRequest(boostTarget, nom);
          pendingPowerRequests.delete(boostTarget);
        }
        CONSOLE_SFX.select();
        renderedDetailSig = '';
        renderSensor();
      } else if (act === 'resetalltune') {
        Object.assign(tune[state.sel], CORE_DEFAULTS[state.sel]);
        saveTune();
        const boostTarget = state.sel === 'warp' ? 'emergency-warp-drive' : state.sel === 'impulse' ? 'impulse' : null;
        if (boostTarget) {
          const nom = Number(SYSTEM_CATALOG.get(boostTarget)?.nominalPower || 0);
          pendingPowerRequests.delete(boostTarget);
          setSubsystemPowerRequest(boostTarget, nom);
          pendingPowerRequests.delete(boostTarget);
        }
        CONSOLE_SFX.select();
        renderedDetailSig = '';
        renderSensor();
      }
    });

    sensorEl.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter' && e.target.id === 'codeIn') {
        tryCode();
      }
    });

    sensorEl.addEventListener('input', e => {
      const k = e.target.dataset.tune;
      if (k) {
        tune[state.sel][k] = parseFloat(e.target.value);
        saveTune();
        const def = SLIDERS.find(x => x[0] === k);
        const lab = sensorEl.querySelector('[data-val="' + k + '"]');
        if (lab && def) lab.textContent = def[5](tune[state.sel][k]);
        return;
      }
      const boostDrive = e.target.dataset.boost;
      if (boostDrive && tune[boostDrive]) {
        const pct = Math.max(50, Math.min(150, parseFloat(e.target.value) || 100));
        const boostVal = pct / 100;
        tune[boostDrive].boost = boostVal;
        saveTune();
        const delta = Math.round(pct - 100);
        const lab = sensorEl.querySelector(`[data-boost-val="${boostDrive}"]`);
        if (lab) lab.textContent = `${Math.round(pct)}% (${delta >= 0 ? '+' : ''}${delta}%)`;

        const boostTarget = boostDrive === 'warp' ? 'emergency-warp-drive' : boostDrive === 'impulse' ? 'impulse' : null;
        if (boostTarget) {
          const nom = Number(SYSTEM_CATALOG.get(boostTarget)?.nominalPower || 0);
          const curMode = storeSnapshot()?.shipSystems?.installed?.[boostTarget]?.mode || 'off';
          const minAllowed = curMode === 'active' ? nom : 0;
          const scaledReq = Math.max(minAllowed, Math.round(nom * boostVal * 2) / 2);
          setSubsystemPowerRequest(boostTarget, scaledReq);
          const epsSlider = sensorEl.querySelector(`input[data-eps-req="${boostTarget}"]`);
          const epsLab = sensorEl.querySelector(`[data-eps-val="${boostTarget}"]`);
          if (epsSlider) epsSlider.value = String(scaledReq);
          if (epsLab) epsLab.textContent = `${scaledReq.toFixed(1)} EU/s`;
        }
        return;
      }
      const epsId = e.target.dataset.epsReq;
      if (epsId) {
        const val = parseFloat(e.target.value);
        setSubsystemPowerRequest(epsId, val);
        const lab = sensorEl.querySelector('[data-eps-val="' + epsId + '"]');
        if (lab) lab.textContent = `${val.toFixed(1)} EU/s`;
      }
    });

    sensorEl.addEventListener('change', e => {
      if (e.target.matches('input[type="range"]')) {
        isSliding = false;
      }
    });

    partEls.warp.onclick = () => pickDrive('warp');
    partEls.impulse.onclick = () => pickDrive('impulse');
    partEls.qtd.onclick = () => pickDrive('qtd');
    partEls.up.onclick = () => {
      CONSOLE_SFX.click();
      sensorEl.querySelector('.sp-list')?.scrollBy({ top: -66, behavior: 'smooth' });
    };
    partEls.down.onclick = () => {
      CONSOLE_SFX.click();
      sensorEl.querySelector('.sp-list')?.scrollBy({ top: 66, behavior: 'smooth' });
    };
    partEls.diag.onclick = runDiagnostic;

    renderSensor();
  }

  return {
    mount,
    onScale(scale) {
      boardScale = scale;
      if (board && stage) {
        board.style.transform = `scale(${scale})`;
        stage.style.height = `${Math.round(LAYOUT.canvas.height * scale)}px`;
      }
    },
    onVisibilityChange(open) {
      visible = Boolean(open);
      if (visible) {
        renderSensor();
        lastFrame = performance.now();
        if (!rafId) rafId = requestAnimationFrame(frame);
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
    refresh() {
      if (visible) renderSensor();
    },
    dispose() {
      visible = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (diagTimer) clearInterval(diagTimer);
      cleanupSlideListeners?.();
      cleanupSlideListeners = null;
    }
  };
}
