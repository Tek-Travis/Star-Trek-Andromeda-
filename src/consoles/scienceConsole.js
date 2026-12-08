import { ship, GALAXY_RADIUS, TILT_Y } from '../state.js';
import { getDiscoveryRecords } from '../navigation.js';
import { getSolarSystemStore, SYSTEM_IDS } from '../solarSystemStore.js';
import { systemExtent } from '../solarSystemGenerator.js';
import {
  getSystemClassification,
  getSystemSignalSurvey,
  getPlanetSurvey
} from '../andromedaData.js';
import { recordScienceScan } from '../diplomacy.js';
import {
  SHARED_FROSTED_CSS,
  CONSOLE_SFX,
  renderGlassArtwork,
  unlockConsoleAudio
} from './lcarsHost.js';

const PARTS = [
  { id: 'part-43f19b6e', type: 'frame', label: 'RIGHT PANEL FRAME', left: 1440, top: 10, width: 480, height: 330, angle: 0, flipX: 1, flipY: -1, readable: true, text: '', fontSize: 18, justify: 'flex-end', align: 'center', colors: { fill: '#999999' } },
  { id: 'part-9b014233', type: 'frame', label: 'LEFT PANEL FRAME', left: 0, top: 10, width: 480, height: 330, angle: 0, flipX: -1, flipY: -1, readable: true, text: '', fontSize: 18, justify: 'flex-end', align: 'center', colors: { fill: '#999999' } },
  { id: 'part-8421752f', type: 'rect', label: 'SCIENCE PANEL HEADER', left: 475, top: 10, width: 965, height: 30, angle: 0, flipX: 1, flipY: 1, readable: true, text: 'SCIENCE STATION · DISCOVERED GALAXY ARCHIVE', fontSize: 15, justify: 'center', align: 'center', colors: { fill: '#999999' } },
  { id: 'part-09550362', type: 'scanner', label: 'LIVE SCIENCE SENSOR SCANNER', left: 955, top: -260, width: 245, height: 840, angle: 270, flipX: 1, flipY: -1, readable: true, text: '', fontSize: 18, justify: 'flex-end', align: 'center', colors: { fill: '#999999', accent: '#555555', secondary: '#cccccc', background: '#000000', border: '#999999' }, target: { x: 50, y: 50 } },
  { id: 'part-50f88136', type: 'header', label: 'SENSOR SCAN BUTTON', left: 1495, top: 150, width: 395, height: 70, angle: 0, flipX: -1, flipY: 1, readable: true, text: 'SENSOR SCAN', fontSize: 15, justify: 'center', align: 'flex-end', colors: { fill: '#555555' } },
  { id: 'part-67eac3e2', type: 'header', label: 'LONG RANGE SENSORS BUTTON', left: 1640, top: 60, width: 185, height: 30, angle: 0, flipX: -1, flipY: 1, readable: true, text: 'LONG RANGE · DISCOVERED', fontSize: 12, justify: 'center', align: 'flex-end', colors: { fill: '#cccccc' } },
  { id: 'part-bc8a968a', type: 'readout', label: 'NUMBER READOUT 1', left: 1510, top: 50, width: 120, height: 85, angle: 0, flipX: 1, flipY: 1, readable: true, text: 'LR 25.0LY\nMODE STAR\nTGTS 000', fontSize: 12, justify: 'flex-end', align: 'flex-start', readout: true, colors: { background: '#000000' } },
  { id: 'part-c77d493d', type: 'rect', label: 'SENSOR SCAN INFORMATION PANEL', left: 115, top: 40, width: 530, height: 240, angle: 0, flipX: 1, flipY: 1, readable: true, text: 'SENSOR SCAN TARGET INFORMATION', fontSize: 13, justify: 'center', align: 'flex-start', colors: { fill: '#cccccc' } },
  { id: 'part-448fc7ce', type: 'header', label: 'SHORT RANGE SENSORS BUTTON', left: 1640, top: 100, width: 185, height: 30, angle: 0, flipX: -1, flipY: 1, readable: true, text: 'SHORT RANGE · SYSTEM', fontSize: 12, justify: 'center', align: 'flex-end', colors: { fill: '#cccccc' } },
  { id: 'part-214f062c', type: 'rect', label: 'GEOLOGICAL SENSOR SCAN BUTTON', left: 1525, top: 230, width: 110, height: 35, angle: 0, flipX: 1, flipY: 1, readable: true, text: 'GEO', fontSize: 13, justify: 'center', align: 'center', colors: { fill: '#cccccc' } },
  { id: 'part-7825985c', type: 'rect', label: 'METEOROLOGICAL SENSOR SCAN BUTTON', left: 1640, top: 230, width: 110, height: 35, angle: 0, flipX: 1, flipY: 1, readable: true, text: 'MET', fontSize: 13, justify: 'center', align: 'center', colors: { fill: '#cccccc' } },
  { id: 'part-2eb88282', type: 'rect', label: 'BIOLOGICAL SENSOR SCAN BUTTON', left: 1755, top: 230, width: 110, height: 35, angle: 0, flipX: 1, flipY: 1, readable: true, text: 'BIO', fontSize: 13, justify: 'center', align: 'center', colors: { fill: '#cccccc' } },
  { id: 'part-2c5acc8e', type: 'readout', label: 'NUMBER READOUT 2', left: 50, top: 85, width: 50, height: 170, angle: 0, flipX: 1, flipY: 1, readable: true, text: '11023\n11402\n11781', fontSize: 13, justify: 'flex-end', align: 'flex-start', readout: true, colors: { background: '#000000' } }
];

