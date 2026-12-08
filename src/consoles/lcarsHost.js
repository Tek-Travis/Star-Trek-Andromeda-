/**
 * Shared frosted-glass LCARS host & SVG artwork renderer for bottom consoles.
 *
 * Isolates all console DOM and styles inside a ShadowRoot docked centered at
 * the bottom edge of the viewport (hidden unless station 2, 3, or 4 is open).
 * Flight controls (WASD / Arrows / Shift / E / P) remain active while a bottom
 * console is open unless focus is inside a text/form control.
 */

const MUTE_KEY = 'andromeda.console.muted.v1';

const BASE_URL = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
const assetUrl = file => `${BASE_URL.replace(/\/?$/, '/')}assets/aistudio/${file}`;

export const MP3_ASSETS = Object.freeze({
  warp: assetUrl('GOTO_WARP_31b00e3d.mp3'),
  phaserFire: assetUrl('Phaser_Weapon_Fire_ab4b63da.mp3'),
  redAlert: assetUrl('RED_ALERT_80d962ce.mp3'),
  scanProcessing: assetUrl('SCAN_Processing_b5a88b5b.mp3'),
  select: assetUrl('SELECT_SOUND_2287f064.mp3'),
  shieldsPower: assetUrl('Shields_Power_89cd90ad.mp3'),
  shipExplosion: assetUrl('SHIP_Explosion_5f779d5b.mp3'),
  textScroll: assetUrl('TEXT_SCROLL_b488fa9a.mp3'),
  torpedoExplosion1: assetUrl('TORPEDO_Explosion_1_7eb63bb0.mp3'),
  torpedoExplosion2: assetUrl('TORPEDO_Explosion_2_b1a0c78b.mp3'),
  torpedoFire: assetUrl('Torpedo_Weapon_Fire_f3d1901b.mp3'),
  torpedoImpact: assetUrl('TORPEDO_WEEAPON_IMPACT_8b98dfa0.mp3'),
  transporter: assetUrl('Transporter_9b38ca5a.mp3'),
  yellowAlert: assetUrl('YELLOW_ALERT_c9e64823.mp3')
});

let audioCtx = null;
let audioUnlocked = false;
let muted = false;
let preloaded = false;
let torpedoBoomToggle = 0;

const audioTemplates = new Map();
const activePlayers = new Set();
const cooldownUntil = new Map();
let currentAlertAudio = null;
let currentScanAudio = null;
let currentTextAudio = null;

try {
  if (typeof localStorage !== 'undefined') {
    muted = localStorage.getItem(MUTE_KEY) === 'true';
  }
} catch {
  muted = false;
}

function stopManagedAudio(audio) {
  if (!audio) return;
  try {
    audio.pause();
    audio.currentTime = 0;
  } catch {
    // Ignore playback stop errors.
  }
  activePlayers.delete(audio);
}

function stopAllMp3() {
  for (const audio of [...activePlayers]) {
    stopManagedAudio(audio);
  }
  currentAlertAudio = null;
  currentScanAudio = null;
  currentTextAudio = null;
}

function preloadMp3Bank() {
  if (preloaded || typeof Audio === 'undefined') return;
  preloaded = true;
  for (const [key, src] of Object.entries(MP3_ASSETS)) {
    try {
      const a = new Audio(src);
      a.preload = 'auto';
      audioTemplates.set(key, a);
    } catch {
      // Ignore Audio constructor restrictions.
    }
  }
}