const CONSOLE_CSS = `
  ${SHARED_FROSTED_CSS}
  .part .bar {
    position: absolute;
    left: 0;
    top: 0;
    height: 100%;
    z-index: 1;
    pointer-events: none;
    background: rgba(255, 165, 65, 0.55);
    width: 0;
  }
  #ip {
    position: absolute;
    left: 58px;
    top: 32px;
    right: 12px;
    bottom: 12px;
    z-index: 10;
    background: rgba(16, 19, 22, 0.72);
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-left: 3px solid rgba(255, 190, 95, 0.85);
    border-radius: 6px;
    color: #ececec;
    pointer-events: auto;
    font: 12.5px/1.38 'Segoe UI', Arial, sans-serif;
    letter-spacing: 0.3px;
    padding: 8px 10px 10px;
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: thin;
    scrollbar-color: rgba(255, 255, 255, 0.35) transparent;
    cursor: default;
    outline: none;
    user-select: text;
  }
  #ip .hd {
    color: #ffd584;
    margin: 8px 0 4px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.16);
    font-weight: 600;
    font-size: 11px;
    letter-spacing: 1px;
    text-transform: uppercase;
  }
  #ip .hd:first-child { margin-top: 0; }
  #ip .kv {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    border-bottom: 1px dotted rgba(255, 255, 255, 0.14);
    padding: 2px 0;
  }
  #ip .kv span { color: #b6d9f8; }
  #ip .kv b { color: #ffffff; text-align: right; font-weight: 500; }
  #ip .row {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 2px 8px;
    padding: 4px 6px;
    margin: 3px 0;
    border-left: 3px solid rgba(153, 204, 255, 0.65);
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.06);
    cursor: pointer;
  }
  #ip .row.m { margin-left: 14px; border-left-color: rgba(255, 255, 255, 0.25); }
  #ip .row:hover { background: rgba(255, 255, 255, 0.2); }
  #ip .row span { color: #ffffff; flex: 1; font-weight: 500; }
  #ip .row i { color: #b6d9f8; font-style: normal; }
  #ip .row em { color: #ffd584; font-style: normal; min-width: 62px; text-align: right; }
  #ip .sub { width: 100%; color: #c4c4c4; font-size: 11px; }
  #ip .back,
  #ip .tab {
    display: inline-block;
    padding: 2px 10px;
    margin: 0 5px 6px 0;
    background: rgba(255, 255, 255, 0.14);
    border: 1px solid rgba(255, 255, 255, 0.28);
    color: #ffffff;
    border-radius: 6px;
    cursor: pointer;
    font-weight: 600;
    font-size: 11px;
  }
  #ip .tab.on {
    background: rgba(255, 170, 65, 0.42);
    border-color: rgba(255, 210, 120, 0.85);
  }
  #ip .go {
    display: block;
    margin: 7px 0;
    padding: 6px 8px;
    background: rgba(153, 204, 255, 0.24);
    border: 1px solid rgba(153, 204, 255, 0.55);
    color: #ffffff;
    border-radius: 6px;
    cursor: pointer;
    font-weight: 600;
    text-align: center;
  }
  #ip .back:hover, #ip .tab:hover, #ip .go:hover {
    background: rgba(255, 255, 255, 0.28);
  }
  #ip .dim { color: #9c9c9c; }
  #ip .warn { color: #ff9c8a; }
  #ip .ok { color: #90f2b0; }
  #ip .line { color: #c2e0fc; margin-bottom: 4px; }
`;

const LY_SCALE = GALAXY_RADIUS / 110000; // ~8.636 galaxy units per LY across ~220k LY diameter
const STAR_COLORS = {
  M: '#ff8866',
  K: '#ffb86b',
  G: '#ffee77',
  F: '#ffffcc',
  A: '#cce6ff',
  D: '#ffffff',
  O: '#aaccff',
  B: '#bbd8ff'
};
const PLANET_COLORS = {
  'Class M': '#44ccff',
  'Class K': '#77dd77',
  'Class L': '#aa99cc',
  'Class H': '#ddaa66',
  'Class D': '#aaaaaa',
  'Class Y': '#ff7733',
  'Class P': '#cceeff',
  'Gas Giant': '#ddaa77',
  'Ice Giant': '#66aaff'
};

export function createScienceConsole() {
  let root = null;
  let board = null;
  let stage = null;
  let ip = null;
  let cv = null;
  let g = null;
  let pbar = null;
  let visible = false;
  let rafId = null;
  let scanInterval = null;
  let readoutInterval = null;

  let W = 835;
  let H = 200;
  let CX = W / 2;
  let CY = H / 2;

  const partMap = new Map();
  let envState = { environment: 'galaxy', systemID: null };
  let lastGalaxyPos = { x: ship.x, y: ship.y };
  let galaxyMapCanvas = null;
  let galaxyMapSig = '';
  let onEnvChanged = null;
  let onNavChanged = null;
  let onSceneReady = null;

  const st = {
    range: 25,
    mode: null,
    busy: false,
    stack: [],
    target: null,
    focusPlanet: null,
    mx: -1,
    my: -1,
    scanP: 0,
    tx: 50,
    ty: 50,
    hover: null,
    hdrTimer: null
  };

  const bgStars = Array.from({ length: 70 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: Math.random() * 1.1 + 0.3,
    a: Math.random() * 0.35 + 0.1,
    p: Math.random() * 6.28
  }));

  const kv = (k, v) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`;
  const hd = t => `<div class="hd">${t}</div>`;
  const row = (go, l, m, r, sub = '', cls = '') =>
    `<div class="row ${cls}" data-go="${go}"><span>${l}</span><i>${m}</i><em>${r}</em>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;

  function galaxyShipCoords() {
    if (envState.environment !== 'solar-system') {
      lastGalaxyPos = { x: ship.x, y: ship.y };
      return lastGalaxyPos;
    }
    if (envState.systemID) {
      const rec = getDiscoveryRecords().find(r => r.systemID === envState.systemID);
      if (rec) return { x: rec.x, y: rec.y };
    }
    return lastGalaxyPos;
  }

  function setTint(part, fillRgba, strokeRgba = null) {
    if (!part) return;
    part.querySelectorAll('svg path, svg rect').forEach(el => {
      if (!el.dataset.origFill) el.dataset.origFill = el.getAttribute('fill') || '';
      if (!el.dataset.origStroke) el.dataset.origStroke = el.getAttribute('stroke') || '';
      el.setAttribute('fill', fillRgba || el.dataset.origFill);
      el.setAttribute('stroke', strokeRgba || el.dataset.origStroke);
    });
  }

  function ensureGalaxyMapCanvas(discoveredList) {
    const sig = `${W}x${H}:${discoveredList.map(d => d.t?.systemID || d.systemID).join(',')}`;
    if (galaxyMapCanvas && galaxyMapSig === sig) return galaxyMapCanvas;
    const capFn = typeof window !== 'undefined' ? window.__andromedaCaptureGalaxyMap : null;
    if (typeof capFn !== 'function') return null;
    const captured = capFn({
      width: W,
      height: H,
      discoveredIDs: discoveredList.map(d => d.t?.systemID || d.systemID)
    });
    if (captured) {
      galaxyMapCanvas = captured;
      galaxyMapSig = sig;
    }
    return galaxyMapCanvas;
  }

  function msg(t) {
    const hdr = partMap.get('SCIENCE PANEL HEADER');
    if (!hdr) return;
    const cap = hdr.querySelector('.caption');
    cap.textContent = t;
    clearTimeout(st.hdrTimer);
    st.hdrTimer = setTimeout(() => {
      cap.textContent = 'SCIENCE STATION · DISCOVERED GALAXY ARCHIVE';
    }, 2600);
  }

  function discoveredSystems() {
    const records = getDiscoveryRecords();
    const store = getSolarSystemStore();
    const gPos = galaxyShipCoords();
    return records
      .filter(r => SYSTEM_IDS.includes(r.systemID))
      .map(r => {
        const sys = store.get(r.systemID);
        const dx = r.x - gPos.x;
        const dy = r.y - gPos.y;
        const distUnits = Math.hypot(dx, dy);
        const distLY = distUnits / LY_SCALE;
        const az = (Math.round((Math.atan2(dy, dx) * 180) / Math.PI) + 360) % 360;
        return {
          systemID: r.systemID,
          x: r.x,
          y: r.y,
          discoveredAt: r.discoveredAt,
          distUnits,
          distLY,
          az,
          system: sys
        };
      })
      .sort((a, b) => a.distUnits - b.distUnits);
  }

  function currentLocalSystem() {
    const store = getSolarSystemStore();
    if (envState.environment === 'solar-system' && envState.systemID) {
      return { systemID: envState.systemID, system: store.get(envState.systemID), inSystem: true };
    }
    const near = discoveredSystems()[0];
    if (near && near.distUnits <= GALAXY_RADIUS * 0.025) {
      return { systemID: near.systemID, system: near.system, inSystem: false };
    }
    return null;
  }

  function refreshButtons() {
    const lrB = partMap.get('LONG RANGE SENSORS BUTTON');
    const srB = partMap.get('SHORT RANGE SENSORS BUTTON');
    const geoB = partMap.get('GEOLOGICAL SENSOR SCAN BUTTON');
    const metB = partMap.get('METEOROLOGICAL SENSOR SCAN BUTTON');
    const bioB = partMap.get('BIOLOGICAL SENSOR SCAN BUTTON');
    const r1 = partMap.get('NUMBER READOUT 1');

    setTint(lrB, st.range === 25 ? 'rgba(255, 165, 65, 0.4)' : null);
    lrB?.classList.toggle('glow', st.range === 25);
    setTint(srB, st.range === 5 ? 'rgba(255, 165, 65, 0.4)' : null);
    srB?.classList.toggle('glow', st.range === 5);

    [
      [geoB, 'GEO'],
      [metB, 'MET'],
      [bioB, 'BIO']
    ].forEach(([b, m]) => {
      setTint(b, st.mode === m ? 'rgba(255, 165, 65, 0.4)' : null);
      b?.classList.toggle('glow', st.mode === m);
    });

    const lrList = discoveredSystems();
    const local = currentLocalSystem();
    const n = st.range === 25 ? lrList.length : local ? local.system.planets.length + 1 : 0;
    if (r1) {
      r1.querySelector('.caption').textContent =
        `${st.range === 25 ? 'LR DISC' : 'SR SYS'}\nMODE ${st.mode || 'STAR'}\nTGTS ${String(n).padStart(3, '0')}`;
    }
  }

  function renderTagBlock(tags) {
    if (!tags || !tags.length) return '<div class="dim">NO NOTABLE SENSOR TAGS DETECTED</div>';
    return tags
      .map(t => {
        const stars = '★'.repeat(t.rarity) + '☆'.repeat(Math.max(0, 5 - t.rarity));
        return (
          `<div class="row" style="cursor:default">` +
          `<span><b>[${t.id}]</b> ${t.name}</span><i>RARITY ${t.rarity} (${stars})</i><em>${t.value ? t.value + ' CR' : 'FACTION'}</em>` +
          `<div class="sub">${t.summary} · Collect: ${t.collection} · Hazard: ${t.hazard}</div>` +
          `</div>`
        );
      })
      .join('');
  }

  function renderStarDetails(entry, shortRange) {
    const s = entry.system;
    const starColor = s.star?.type || 'G';
    const cls = getSystemClassification(entry.systemID);
    const sig = getSystemSignalSurvey(entry.systemID, s);
    let h =
      `<span class="back" data-go="back">&#9664; BACK</span>` +
      hd(`${entry.systemID} · ${shortRange ? 'SHORT RANGE SYSTEM SURVEY' : 'LONG RANGE ARCHIVE'}`);
    h +=
      kv('DESIGNATION', entry.systemID) +
      kv('SECTOR CONTROL', cls.label) +
      kv('SPECTRAL CLASS', `${starColor} (${s.star?.radius ? Math.round(s.star.radius) + ' U' : 'STD'})`) +
      kv('DISCOVERED', new Date(entry.discoveredAt).toLocaleString()) +
      (shortRange
        ? kv('SECTOR STATUS', envState.environment === 'solar-system' ? 'INSIDE SYSTEM' : 'APPROACH PROXIMITY')
        : kv('DISTANCE FROM SHIP', `${entry.distLY.toFixed(1)} LY · BRG ${entry.az}°`)) +
      kv('PLANETS', s.planets.length) +
      kv('ASTEROID BELTS', s.asteroidFields.length);

    h += hd('PLANETARY BODIES');
    if (!s.planets.length) {
      h += '<div class="dim">NO PLANETS IN THIS SYSTEM</div>';
    } else {
      s.planets.forEach((p, idx) => {
        const moons = p.moons?.length || 0;
        const survey = getPlanetSurvey(entry.systemID, p, idx);
        const modeHint = st.mode === 'GEO'
          ? survey.geo.tags.map(t => t.name).join(', ')
          : st.mode === 'MET'
            ? `${survey.met.surfaceTempK} · ${survey.met.atmosphere}`
            : st.mode === 'BIO'
              ? survey.bio.habitableClass
              : `${moons} MOON${moons === 1 ? '' : 'S'}${p.ring ? ' · RINGED' : ''}`;
        h += row(
          `b:${entry.systemID}:${idx}:${st.mode || ''}`,
          p.name || `${entry.systemID} ${idx + 1}`,
          p.type || 'PLANET',
          `${Math.round(p.orbitRadius)} U`,
          modeHint
        );
      });
    }

    if (s.asteroidFields.length) {
      h += hd('ASTEROID FIELDS');
      s.asteroidFields.forEach((f, idx) => {
        h += kv(`BELT ${idx + 1}`, `ORBIT ~${Math.round(f.innerRadius || 0)}–${Math.round(f.outerRadius || 0)} U`);
      });
    }

    h += hd('SUBSPACE SIGNALS & SENSOR TAGS');
    h +=
      kv('SIGNAL TYPE', sig.signalType) +
      kv('SOURCE', sig.source) +
      kv('FREQUENCY', `${sig.frequency} · ${sig.encryption}`) +
      `<div class="dim" style="margin:4px 0">${sig.notes}</div>` +
      renderTagBlock([sig.anomalyTag]);
    h += `<div class="dim" style="margin-top:6px">Navigation via Galaxy Map clicks or WASD (Warp from Science is disabled).</div>`;
    return h;
  }

  function renderBodyDetails(systemID, planetIndex, sec) {
    const store = getSolarSystemStore();
    const sys = store.get(systemID);
    const p = sys.planets[planetIndex];
    if (!p) return renderIntro();

    const activeSec = sec || st.mode || 'OVERVIEW';
    const survey = getPlanetSurvey(systemID, p, planetIndex);

    const tabsHTML = ['OVERVIEW', 'GEO', 'MET', 'BIO']
      .map(
        t =>
          `<span class="tab ${t === activeSec ? 'on' : ''}" data-go="b:${systemID}:${planetIndex}:${t === 'OVERVIEW' ? '' : t}">${t}</span>`
      )
      .join('');

    let h = `<span class="back" data-go="back">&#9664; BACK</span>${tabsHTML}${hd(`${p.name || systemID + ' ' + (planetIndex + 1)}`)}`;

    if (activeSec === 'OVERVIEW') {
      h +=
        kv('PARENT SYSTEM', systemID) +
        kv('CLASSIFICATION', p.type || 'PLANETARY BODY') +
        kv('ORBIT RADIUS', `${Math.round(p.orbitRadius)} UNITS`) +
        kv('BODY RADIUS', `${Math.round(p.radius)} UNITS`) +
        kv('RING SYSTEM', p.ring ? 'PRESENT' : 'NONE') +
        kv('MOONS', p.moons?.length || 0);
      h += hd('PLANETARY SENSOR TAG');
      h += renderTagBlock([survey.planetTag]);
      if (p.moons?.length) {
        h += hd('MOONS');
        p.moons.forEach((m, mi) => {
          h += kv(m.name || `MOON ${mi + 1}`, `RADIUS ${Math.round(m.radius || 0)} U · ORBIT ${Math.round(m.orbitRadius || 0)} U`);
        });
      }
      return h;
    }

    if (activeSec === 'GEO') {
      h +=
        hd('GEOLOGICAL SURVEY') +
        kv('CRUST & TECTONICS', survey.geo.crust) +
        kv('SURFACE GRAVITY', survey.geo.gravityG) +
        kv('MAGNETOSPHERE', survey.geo.magneticField) +
        hd('MINERAL & MATERIAL SENSOR TAGS') +
        renderTagBlock(survey.geo.tags);
      return h;
    }

    if (activeSec === 'MET') {
      h +=
        hd('METEOROLOGICAL SURVEY') +
        kv('ATMOSPHERE', survey.met.atmosphere) +
        kv('TEMPERATURE', survey.met.surfaceTempK) +
        kv('PRESSURE', survey.met.pressureAtm) +
        kv('WIND VELOCITY', survey.met.windSpeed) +
        kv('HAZARD LEVEL', survey.met.weatherHazard);
      return h;
    }

    h +=
      hd('BIOLOGICAL & EXOBIOLOGY SURVEY') +
      kv('BIOSPHERE', survey.bio.status) +
      kv('HABITABILITY', survey.bio.habitableClass) +
      kv('SETTLEMENTS', survey.bio.settlementNote) +
      hd('FLORA & FAUNA SENSOR TAGS') +
      renderTagBlock(survey.bio.tags);
    return h;
  }

  function listRows() {
    let h = '';
    if (st.range === 25) {
      const list = discoveredSystems();
      h += hd(`DISCOVERED SYSTEMS (${list.length} / 25)`);
      if (!list.length) {
        return h + '<div class="warn">NO SYSTEMS DISCOVERED YET. APPROACH A STAR ON THE GALAXY MAP TO DISCOVER IT.</div>';
      }
      list.forEach(entry => {
        const cls = getSystemClassification(entry.systemID);
        const ownerTag = cls.inhabited ? cls.faction.name : 'Uninhabited';
        h += row(
          `sel:s:${entry.systemID}`,
          `&#9733; ${entry.systemID}`,
          `CLASS ${entry.system.star?.type || 'G'}`,
          `${entry.distLY.toFixed(1)} LY`,
          `${ownerTag} · ${entry.system.planets.length} PLANETS · BRG ${entry.az}°`
        );
      });
      return h;
    }

    const local = currentLocalSystem();
    if (!local) {
      return (
        hd('SHORT RANGE SENSORS') +
        '<div class="warn">SHIP IS IN INTERSTELLAR SPACE. ENTER A DISCOVERED SOLAR SYSTEM FOR SHORT RANGE BODY TARGETING.</div>'
      );
    }

    h += hd(`SYSTEM TARGETS · ${local.systemID}`);
    h += row(`sel:s:${local.systemID}`, `&#9733; ${local.systemID} STAR`, `CLASS ${local.system.star?.type || 'G'}`, 'STAR');
    local.system.planets.forEach((p, idx) => {
      const moons = p.moons?.length || 0;
      h += row(
        `sel:b:${local.systemID}:${idx}`,
        p.name || `${local.systemID} ${idx + 1}`,
        p.type || 'PLANET',
        `${Math.round(p.orbitRadius)} U`,
        `${moons} MOON${moons === 1 ? '' : 'S'}`
      );
    });
    return h;
  }

  function renderIntro() {
    const modeLabel = st.mode ? `${st.mode} TELEMETRY` : 'STELLAR / PLANETARY';
    let h = hd(st.range === 25 ? 'LONG RANGE · DISCOVERED GALAXY SYSTEMS' : 'SHORT RANGE · LOCAL SYSTEM SENSORS');
    h +=
      `<div class="line">1. CLICK A DISCOVERED TARGET IN THE RADAR OR LIST BELOW.</div>` +
      `<div class="line">2. PRESS <b>SENSOR SCAN</b> TO COMPILE TARGET REPORT &amp; SENSOR TAGS.</div>` +
      `<div class="dim" style="margin-bottom:4px">ACTIVE MODE: ${modeLabel}</div>`;
    return h + listRows();
  }

  function renderLock() {
    const t = st.target;
    const modeLabel = st.mode ? `${st.mode} TELEMETRY` : 'OVERVIEW';
    let h = hd(`TARGET LOCKED · ${modeLabel}`);
    if (t.type === 's') {
      const entry = discoveredSystems().find(d => d.systemID === t.systemID);
      if (!entry) return renderIntro();
      const cls = getSystemClassification(entry.systemID);
      h +=
        kv('SYSTEM', entry.systemID) +
        kv('SECTOR CONTROL', cls.label) +
        kv('STAR CLASS', entry.system.star?.type || 'G') +
        kv('DISTANCE', `${entry.distLY.toFixed(1)} LY · BRG ${entry.az}°`) +
        kv('PLANETS', entry.system.planets.length);
    } else {
      const local = currentLocalSystem();
      const p = local?.system?.planets?.[t.index];
      if (!p) return renderIntro();
      const survey = getPlanetSurvey(t.systemID, p, t.index);
      h +=
        kv('BODY', p.name || `${t.systemID} ${t.index + 1}`) +
        kv('TYPE', p.type || 'PLANET') +
        kv('ORBIT RADIUS', `${Math.round(p.orbitRadius)} U`);
      if (st.mode === 'GEO') {
        h += kv('CRUST', survey.geo.crust) + kv('GRAVITY', survey.geo.gravityG);
      } else if (st.mode === 'MET') {
        h += kv('ATMOSPHERE', survey.met.atmosphere) + kv('TEMP', survey.met.surfaceTempK);
      } else if (st.mode === 'BIO') {
        h += kv('BIOSPHERE', survey.bio.status) + kv('HABITABILITY', survey.bio.habitableClass);
      }
    }
    h += `<span class="go" data-go="scan">&#9658; RUN SENSOR SCAN</span>`;
    return h;
  }

  function show(html) {
    if (!ip) return;
    ip.innerHTML = html;
    ip.scrollTop = 0;
  }

  function render() {
    const top = st.stack[st.stack.length - 1];
    if (top) {
      if (top.type === 's') {
        const entry = discoveredSystems().find(d => d.systemID === top.systemID);
        if (entry) {
          show(renderStarDetails(entry, st.range === 5));
          return;
        }
      } else {
        show(renderBodyDetails(top.systemID, top.index, top.sec));
        return;
      }
    }
    show(st.target ? renderLock() : renderIntro());
  }

  function selectTarget(t) {
    if (st.busy) { CONSOLE_SFX.deny(); return; }
    st.target = t;
    st.stack = [];
    st.focusPlanet = t.type === 'b' ? t.index : null;
    CONSOLE_SFX.select();
    render();
    msg(t.type === 's' ? `LOCKED: ${t.systemID}` : `LOCKED: PLANET ${t.index + 1}`);
  }

  function doScan() {
    if (st.busy) { CONSOLE_SFX.deny(); return; }
    if (!st.target) {
      CONSOLE_SFX.deny();
      msg('SELECT A DISCOVERED TARGET FIRST');
      show(hd('NO TARGET LOCKED') + '<div class="warn">CLICK A TARGET ON THE RADAR OR LIST FIRST.</div>' + listRows());
      return;
    }

    st.busy = true;
    st.scanP = 0;
    CONSOLE_SFX.scanStart();
    const scanBtn = partMap.get('SENSOR SCAN BUTTON');
    const tg = st.target;
    const label = tg.type === 's' ? tg.systemID : `${tg.systemID} PLANET ${tg.index + 1}`;
    msg(`SCANNING ${label}`);
    show(hd('SENSOR SCAN IN PROGRESS') + `<div class="line">&gt; ACQUIRING ${label} ...</div>`);

    const dur = st.range === 25 ? 1800 : 1200;
    const t0 = performance.now();
    clearInterval(scanInterval);
    scanInterval = setInterval(() => {
      const p = Math.min(1, (performance.now() - t0) / dur);
      st.scanP = p;
      if (pbar) pbar.style.width = `${p * 100}%`;
      if (scanBtn) scanBtn.querySelector('.caption').textContent = `SCANNING ${Math.round(p * 100)}%`;
      CONSOLE_SFX.scanTick();
      if (p >= 1) {
        clearInterval(scanInterval);
        scanInterval = null;
        st.busy = false;
        if (pbar) pbar.style.width = '0%';
        if (scanBtn) scanBtn.querySelector('.caption').textContent = 'SENSOR SCAN';
        const scanKey = tg.type === 's' ? `s:${tg.systemID}` : `b:${tg.systemID}:${tg.index}`;
        const scanResult = recordScienceScan(scanKey, label);
        st.stack = tg.type === 's'
          ? [{ type: 's', systemID: tg.systemID }]
          : [{ type: 'b', systemID: tg.systemID, index: tg.index, sec: st.mode || '' }];
        render();
        CONSOLE_SFX.scanDone();
        msg(
          scanResult.firstScan
            ? `SURVEY LOGGED · ${label} (+${scanResult.reward} CR)`
            : `SCAN COMPLETE · ${label}`
        );
      }
    }, 90);
  }

  function drawShipMarker(x, y, angle, label = 'SHIP') {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.fillStyle = '#99ccff';
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(7, 0);
    g.lineTo(-5, -4);
    g.lineTo(-3, 0);
    g.lineTo(-5, 4);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();

    g.fillStyle = '#b6d9f8';
    g.font = '600 9px Segoe UI, Arial';
    const tw = g.measureText(label).width;
    const lx = Math.max(6, Math.min(W - tw - 6, x + 9));
    const ly = Math.max(22, Math.min(H - 6, y + 3));
    g.fillText(label, lx, ly);
  }

  function radarTargets(t) {
    const out = [];
    const mapR = Math.max(40, Math.min(CX - 22, CY - 15));

    if (st.range === 25) {
      const list = discoveredSystems();
      const scale = mapR / GALAXY_RADIUS;
      list.forEach(entry => {
        const x = CX + entry.x * scale;
        const y = CY + entry.y * scale;
        out.push({
          t: { type: 's', systemID: entry.systemID },
          x,
          y,
          r: 9,
          dotR: 3.6,
          name: entry.systemID,
          sub: `${entry.distLY.toFixed(1)} LY · ${entry.system.planets.length}P`,
          color: STAR_COLORS[entry.system.star?.type] || '#ffee77'
        });
      });
      return out;
    }

    const local = currentLocalSystem();
    if (!local) return out;

    const sys = local.system;
    const extent = Math.max(5000, systemExtent(sys) * 1.06);
    const scale = mapR / extent;

    out.push({
      t: { type: 's', systemID: local.systemID },
      x: CX,
      y: CY,
      r: 13,
      dotR: Math.max(4.5, Math.min(13, (sys.star?.radius || 40000) * scale)),
      name: local.systemID,
      sub: `STAR ${sys.star?.type || 'G'}`,
      color: sys.star?.color || STAR_COLORS[sys.star?.type] || '#ffee77'
    });

    sys.planets.forEach((p, idx) => {
      const orbitPx = (p.orbitRadius || 100) * scale;
      const ang = (p.phase || 0) + t * (p.orbitSpeed || 0);
      const px = CX + Math.cos(ang) * orbitPx;
      const py = CY + Math.sin(ang) * orbitPx;
      const dotR = Math.max(2.6, Math.min(6.5, (p.radius || 4000) * scale * 2.4));
      out.push({
        t: { type: 'b', systemID: local.systemID, index: idx },
        x: px,
        y: py,
        r: Math.max(8, dotR + 4),
        dotR,
        name: p.name || `${local.systemID} ${idx + 1}`,
        sub: p.type || 'PLANET',
        color: p.colorA || PLANET_COLORS[p.type] || '#99ccff',
        orbitPx,
        planet: p,
        sysScale: scale
      });
    });
    return out;
  }

  function frame() {
    if (!visible || !g) {
      rafId = null;
      return;
    }
    const t = performance.now() / 1000;
    const mapR = Math.max(40, Math.min(CX - 22, CY - 15));
    g.clearRect(0, 0, W, H);

    const list = radarTargets(t);
    const mapImg = st.range === 25 ? ensureGalaxyMapCanvas(list) : null;

    if (st.range !== 25 || !mapImg) {
      bgStars.forEach(s => {
        g.fillStyle = `rgba(210, 225, 255, ${s.a * (0.6 + 0.4 * Math.sin(t + s.p))})`;
        g.fillRect(s.x * W, s.y * H, s.r, s.r);
      });
    }

    if (st.range === 25) {
      // Real Three.js overhead Andromeda Galaxy Map (discovered systems only)
      if (mapImg) {
        g.save();
        g.globalAlpha = 0.94;
        g.drawImage(mapImg, 0, 0, W, H);
        g.restore();
      } else {
        const diskGrad = g.createRadialGradient(CX, CY, 0, CX, CY, mapR);
        diskGrad.addColorStop(0, 'rgba(251, 195, 131, 0.58)');
        diskGrad.addColorStop(0.14, 'rgba(233, 150, 141, 0.28)');
        diskGrad.addColorStop(0.55, 'rgba(65, 115, 235, 0.14)');
        diskGrad.addColorStop(1, 'rgba(25, 45, 110, 0.02)');
        g.fillStyle = diskGrad;
        g.beginPath();
        g.arc(CX, CY, mapR, 0, Math.PI * 2);
        g.fill();
      }

      // Range & outer boundary circles + core exclusion zone
      g.strokeStyle = 'rgba(130, 195, 165, 0.22)';
      g.lineWidth = 1;
      [0.35, 0.7, 1].forEach(f => {
        g.beginPath();
        g.arc(CX, CY, mapR * f, 0, Math.PI * 2);
        g.stroke();
      });

      g.save();
      g.setLineDash([3, 3]);
      g.strokeStyle = 'rgba(255, 200, 120, 0.45)';
      g.beginPath();
      g.arc(CX, CY, mapR * 0.13, 0, Math.PI * 2);
      g.stroke();
      g.restore();

      // Crosshairs across full scanner
      g.strokeStyle = 'rgba(40, 114, 146, 0.35)';
      g.beginPath();
      g.moveTo(CX - mapR - 14, CY);
      g.lineTo(CX + mapR + 14, CY);
      g.moveTo(CX, 8);
      g.lineTo(CX, H - 8);
      g.stroke();

      // Sweeping sensor beam
      const sw = t * 0.65;
      g.strokeStyle = 'rgba(153, 204, 255, 0.28)';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(CX, CY);
      g.lineTo(CX + Math.cos(sw) * mapR, CY + Math.sin(sw) * mapR);
      g.stroke();

      // Plot live ship in Andromeda coordinates
      const gPos = galaxyShipCoords();
      const shipScale = mapR / GALAXY_RADIUS;
      const sx = CX + gPos.x * shipScale;
      const sy = CY + gPos.y * shipScale;
      const visualHeading = Math.atan2(Math.sin(ship.angle) / TILT_Y, Math.cos(ship.angle));
      drawShipMarker(sx, sy, visualHeading, 'CAUSALITY');
    } else {
      // Scaled-down Solar System Map
      const local = currentLocalSystem();
      if (!local) {
        g.strokeStyle = 'rgba(40, 114, 146, 0.35)';
        g.lineWidth = 1;
        [0.35, 0.7, 1].forEach(f => {
          g.beginPath();
          g.arc(CX, CY, mapR * f, 0, Math.PI * 2);
          g.stroke();
        });
        const visualHeading = Math.atan2(Math.sin(ship.angle) / TILT_Y, Math.cos(ship.angle));
        drawShipMarker(CX, CY, visualHeading, 'INTERSTELLAR');
      } else {
        const sys = local.system;
        const extent = Math.max(5000, systemExtent(sys) * 1.06);
        const sysScale = mapR / extent;

        // Crosshairs
        g.strokeStyle = 'rgba(40, 114, 146, 0.28)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(CX - mapR - 12, CY);
        g.lineTo(CX + mapR + 12, CY);
        g.moveTo(CX, 8);
        g.lineTo(CX, H - 8);
        g.stroke();

        // Asteroid belt bands
        (sys.asteroidFields || []).forEach(field => {
          const innerR = Math.max(4, field.innerRadius * sysScale);
          const outerR = Math.max(innerR + 2, field.outerRadius * sysScale);
          g.save();
          g.strokeStyle = field.color || 'rgba(180, 170, 155, 0.45)';
          g.globalAlpha = 0.28;
          g.lineWidth = Math.max(1.5, outerR - innerR);
          g.beginPath();
          g.arc(CX, CY, (innerR + outerR) / 2, 0, Math.PI * 2);
          g.stroke();
          g.setLineDash([2, 4]);
          g.globalAlpha = 0.55;
          g.lineWidth = 1;
          g.beginPath();
          g.arc(CX, CY, (innerR + outerR) / 2, t * 0.05, t * 0.05 + Math.PI * 2);
          g.stroke();
          g.restore();
        });

        // Planetary orbital rings
        list.forEach(item => {
          if (item.orbitPx) {
            g.strokeStyle = 'rgba(190, 215, 245, 0.18)';
            g.lineWidth = 1;
            g.beginPath();
            g.arc(CX, CY, item.orbitPx, 0, Math.PI * 2);
            g.stroke();
          }
        });

        // Star corona glow
        const starItem = list[0];
        if (starItem) {
          const starGlow = g.createRadialGradient(CX, CY, 1, CX, CY, starItem.dotR * 3.2);
          starGlow.addColorStop(0, starItem.color);
          starGlow.addColorStop(0.45, 'rgba(255, 220, 140, 0.25)');
          starGlow.addColorStop(1, 'rgba(255, 220, 140, 0)');
          g.fillStyle = starGlow;
          g.beginPath();
          g.arc(CX, CY, starItem.dotR * 3.2, 0, Math.PI * 2);
          g.fill();
        }

        // Plot live ship inside solar system
        if (local.inSystem) {
          const sx = CX + Math.max(-mapR * 1.15, Math.min(mapR * 1.15, ship.x * sysScale));
          const sy = CY + Math.max(-mapR * 1.05, Math.min(mapR * 1.05, ship.y * sysScale));
          const visualHeading = Math.atan2(Math.sin(ship.angle) / TILT_Y, Math.cos(ship.angle));
          drawShipMarker(sx, sy, visualHeading, 'SHIP');
        }
      }
    }

    list.forEach(item => {
      const p = item.planet;
      if (p?.ring) {
        g.save();
        g.strokeStyle = p.ring.color || '#d8c9a8';
        g.globalAlpha = Math.max(0.35, p.ring.opacity || 0.55);
        g.lineWidth = 1.4;
        g.beginPath();
        g.ellipse(item.x, item.y, item.dotR * 2.1, item.dotR * 0.9, -0.35, 0, Math.PI * 2);
        g.stroke();
        g.restore();
      }

      g.fillStyle = item.color;
      g.beginPath();
      g.arc(item.x, item.y, item.dotR || 4, 0, Math.PI * 2);
      g.fill();

      if (p?.moons?.length) {
        p.moons.forEach(m => {
          const mAng = (m.phase || 0) + t * (m.orbitSpeed || 0.2);
          const mDist = Math.max(item.dotR + 3.2, Math.min(13, (p.radius * m.orbitScale) * item.sysScale * 2.4));
          const mx = item.x + Math.cos(mAng) * mDist;
          const my = item.y + Math.sin(mAng) * mDist;
          g.fillStyle = m.color || '#cccccc';
          g.beginPath();
          g.arc(mx, my, 1.3, 0, Math.PI * 2);
          g.fill();
        });
      }

      g.fillStyle = '#e2ebf4';
      g.font = '9px Segoe UI, Arial';
      const tw = g.measureText(item.name).width;
      const lx = Math.max(6, Math.min(W - tw - 6, item.x + (item.dotR || 4) + 4));
      const ly = Math.max(24, Math.min(H - 6, item.y - 3));
      g.fillText(item.name, lx, ly);
    });

    st.hover = null;
    if (st.mx >= 0) {
      let bd = 1e9;
      list.forEach(o => {
        const d = Math.hypot(o.x - st.mx, o.y - st.my);
        if (d < o.r + 5 && d < bd) {
          bd = d;
          st.hover = o;
        }
      });
    }

    if (st.hover) {
      const o = st.hover;
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(o.x, o.y, o.r, 0, Math.PI * 2);
      g.stroke();
    }

    if (st.target) {
      const sel = list.find(
        o =>
          o.t.type === st.target.type &&
          o.t.systemID === st.target.systemID &&
          (o.t.type === 's' || o.t.index === st.target.index)
      );
      if (sel) {
        const k = sel.r + 3 + Math.sin(t * 6) * 2;
        g.strokeStyle = '#ffcc66';
        g.lineWidth = 1.5;
        g.strokeRect(sel.x - k, sel.y - k, k * 2, k * 2);
      }
    }

    if (st.busy) {
      const r = ((st.scanP * 3) % 1) * mapR;
      g.strokeStyle = 'rgba(255, 175, 70, 0.55)';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(CX, CY, r, 0, Math.PI * 2);
      g.stroke();
    }

    g.fillStyle = '#b6d9f8';
    g.font = '600 10px Segoe UI, Arial';
    g.fillText(
      st.range === 25
        ? `ANDROMEDA GALAXY MAP · ${list.length} / 25 DISCOVERED`
        : `SOLAR SYSTEM MAP · ${currentLocalSystem()?.systemID || 'INTERSTELLAR SPACE'}`,
      8,
      14
    );

    rafId = requestAnimationFrame(frame);
  }

  function setRange(v) {
    if (st.busy) { CONSOLE_SFX.deny(); return; }
    st.range = v;
    st.scanP = 0;
    if (pbar) pbar.style.width = '0%';
    st.target = null;
    st.stack = [];
    CONSOLE_SFX.select();
    refreshButtons();
    render();
    msg(v === 25 ? 'LONG RANGE · DISCOVERED SYSTEMS' : 'SHORT RANGE · LOCAL SYSTEM');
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
    stage.appendChild(board);
    root.appendChild(stage);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'console-close-chip';
    closeBtn.textContent = 'Science · 4';
    closeBtn.title = 'Press 4 to hide Science Console';
    closeBtn.addEventListener('click', () => requestClose());
    stage.appendChild(closeBtn);

    PARTS.forEach(item => {
      const e = document.createElement('div');
      e.className = 'part';
      e.dataset.id = item.id;
      e.setAttribute('aria-label', item.label);
      Object.assign(e.style, {
        left: item.left + 'px',
        top: item.top + 'px',
        width: item.width + 'px',
        height: item.height + 'px',
        transform: `rotate(${item.angle}deg)`
      });

      const art = document.createElement('div');
      art.className = 'art';
      art.style.transform = `scale(${item.flipX}, ${item.flipY})`;
      art.innerHTML = renderGlassArtwork(item);

      const cap = document.createElement('div');
      cap.className = 'caption';
      cap.textContent = item.text;
      Object.assign(cap.style, {
        fontSize: item.fontSize + 'px',
        justifyContent: item.justify,
        alignItems: item.align
      });
      if (item.readout) cap.classList.add('readout-live');
      if (item.readable) cap.style.transform = `rotate(${-item.angle}deg)`;
      e.append(art, cap);
      board.appendChild(e);
      partMap.set(item.label, e);
    });

    const info = partMap.get('SENSOR SCAN INFORMATION PANEL');
    info.querySelector('.caption').style.paddingTop = '8px';
    ip = document.createElement('div');
    ip.id = 'ip';
    ip.tabIndex = 0;
    info.insertBefore(ip, info.querySelector('.caption'));

    ip.addEventListener('wheel', e => {
      ip.scrollTop += e.deltaY * (e.deltaMode === 1 ? 20 : 1);
      e.preventDefault();
      e.stopPropagation();
    }, { passive: false });

    ip.addEventListener('click', e => {
      unlockConsoleAudio();
      const el = e.target.closest('[data-go]');
      if (!el) return;
      CONSOLE_SFX.click();
      const go = el.dataset.go;
      if (go === 'back') {
        st.stack.pop();
        render();
        return;
      }
      if (go === 'scan') {
        doScan();
        return;
      }
      const a = go.split(':');
      if (a[0] === 'sel') {
        selectTarget(
          a[1] === 's'
            ? { type: 's', systemID: a[2] }
            : { type: 'b', systemID: a[2], index: Number(a[3]) }
        );
        return;
      }
      if (a[0] === 'b') {
        const nextView = { type: 'b', systemID: a[1], index: Number(a[2]), sec: a[3] || '' };
        const top = st.stack[st.stack.length - 1];
        if (top && top.type === 'b' && el.classList.contains('tab')) {
          st.stack[st.stack.length - 1] = nextView;
        } else {
          st.stack.push(nextView);
        }
        CONSOLE_SFX.textScroll();
        render();
      }
    });

    const scanBtn = partMap.get('SENSOR SCAN BUTTON');
    pbar = document.createElement('div');
    pbar.className = 'bar';
    scanBtn.insertBefore(pbar, scanBtn.querySelector('.caption'));

    const tgtPart = partMap.get('LIVE SCIENCE SENSOR SCANNER');
    const pl = parseFloat(tgtPart.style.left);
    const pt = parseFloat(tgtPart.style.top);
    const pw = parseFloat(tgtPart.style.width);
    const ph = parseFloat(tgtPart.style.height);
    const pcx = pl + pw / 2;
    const pcy = pt + ph / 2;
    const cvL = pcx - 0.425 * ph;
    const cvR = pcx + 0.4 * ph;
    const cvT = pcy - 0.4464 * pw;
    const cvB = pcy + pw / 2;

    cv = document.createElement('canvas');
    cv.width = Math.round(cvR - cvL);
    cv.height = Math.round(cvB - cvT);
    W = cv.width;
    H = cv.height;
    CX = W / 2;
    CY = H / 2;
    Object.assign(cv.style, {
      position: 'absolute',
      left: cvL + 'px',
      top: cvT + 'px',
      width: cv.width + 'px',
      height: cv.height + 'px',
      zIndex: 20,
      cursor: 'crosshair'
    });
    board.appendChild(cv);
    g = cv.getContext('2d');

    cv.addEventListener('pointermove', e => {
      const r = cv.getBoundingClientRect();
      st.mx = ((e.clientX - r.left) * W) / r.width;
      st.my = ((e.clientY - r.top) * H) / r.height;
    });
    cv.addEventListener('pointerleave', () => {
      st.mx = -1;
      st.my = -1;
    });
    cv.addEventListener('pointerdown', e => {
      e.preventDefault();
      e.stopPropagation();
      unlockConsoleAudio();
      const r = cv.getBoundingClientRect();
      st.mx = ((e.clientX - r.left) * W) / r.width;
      st.my = ((e.clientY - r.top) * H) / r.height;
      const list = radarTargets(performance.now() / 1000);
      let best = null;
      let bd = 1e9;
      list.forEach(o => {
        const d = Math.hypot(o.x - st.mx, o.y - st.my);
        if (d < o.r + 4 && d < bd) {
          bd = d;
          best = o;
        }
      });
      if (best) selectTarget(best.t);
      else if (st.target) {
        st.target = null;
        st.stack = [];
        CONSOLE_SFX.blip();
        render();
      }
    });

    const bindBtn = (label, fn) => {
      const p = partMap.get(label);
      if (!p) return;
      p.classList.add('btn');
      p.addEventListener('pointerdown', e => {
        e.preventDefault();
        unlockConsoleAudio();
        p.classList.add('flash');
        setTimeout(() => p.classList.remove('flash'), 150);
        fn(e);
      });
    };

    bindBtn('LONG RANGE SENSORS BUTTON', () => setRange(25));
    bindBtn('SHORT RANGE SENSORS BUTTON', () => setRange(5));
    [
      ['GEOLOGICAL SENSOR SCAN BUTTON', 'GEO'],
      ['METEOROLOGICAL SENSOR SCAN BUTTON', 'MET'],
      ['BIOLOGICAL SENSOR SCAN BUTTON', 'BIO']
    ].forEach(([label, mode]) => {
      bindBtn(label, () => {
        if (st.busy) { CONSOLE_SFX.deny(); return; }
        st.mode = st.mode === mode ? null : mode;
        const top = st.stack[st.stack.length - 1];
        if (top && top.type === 'b') {
          top.sec = st.mode || '';
        }
        CONSOLE_SFX.select();
        refreshButtons();
        render();
        msg(st.mode ? `SENSOR MODE: ${st.mode}` : 'SENSOR MODE: STELLAR / PLANETARY');
      });
    });
    bindBtn('SENSOR SCAN BUTTON', doScan);

    onEnvChanged = e => {
      envState = e.detail || { environment: 'galaxy', systemID: null };
      st.range = envState.environment === 'solar-system' ? 5 : 25;
      st.scanP = 0;
      if (pbar) pbar.style.width = '0%';
      st.target = null;
      st.stack = [];
      if (visible) {
        refreshButtons();
        render();
      }
    };
    onNavChanged = () => {
      galaxyMapSig = '';
      if (visible) {
        refreshButtons();
        render();
      }
    };
    onSceneReady = () => {
      galaxyMapSig = '';
    };
    window.addEventListener('andromeda:environment-changed', onEnvChanged);
    window.addEventListener('andromeda:navigation-change', onNavChanged);
    window.addEventListener('andromeda:scene-ready', onSceneReady);

    readoutInterval = setInterval(() => {
      if (!visible) return;
      const cap = partMap.get('NUMBER READOUT 2')?.querySelector('.caption');
      if (!cap) return;
      cap.textContent = cap.textContent.replace(/\d+/g, m => {
        let o = '';
        for (let i = 0; i < m.length; i += 1) o += Math.floor(Math.random() * 10);
        return o[0] === '0' ? '1' + o.slice(1) : o;
      });
    }, 400);

    refreshButtons();
    render();
  }

  return {
    mount,
    inspectTarget(target) {
      if (!target || st.busy) return;
      if (target.kind === 'planet' && typeof target.planetIndex === 'number') {
        st.range = 5;
        st.scanP = 0;
        if (pbar) pbar.style.width = '0%';
        st.target = { type: 'b', systemID: target.systemID, index: target.planetIndex };
        st.stack = [{ type: 'b', systemID: target.systemID, index: target.planetIndex, sec: st.mode || '' }];
        CONSOLE_SFX.textScroll();
      } else if (target.id && SYSTEM_IDS.includes(target.id)) {
        st.range = 25;
        st.scanP = 0;
        if (pbar) pbar.style.width = '0%';
        const isDisc = discoveredSystems().some(d => d.systemID === target.id);
        if (isDisc) {
          st.target = { type: 's', systemID: target.id };
          st.stack = [{ type: 's', systemID: target.id }];
          CONSOLE_SFX.textScroll();
        } else {
          st.target = null;
          st.stack = [];
          CONSOLE_SFX.deny();
          msg(`${target.id} UNDISCOVERED — APPROACH TO SCAN`);
        }
      }
      refreshButtons();
      render();
    },
    onScale(scale) {
      if (board && stage) {
        board.style.transform = `scale(${scale})`;
        stage.style.height = `${Math.round(280 * scale)}px`;
      }
    },
    onVisibilityChange(open) {
      visible = Boolean(open);
      if (visible) {
        refreshButtons();
        render();
        if (!rafId) rafId = requestAnimationFrame(frame);
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
    refresh() {
      if (visible) {
        refreshButtons();
        render();
      }
    },
    dispose() {
      visible = false;
      if (rafId) cancelAnimationFrame(rafId);
      clearInterval(scanInterval);
      clearInterval(readoutInterval);
      clearTimeout(st.hdrTimer);
      if (onEnvChanged) window.removeEventListener('andromeda:environment-changed', onEnvChanged);
      if (onNavChanged) window.removeEventListener('andromeda:navigation-change', onNavChanged);
      if (onSceneReady) window.removeEventListener('andromeda:scene-ready', onSceneReady);
    }
  };
}