function playMp3(key, { volume = 0.65, cooldownMs = 0, singleChannel = null } = {}) {
  if (muted || typeof Audio === 'undefined') return null;
  const now = performance.now();
  if (cooldownMs > 0) {
    const until = cooldownUntil.get(key) || 0;
    if (now < until) return null;
    cooldownUntil.set(key, now + cooldownMs);
  }

  const src = MP3_ASSETS[key];
  if (!src) return null;

  try {
    if (singleChannel === 'alert' && currentAlertAudio) {
      stopManagedAudio(currentAlertAudio);
      currentAlertAudio = null;
    } else if (singleChannel === 'scan' && currentScanAudio) {
      stopManagedAudio(currentScanAudio);
      currentScanAudio = null;
    } else if (singleChannel === 'text' && currentTextAudio) {
      stopManagedAudio(currentTextAudio);
      currentTextAudio = null;
    }

    const template = audioTemplates.get(key);
    const player = template ? template.cloneNode() : new Audio(src);
    player.volume = Math.max(0, Math.min(1, volume));
    activePlayers.add(player);

    if (singleChannel === 'alert') currentAlertAudio = player;
    if (singleChannel === 'scan') currentScanAudio = player;
    if (singleChannel === 'text') currentTextAudio = player;

    const cleanup = () => {
      activePlayers.delete(player);
      if (currentAlertAudio === player) currentAlertAudio = null;
      if (currentScanAudio === player) currentScanAudio = null;
      if (currentTextAudio === player) currentTextAudio = null;
    };
    player.addEventListener('ended', cleanup, { once: true });
    player.addEventListener('error', cleanup, { once: true });

    const promise = player.play();
    if (promise && typeof promise.catch === 'function') {
      promise.catch(cleanup);
    }
    return player;
  } catch {
    return null;
  }
}

export function isConsoleMuted() {
  return muted;
}

export function setConsoleMuted(value) {
  muted = Boolean(value);
  if (muted) stopAllMp3();
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MUTE_KEY, String(muted));
    }
  } catch {
    // Ignore storage restriction errors.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('andromeda:console-audio-changed', { detail: { muted } })
    );
  }
  return muted;
}

export function unlockConsoleAudio() {
  audioUnlocked = true;
  if (muted) return;
  preloadMp3Bank();
  if (typeof window === 'undefined') return;
  try {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    if (!audioCtx) audioCtx = new AudioCtor();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  } catch {
    // Ignore audio context restriction errors.
  }
}

if (typeof window !== 'undefined') {
  const autoUnlock = () => unlockConsoleAudio();
  window.addEventListener('pointerdown', autoUnlock, { once: true, capture: true });
  window.addEventListener('keydown', autoUnlock, { once: true, capture: true });
}

function osc(type, f1, f2, dur, vol, delay = 0) {
  if (muted || !audioUnlocked || !audioCtx) return;
  try {
    const t = audioCtx.currentTime + delay;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(f2, 1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(audioCtx.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  } catch {
    // Ignore WebAudio scheduling errors.
  }
}

export const CONSOLE_SFX = {
  blip: () => {
    if (!playMp3('select', { volume: 0.35, cooldownMs: 70 })) {
      osc('sine', 1400, 1400, 0.08, 0.08);
    }
  },
  click: () => {
    if (!playMp3('select', { volume: 0.48, cooldownMs: 65 })) {
      osc('square', 900, 600, 0.05, 0.05);
    }
  },
  select: () => {
    if (!playMp3('select', { volume: 0.62, cooldownMs: 60 })) {
      osc('sine', 700, 1100, 0.1, 0.1);
      osc('sine', 1100, 1500, 0.1, 0.08, 0.09);
    }
  },
  deny: () => {
    osc('square', 220, 200, 0.18, 0.12);
    osc('square', 220, 200, 0.18, 0.12, 0.22);
  },
  scanStart: () => {
    if (!playMp3('scanProcessing', { volume: 0.72, cooldownMs: 350, singleChannel: 'scan' })) {
      osc('sawtooth', 200, 1600, 0.5, 0.08);
      osc('sine', 400, 2000, 0.5, 0.08);
    }
  },
  scanTick: () => {
    if (!currentScanAudio) {
      osc('sine', 800 + Math.random() * 1800, 800 + Math.random() * 1800, 0.05, 0.04);
    }
  },
  scanDone: () => {
    if (!playMp3('textScroll', { volume: 0.65, cooldownMs: 300, singleChannel: 'text' })) {
      osc('sine', 880, 880, 0.15, 0.12);
      osc('sine', 1320, 1320, 0.15, 0.12, 0.15);
      osc('sine', 1760, 1760, 0.3, 0.12, 0.3);
    }
  },
  textScroll: () => {
    playMp3('textScroll', { volume: 0.52, cooldownMs: 550, singleChannel: 'text' });
  },
  shieldsUp: () => {
    if (!playMp3('shieldsPower', { volume: 0.78, cooldownMs: 250 })) {
      osc('sine', 100, 900, 0.9, 0.18);
      osc('triangle', 150, 1200, 0.9, 0.08);
    }
  },
  shieldsDown: () => osc('sine', 900, 80, 0.7, 0.14),
  alertGreen: () => {
    if (currentAlertAudio) {
      stopManagedAudio(currentAlertAudio);
      currentAlertAudio = null;
    }
    osc('sine', 660, 660, 0.18, 0.11);
    osc('sine', 880, 880, 0.25, 0.11, 0.16);
  },
  alertYellow: () => {
    if (!playMp3('yellowAlert', { volume: 0.75, cooldownMs: 250, singleChannel: 'alert' })) {
      for (let i = 0; i < 3; i += 1) {
        osc('square', 880, 880, 0.14, 0.07, i * 0.28);
      }
    }
  },
  alertRed: () => {
    if (!playMp3('redAlert', { volume: 0.8, cooldownMs: 250, singleChannel: 'alert' })) {
      for (let i = 0; i < 4; i += 1) {
        osc('sawtooth', 500, 900, 0.4, 0.11, i * 0.48);
      }
    }
  },
  warp: () => {
    playMp3('warp', { volume: 0.75, cooldownMs: 2400 });
  },
  transporter: () => {
    playMp3('transporter', { volume: 0.78, cooldownMs: 400 });
  },
  phaserPreview: () => {
    if (!playMp3('phaserFire', { volume: 0.72, cooldownMs: 120 })) {
      osc('sawtooth', 2400, 500, 0.4, 0.12);
      osc('square', 1800, 300, 0.45, 0.06);
    }
  },
  torpedoPreview: () => {
    if (!playMp3('torpedoFire', { volume: 0.76, cooldownMs: 140 })) {
      osc('sine', 160, 30, 0.6, 0.28);
    }
  },
  torpedoImpact: () => {
    playMp3('torpedoImpact', { volume: 0.75, cooldownMs: 120 });
  },
  torpedoExplosion: () => {
    torpedoBoomToggle = (torpedoBoomToggle + 1) % 2;
    const key = torpedoBoomToggle === 1 ? 'torpedoExplosion1' : 'torpedoExplosion2';
    playMp3(key, { volume: 0.78, cooldownMs: 100 });
  },
  shipExplosion: () => {
    playMp3('shipExplosion', { volume: 0.85, cooldownMs: 400 });
  }
};

/**
 * Maps legacy solid grayscale LCARS SVG swatches to ESC Command Panel
 * frosted-glass translucent surfaces and crisp hairline strokes.
 */
export function glassColor(hex) {
  const value = String(hex || '').toLowerCase();
  if (value === '#000000') return 'rgba(18, 20, 22, 0.56)';
  if (value === '#cccccc') return 'rgba(255, 255, 255, 0.22)';
  if (value === '#999999') return 'rgba(255, 255, 255, 0.14)';
  if (value === '#555555') return 'rgba(255, 255, 255, 0.08)';
  return hex || 'rgba(255, 255, 255, 0.14)';
}

export function glassStroke(hex) {
  const value = String(hex || '').toLowerCase();
  if (value === '#000000') return 'rgba(255, 255, 255, 0.16)';
  return 'rgba(255, 255, 255, 0.26)';
}

/**
 * Generates exact prototype SVG geometry rendered with frosted-glass tones.
 */
export function renderGlassArtwork(item) {
  const c = item.colors || {};
  const fill = glassColor(c.fill);
  const accent = glassColor(c.accent);
  const secondary = glassColor(c.secondary);
  const bg = glassColor(c.background);
  const border = glassStroke(c.border);
  const stroke = glassStroke(c.fill);
  const t = item.type;

  const r = (x, y, w, h, f, rx = 0, st = 'none') =>
    `<rect x="${x}" y="${y}" width="${Math.max(0, w)}" height="${Math.max(0, h)}" rx="${rx}" fill="${f}" stroke="${st}" stroke-width="1"/>`;

  if (t === 'scanner') {
    const x = 20 + (item.target?.x ?? 50) * 2.4;
    const y = 25 + (item.target?.y ?? 50) * 1.5;
    let a =
      r(0, 0, 280, 200, bg, 0, 'rgba(255,255,255,0.18)') +
      `<path d="M0 0H${x - 15}V20H0ZM${x + 15} 0H280V200H0V185H265V20H${x + 15}Z" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`;
    for (let n = 0; n < 18; n += 1) {
      a += `<circle cx="${20 + ((n * 67) % 240)}" cy="${25 + ((n * 41) % 145)}" r="${(n % 3) + 1}" fill="${n % 2 ? accent : secondary}"/>`;
    }
    a +=
      `<path d="M${x} 0V${y}H35M${x} ${y}H245" fill="none" stroke="${accent}" stroke-width="8"/>` +
      `<rect x="${x - 19}" y="${y - 19}" width="38" height="38" fill="none" stroke="${border}" stroke-width="3"/>`;
    return `<svg viewBox="0 0 280 200" preserveAspectRatio="none">${a}</svg>`;
  }

  if (t === 'frame') {
    return `<svg viewBox="0 0 200 100" preserveAspectRatio="none"><path d="M0 0H200V60Q200 100 160 100H0Z M25 8V90H155Q190 90 190 60V8Z" fill="${fill}" stroke="${stroke}" stroke-width="1.2" fill-rule="evenodd"/></svg>`;
  }

  if (t === 'readout' || t === 'label') {
    return `<svg viewBox="0 0 ${item.width} ${item.height}" preserveAspectRatio="none">${r(0, 0, item.width, item.height, bg, 4, 'rgba(255,255,255,0.16)')}</svg>`;
  }

  if (t === 'header') {
    return `<svg viewBox="0 0 200 100" preserveAspectRatio="none"><path d="M25 0H200V100H25Q0 100 0 75V25Q0 0 25 0Z" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/></svg>`;
  }

  return `<svg viewBox="0 0 200 100" preserveAspectRatio="none">${r(0, 0, 200, 100, fill, 2, stroke)}</svg>`;
}

export const SHARED_FROSTED_CSS = `
  :host {
    all: initial;
    font-family: 'Segoe UI', Tahoma, Arial, sans-serif;
    color: #ffffff;
  }
  * {
    box-sizing: border-box;
    user-select: none;
  }
  [hidden] {
    display: none !important;
  }
  #stage {
    position: relative;
    width: 100%;
    overflow: hidden;
    border-radius: 14px 14px 0 0;
    border: 1px solid rgba(255, 255, 255, 0.26);
    border-bottom: 0;
    background: rgba(42, 43, 43, 0.76);
    -webkit-backdrop-filter: blur(18px);
    backdrop-filter: blur(18px);
    box-shadow: 0 -14px 54px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.16);
  }
  #board {
    position: relative;
    width: 1920px;
    height: 280px;
    transform-origin: 0 0;
    overflow: hidden;
    background: transparent;
  }
  .part {
    position: absolute;
    transform-origin: center;
  }
  .art {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    z-index: 0;
    transition: filter 0.14s ease;
  }
  .art svg {
    width: 100%;
    height: 100%;
    display: block;
  }
  .caption {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    padding: 6px 10px;
    white-space: pre-wrap;
    overflow: hidden;
    line-height: 1.15;
    pointer-events: none;
    z-index: 3;
    font-family: 'Segoe UI', 'Arial Narrow', Arial, sans-serif;
    letter-spacing: 0.6px;
    color: #ffffff !important;
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.75);
  }
  .readout-live {
    font-family: 'Courier New', monospace !important;
    color: #d0d0d0 !important;
  }
  .btn {
    cursor: pointer;
  }
  .btn:hover .art svg path,
  .btn:hover .art svg rect {
    fill: rgba(255, 255, 255, 0.34);
    stroke: rgba(255, 255, 255, 0.56);
  }
  .btn:active .art,
  .part.flash .art {
    filter: brightness(1.35);
  }
  .part.glow .art svg path,
  .part.glow .art svg rect {
    stroke: rgba(255, 255, 255, 0.72);
  }
  .nf-badge {
    display: inline-block;
    padding: 1px 5px;
    margin-left: 5px;
    border-radius: 3px;
    border: 1px solid rgba(255, 255, 255, 0.32);
    background: rgba(255, 255, 255, 0.1);
    color: #d0d0d0;
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.7px;
    vertical-align: middle;
    text-transform: uppercase;
  }
  .console-close-chip {
    position: absolute;
    right: 14px;
    top: 8px;
    z-index: 30;
    padding: 3px 10px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.28);
    background: rgba(255, 255, 255, 0.08);
    color: #e4e4e4;
    font: 11px/1.3 'Segoe UI', Tahoma, Arial, sans-serif;
    cursor: pointer;
    letter-spacing: 0.5px;
  }
  .console-close-chip:hover {
    background: rgba(255, 255, 255, 0.22);
    border-color: rgba(255, 255, 255, 0.6);
    color: #ffffff;
  }
`;

export function createConsoleDock({ onCloseRequest } = {}) {
  document.getElementById('andromeda-console-dock')?.remove();

  const dock = document.createElement('div');
  dock.id = 'andromeda-console-dock';
  dock.hidden = true;
  dock.style.cssText = [
    'position:fixed',
    'left:50%',
    'bottom:0',
    'transform:translateX(-50%)',
    'z-index:95',
    'pointer-events:auto',
    'width:1920px',
    'max-width:calc(100vw - 12px)',
    'overflow:hidden',
    'display:none'
  ].join(';');

  const shadow = dock.attachShadow({ mode: 'open' });
  const dockStyle = document.createElement('style');
  dockStyle.textContent = `
    :host { display: block; }
    :host([hidden]), [hidden] { display: none !important; }
  `;
  shadow.appendChild(dockStyle);

  const slots = new Map();
  let activeKey = null;
  let disposed = false;
  let currentScale = 1;

  function updateScale() {
    if (disposed) return;
    const availW = Math.max(320, window.innerWidth - 12);
    currentScale = Math.min(1, availW / 1920);
    const widthPx = Math.round(1920 * currentScale);
    const heightPx = Math.round(280 * currentScale);
    dock.style.width = `${widthPx}px`;
    dock.style.height = activeKey ? `${heightPx}px` : '0px';
    dock.style.display = activeKey ? 'block' : 'none';

    for (const slot of slots.values()) {
      slot.onScale?.(currentScale, widthPx, heightPx);
    }

    document.documentElement.style.setProperty(
      '--andromeda-dock-height',
      activeKey ? `${heightPx}px` : '0px'
    );
  }

  function setActive(key) {
    if (disposed) return;
    const next = key && slots.has(key) ? key : null;
    if (next === activeKey) return;

    activeKey = next;
    dock.hidden = !activeKey;
    dock.style.display = activeKey ? 'block' : 'none';

    for (const [k, slot] of slots.entries()) {
      const open = k === activeKey;
      slot.host.hidden = !open;
      slot.host.style.display = open ? 'block' : 'none';
      slot.onVisibilityChange?.(open);
    }

    updateScale();
    window.dispatchEvent(
      new CustomEvent('andromeda:console-changed', {
        detail: { active: activeKey }
      })
    );
  }

  function registerStation(key, { mount, onVisibilityChange, onScale }) {
    const host = document.createElement('div');
    host.hidden = true;
    host.style.cssText = 'width:100%;height:100%;display:none';
    shadow.appendChild(host);

    const slotShadow = host.attachShadow({ mode: 'open' });
    mount(slotShadow, {
      getScale: () => currentScale,
      requestClose: () => {
        if (activeKey === key) setActive(null);
        onCloseRequest?.(key);
      }
    });

    slots.set(key, { host, onVisibilityChange, onScale });
    updateScale();
  }

  // Stop canvas/galaxy mouse interaction from leaking through open consoles.
  const stopPointer = event => {
    unlockConsoleAudio();
    event.stopPropagation();
  };
  for (const type of ['pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu']) {
    dock.addEventListener(type, stopPointer);
  }
  dock.addEventListener('wheel', event => event.stopPropagation(), { passive: true });
  window.addEventListener('resize', updateScale);

  document.body.appendChild(dock);
  updateScale();

  return {
    registerStation,
    setActive,
    getActive: () => activeKey,
    toggle(key) {
      setActive(activeKey === key ? null : key);
    },
    close() {
      setActive(null);
    },
    getScale: () => currentScale,
    dispose() {
      if (disposed) return;
      disposed = true;
      window.removeEventListener('resize', updateScale);
      document.documentElement.style.removeProperty('--andromeda-dock-height');
      dock.remove();
    }
  };
}
