import {
  SHARED_FROSTED_CSS,
  CONSOLE_SFX,
  renderGlassArtwork,
  unlockConsoleAudio
} from './lcarsHost.js';

const PARTS = [
  { id: 'part-09550362', type: 'scanner', label: 'LIVE TACTICAL TARGETING SCANNER', left: 490, top: 50, width: 940, height: 160, flipX: 1, flipY: 1, text: 'TARGET 50 / 50', fontSize: 16, justify: 'flex-end', align: 'center', colors: { fill: '#999999', accent: '#555555', secondary: '#cccccc', background: '#000000', border: '#999999' } },
  { id: 'part-9b014233', type: 'frame', label: 'LEFT PANEL FRAME', left: 0, top: 10, width: 480, height: 330, flipX: -1, flipY: -1, text: '', fontSize: 18, justify: 'flex-end', align: 'center', colors: { fill: '#999999' } },
  { id: 'part-43f19b6e', type: 'frame', label: 'RIGHT PANEL FRAME', left: 1440, top: 10, width: 480, height: 330, flipX: 1, flipY: -1, text: '', fontSize: 18, justify: 'flex-end', align: 'center', colors: { fill: '#999999' } },
  { id: 'part-09023c22', type: 'readout', label: 'NUMBER READOUT 2', left: 1500, top: 110, width: 120, height: 160, flipX: 1, flipY: 1, text: '11023 501 8702\n11402 528 8593\n11781 555 8484', fontSize: 14, justify: 'flex-end', align: 'flex-start', readout: true, colors: { background: '#000000' } },
  { id: 'part-3a8325a4', type: 'header', label: 'PHASER FIRE BUTTON', left: 770, top: 230, width: 140, height: 40, flipX: 1, flipY: 1, text: 'PHASER [NF]', fontSize: 13, justify: 'center', align: 'flex-end', colors: { fill: '#cccccc' } },
  { id: 'part-8a3d369c', type: 'rect', label: 'WEAPON FIRE STATUS', left: 920, top: 230, width: 70, height: 40, flipX: 1, flipY: 1, text: '6 ARRAYS', fontSize: 11, justify: 'center', align: 'center', colors: { fill: '#555555' } },
  { id: 'part-babe4227', type: 'header', label: 'TORPEDO FIRE BUTTON', left: 1000, top: 230, width: 140, height: 40, flipX: -1, flipY: 1, text: 'TORPEDO [NF]', fontSize: 13, justify: 'center', align: 'flex-end', colors: { fill: '#999999' } },
  { id: 'part-8421752f', type: 'rect', label: 'TACTICAL PANEL HEADER', left: 490, top: 10, width: 940, height: 30, flipX: 1, flipY: 1, text: 'TACTICAL STATION', fontSize: 15, justify: 'center', align: 'center', colors: { fill: '#999999' } },
  { id: 'part-c77d493d', type: 'rect', label: 'TACTICAL PANEL SUBHEADER', left: 490, top: 210, width: 940, height: 14, flipX: 1, flipY: 1, text: 'WEAPON CONTROLS · 6 PHASER ARRAYS · 2 FWD / 1 AFT LAUNCHERS', fontSize: 10, justify: 'center', align: 'center', colors: { fill: '#cccccc' } },
  { id: 'part-f80cbad2', type: 'header', label: 'ALERT MODE STATUS', left: 50, top: 100, width: 170, height: 130, flipX: 1, flipY: 1, text: 'ALERT MODE\nGREEN', fontSize: 14, justify: 'center', align: 'flex-end', colors: { fill: '#999999' } },
  { id: 'part-c9fc7ea7', type: 'rect', label: 'ALERT MODE BUTTON 1', left: 240, top: 100, width: 70, height: 30, flipX: 1, flipY: 1, text: 'RED', fontSize: 13, justify: 'center', align: 'center', colors: { fill: '#cccccc' } },
  { id: 'part-556e9abf', type: 'rect', label: 'ALERT MODE BUTTON 2', left: 240, top: 150, width: 70, height: 30, flipX: 1, flipY: 1, text: 'YELLOW', fontSize: 13, justify: 'center', align: 'center', colors: { fill: '#cccccc' } },
  { id: 'part-abcdd18a', type: 'rect', label: 'ALERT MODE BUTTON 3', left: 240, top: 200, width: 70, height: 30, flipX: 1, flipY: 1, text: 'GREEN', fontSize: 13, justify: 'center', align: 'center', colors: { fill: '#cccccc' } },
  { id: 'part-bc8a968a', type: 'readout', label: 'NUMBER READOUT 1', left: 350, top: 60, width: 60, height: 220, flipX: 1, flipY: 1, text: '11023\n11402\n11781', fontSize: 14, justify: 'flex-end', align: 'flex-start', readout: true, colors: { background: '#000000' } },
  { id: 'part-f4489d41', type: 'rect', label: 'SHIELDS POWER STATUS', left: 1510, top: 60, width: 320, height: 40, flipX: 1, flipY: 1, text: 'SHIELDS 0%', fontSize: 14, justify: 'center', align: 'center', colors: { fill: '#999999' } },
  { id: 'part-50f88136', type: 'header', label: 'RAIS SHIELDS BUTTON', left: 1670, top: 110, width: 170, height: 130, flipX: -1, flipY: 1, text: 'RAISE SHIELDS', fontSize: 14, justify: 'center', align: 'flex-end', colors: { fill: '#555555' } },
  { id: 'part-4f1d9774', type: 'rect', label: 'PHASER CHARGE STATUS', left: 490, top: 230, width: 265, height: 40, flipX: 1, flipY: 1, text: 'PHASER ENERGY 100%', fontSize: 13, justify: 'center', align: 'center', colors: { fill: '#cccccc' } },
  { id: 'part-62399122', type: 'rect', label: 'TORPEDO COUNT STATUS', left: 1165, top: 230, width: 265, height: 40, flipX: 1, flipY: 1, text: 'TORPEDOS 50 / 50', fontSize: 13, justify: 'center', align: 'center', colors: { fill: '#cccccc' } }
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
    transition: width 0.2s ease;
    border-radius: 2px;
  }
  #scv {
    position: absolute;
    left: 0;
    top: 16px;
    width: 890px;
    height: 132px;
    z-index: 2;
    cursor: crosshair;
  }
  .tac-nf-overlay {
    position: absolute;
    left: 10px;
    bottom: 14px;
    z-index: 4;
    pointer-events: none;
    color: #d0d0d0;
    font: 600 10px/1.2 'Segoe UI', Arial, sans-serif;
    letter-spacing: 0.7px;
  }
`;

const ALERT_OVERLAY_STYLE_ID = 'andromeda-alert-overlay-style';
const ALERT_OVERLAY_ID = 'andromeda-alert-overlay';

export function createTacticalConsole({ getStore, onReport } = {}) {
  let root = null;
  let board = null;
  let stage = null;
  let cv = null;
  let g = null;
  let redOverlay = null;
  let alertStyle = null;
  let visible = false;
  let rafId = null;
  let readoutTimer = null;
  let sweep = 0;
  let pendingShieldRaise = false;

  const partMap = new Map();
  const st = {
    alert: 'green',
    tx: 50,
    ty: 50,
    hdrTimer: null,
    beams: [],
    tors: [],
    booms: []
  };

  let shBar = null;
  let pBar = null;
  let tBar = null;

  function storeSnapshot() {
    try {
      return getStore?.()?.getState?.() ?? null;
    } catch {
      return null;
    }
  }

  function setTint(part, rgbaColor, strokeColor = null) {
    if (!part) return;
    part.querySelectorAll('svg path, svg rect').forEach(el => {
      if (!el.dataset.origFill) el.dataset.origFill = el.getAttribute('fill') || '';
      if (!el.dataset.origStroke) el.dataset.origStroke = el.getAttribute('stroke') || '';
      el.setAttribute('fill', rgbaColor || el.dataset.origFill);
      if (strokeColor) el.setAttribute('stroke', strokeColor);
      else el.setAttribute('stroke', el.dataset.origStroke);
    });
  }

  function msg(text) {
    const hdr = partMap.get('TACTICAL PANEL HEADER');
    if (!hdr) return;
    const cap = hdr.querySelector('.caption');
    cap.textContent = text;
    clearTimeout(st.hdrTimer);
    st.hdrTimer = setTimeout(() => {
      cap.textContent = 'TACTICAL STATION';
    }, 1800);
  }

  function flash(part, ms = 160) {
    part.classList.add('flash');
    setTimeout(() => part.classList.remove('flash'), ms);
  }

  function ensureAlertOverlay() {
    document.getElementById(ALERT_OVERLAY_ID)?.remove();
    document.getElementById(ALERT_OVERLAY_STYLE_ID)?.remove();

    alertStyle = document.createElement('style');
    alertStyle.id = ALERT_OVERLAY_STYLE_ID;
    alertStyle.textContent = `
      #${ALERT_OVERLAY_ID} {
        position: fixed;
        inset: 0;
        z-index: 45;
        pointer-events: none;
        display: none;
      }
      #${ALERT_OVERLAY_ID}.red {
        display: block;
        background: rgba(255, 0, 0, 0.03);
        box-shadow: inset 0 0 64px 12px rgba(220, 20, 20, 0.52);
        animation: andromedaRedAlert 0.9s 1 forwards;
      }
      #${ALERT_OVERLAY_ID}.yellow {
        display: block;
        background: rgba(255, 195, 0, 0.02);
        box-shadow: inset 0 0 46px 9px rgba(255, 204, 0, 0.42);
        animation: andromedaYellowAlert 0.9s 1 forwards;
      }
      @keyframes andromedaRedAlert {
        0% {
          background: rgba(255, 0, 0, 0.2);
          box-shadow: inset 0 0 118px 28px rgba(255, 25, 25, 0.9);
        }
        100% {
          background: rgba(255, 0, 0, 0.03);
          box-shadow: inset 0 0 64px 12px rgba(220, 20, 20, 0.52);
        }
      }
      @keyframes andromedaYellowAlert {
        0% {
          background: rgba(255, 204, 0, 0.16);
          box-shadow: inset 0 0 92px 20px rgba(255, 210, 40, 0.84);
        }
        100% {
          background: rgba(255, 195, 0, 0.02);
          box-shadow: inset 0 0 46px 9px rgba(255, 204, 0, 0.42);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        #${ALERT_OVERLAY_ID}.red,
        #${ALERT_OVERLAY_ID}.yellow {
          animation: none;
        }
      }
    `;
    document.head.appendChild(alertStyle);

    redOverlay = document.createElement('div');
    redOverlay.id = ALERT_OVERLAY_ID;
    document.body.appendChild(redOverlay);
  }

  function ensureAlertCombatReadiness() {
    const store = getStore?.();
    let snap = storeSnapshot();
    if (!store || !snap) return { autoStarted: false, shieldsRaised: false };

    const installed = snap.shipSystems?.installed || {};
    let autoStarted = false;
    const combatSystems = [
      'warp-core',
      'aux-fusion',
      'eps',
      'emergency-warp-drive',
      'nacelle-field-generators',
      'impulse',
      'shields'
    ];

    for (const systemID of combatSystems) {
      const entry = installed[systemID];
      if (!entry || entry.condition <= 0 || entry.mode === 'active') continue;
      const res = store.dispatch({
        type: 'ship.setSystemMode',
        payload: { systemID, mode: 'active' }
      });
      if (res?.ok !== false) {
        autoStarted = true;
      }
    }

    snap = storeSnapshot();
    let shieldsRaised = Boolean(snap?.shipSystems?.shields?.raised);
    if (!shieldsRaised) {
      const raiseRes = store.dispatch({
        type: 'ship.setShieldsRaised',
        payload: { raised: true }
      });
      if (raiseRes?.ok) {
        pendingShieldRaise = false;
        shieldsRaised = true;
        CONSOLE_SFX.shieldsUp();
      } else if (raiseRes?.code === 'shields-offline') {
        pendingShieldRaise = true;
      }
    }

    return { autoStarted, shieldsRaised };
  }

  function toggleShields(forceOn = null) {
    const store = getStore?.();
    const snap = storeSnapshot();
    if (!store || !snap) {
      CONSOLE_SFX.deny();
      msg('SHIP STORE NOT CONNECTED');
      return;
    }

    const currentRaised = Boolean(snap.shipSystems?.shields?.raised);
    const nextRaised = forceOn !== null ? Boolean(forceOn) : !currentRaised;

    if (nextRaised && snap.shipSystems?.installed?.shields?.mode !== 'active') {
      const activate = store.dispatch({
        type: 'ship.setSystemMode',
        payload: { systemID: 'shields', mode: 'active' }
      });
      if (activate?.ok === false) {
        pendingShieldRaise = false;
        CONSOLE_SFX.deny();
        msg(activate.message || 'SHIELDS INOPERABLE');
        return;
      }
    }

    if (!nextRaised) pendingShieldRaise = false;

    const result = store.dispatch({
      type: 'ship.setShieldsRaised',
      payload: { raised: nextRaised }
    });

    if (result?.ok === false) {
      if (nextRaised && result.code === 'shields-offline') {
        const epsOn = snap.shipSystems?.installed?.eps?.mode === 'active'
          && (snap.shipSystems?.installed?.eps?.condition ?? 0) > 0;
        const hasGen = snap.shipSystems?.installed?.['warp-core']?.mode === 'active'
          || snap.shipSystems?.installed?.['aux-fusion']?.mode === 'active'
          || (snap.shipSystems?.energy?.reserve ?? 0) > 8;
        if (!epsOn || !hasGen) {
          pendingShieldRaise = false;
          CONSOLE_SFX.deny();
          msg('NO REACTOR / EPS POWER · CHECK ENGINEERING [2]');
        } else {
          pendingShieldRaise = true;
          CONSOLE_SFX.blip();
          msg('SHIELD GRID ENERGIZING...');
        }
      } else {
        pendingShieldRaise = false;
        CONSOLE_SFX.deny();
        msg(result.message || 'SHIELD ORDER REJECTED');
      }
    } else {
      pendingShieldRaise = false;
      if (nextRaised) CONSOLE_SFX.shieldsUp();
      else CONSOLE_SFX.shieldsDown();
      msg(nextRaised ? 'SHIELDS RAISED' : 'SHIELDS LOWERED');
    }
    updateTelemetry();
  }

  function setAlert(mode, silent = false) {
    const prevMode = st.alert;
    const modeChanged = prevMode !== mode;
    st.alert = mode;

    const btnColors = {
      red: ['rgba(220, 50, 50, 0.25)', 'rgba(255, 50, 50, 0.65)', 'rgba(255, 110, 110, 0.9)'],
      yellow: ['rgba(210, 165, 35, 0.24)', 'rgba(255, 210, 40, 0.65)', 'rgba(255, 230, 110, 0.9)'],
      green: ['rgba(68, 170, 119, 0.22)', 'rgba(51, 225, 120, 0.52)', 'rgba(130, 255, 180, 0.85)']
    };

    const buttons = {
      red: partMap.get('ALERT MODE BUTTON 1'),
      yellow: partMap.get('ALERT MODE BUTTON 2'),
      green: partMap.get('ALERT MODE BUTTON 3')
    };

    for (const k of ['red', 'yellow', 'green']) {
      const active = k === mode;
      setTint(buttons[k], active ? btnColors[k][1] : btnColors[k][0], active ? btnColors[k][2] : null);
      buttons[k]?.classList.toggle('glow', active);
    }

    const frameTheme = {
      red: ['rgba(204, 42, 42, 0.28)', 'rgba(255, 95, 95, 0.55)'],
      yellow: ['rgba(215, 170, 35, 0.24)', 'rgba(255, 215, 85, 0.5)'],
      green: [null, null]
    }[mode];

    [
      'TACTICAL PANEL HEADER',
      'TACTICAL PANEL SUBHEADER',
      'ALERT MODE STATUS',
      'LEFT PANEL FRAME',
      'RIGHT PANEL FRAME'
    ].forEach(label => setTint(partMap.get(label), frameTheme[0], frameTheme[1]));

    const aStat = partMap.get('ALERT MODE STATUS');
    if (aStat) {
      aStat.querySelector('.caption').textContent = `ALERT MODE\n${mode.toUpperCase()}`;
    }

    if (redOverlay && modeChanged) {
      redOverlay.className = '';
      if (mode !== 'green') {
        void redOverlay.offsetWidth;
        redOverlay.className = mode;
      }
    }

    if (!silent) {
      if (modeChanged) {
        if (mode === 'red') CONSOLE_SFX.alertRed();
        else if (mode === 'yellow') CONSOLE_SFX.alertYellow();
        else CONSOLE_SFX.alertGreen();
      }
      if (mode === 'red' || mode === 'yellow') {
        const { autoStarted } = ensureAlertCombatReadiness();
        msg(
          autoStarted
            ? `${mode.toUpperCase()} ALERT · REACTORS, ENGINES & SHIELDS ONLINE`
            : `${mode.toUpperCase()} ALERT · SHIELDS UP`
        );
      } else {
        msg('GREEN ALERT');
      }
    } else {
      msg(`${mode.toUpperCase()} ALERT`);
    }

    updateTelemetry();
  }

  function updateTelemetry() {
    let snap = storeSnapshot();
    const shieldSys = snap?.shipSystems?.installed?.shields;
    const epsOn = snap?.shipSystems?.installed?.eps?.mode === 'active'
      && (snap?.shipSystems?.installed?.eps?.condition ?? 0) > 0;
    const hasGen = snap?.shipSystems?.installed?.['warp-core']?.mode === 'active'
      || snap?.shipSystems?.installed?.['aux-fusion']?.mode === 'active'
      || (snap?.shipSystems?.energy?.reserve ?? 0) > 8;

    if (pendingShieldRaise && (shieldSys?.mode !== 'active' || !epsOn || !hasGen)) {
      pendingShieldRaise = false;
    }

    if (
      pendingShieldRaise
      && shieldSys?.mode === 'active'
      && shieldSys.condition > 0
      && shieldSys.deliveredPower + 1e-9 >= shieldSys.requestedPower
    ) {
      pendingShieldRaise = false;
      const store = getStore?.();
      const raisedRes = store?.dispatch({
        type: 'ship.setShieldsRaised',
        payload: { raised: true }
      });
      if (raisedRes?.ok) {
        CONSOLE_SFX.shieldsUp();
        msg('SHIELDS RAISED');
        snap = storeSnapshot();
      }
    }

    const shields = snap?.shipSystems?.shields;
    const shieldRaised = Boolean(shields?.raised);
    const shieldPct = Math.round(
      shields?.capacity ? (shields.charge / shields.capacity) * 100 : 0
    );

    const energy = snap?.shipSystems?.energy;
    const phaserPct = Math.round(
      energy?.capacity ? (energy.reserve / energy.capacity) * 100 : 100
    );

    const installed = snap?.shipSystems?.installed || {};
    const activePhasers = [1, 2, 3, 4, 5, 6].filter(
      n => installed[`phaser-${n}`]?.mode === 'active'
    ).length;

    const torpCount = snap?.cargo?.items?.class7Torpedoes?.amount ?? 50;
    const torpPct = Math.max(0, Math.min(100, (torpCount / 50) * 100));

    if (shBar) shBar.style.width = `${shieldPct}%`;
    if (pBar) pBar.style.width = `${phaserPct}%`;
    if (tBar) tBar.style.width = `${torpPct}%`;

    const shStat = partMap.get('SHIELDS POWER STATUS');
    if (shStat) {
      shStat.querySelector('.caption').textContent = `SHIELDS ${shieldPct}% (${shieldRaised ? 'UP' : 'DOWN'})`;
    }

    const shBtn = partMap.get('RAIS SHIELDS BUTTON');
    if (shBtn) {
      shBtn.querySelector('.caption').textContent = shieldRaised ? 'LOWER SHIELDS' : 'RAISE SHIELDS';
      setTint(
        shBtn,
        shieldRaised ? 'rgba(68, 148, 255, 0.38)' : null,
        shieldRaised ? 'rgba(140, 200, 255, 0.78)' : null
      );
      shBtn.classList.toggle('glow', shieldRaised);
    }

    const pChg = partMap.get('PHASER CHARGE STATUS');
    if (pChg) {
      pChg.querySelector('.caption').textContent = `PHASER ENERGY ${phaserPct}% · ${activePhasers}/6`;
    }

    const tCnt = partMap.get('TORPEDO COUNT STATUS');
    if (tCnt) {
      tCnt.querySelector('.caption').textContent = `TORPEDOS ${torpCount} / 50`;
    }

    const wStat = partMap.get('WEAPON FIRE STATUS');
    if (wStat) {
      wStat.querySelector('.caption').textContent = st.alert === 'green' ? 'SAFE · GREEN' : `${activePhasers}A · ARMED`;
    }
  }

  function drawScanner() {
    if (!visible || !g) {
      rafId = null;
      return;
    }

    const W = 890, H = 132, CX = W / 2, CY = H / 2;
    const snap = storeSnapshot();
    const shieldRaised = Boolean(snap?.shipSystems?.shields?.raised);
    const shieldRatio = snap?.shipSystems?.shields?.capacity
      ? snap.shipSystems.shields.charge / snap.shipSystems.shields.capacity
      : 0;

    g.clearRect(0, 0, W, H);
    g.strokeStyle = 'rgba(130, 195, 165, 0.28)';
    g.lineWidth = 1;
    g.beginPath();
    [30, 60, 90].forEach(r => {
      g.moveTo(CX + r, CY);
      g.arc(CX, CY, r, 0, Math.PI * 2);
    });
    g.stroke();

    sweep += 0.035;
    const gr = g.createLinearGradient(
      CX,
      CY,
      CX + Math.cos(sweep) * 300,
      CY + Math.sin(sweep) * 300
    );
    gr.addColorStop(0, 'rgba(153, 204, 255, 0.75)');
    gr.addColorStop(1, 'rgba(153, 204, 255, 0)');
    g.strokeStyle = gr;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(CX, CY);
    g.lineTo(CX + Math.cos(sweep) * 300, CY + Math.sin(sweep) * 300);
    g.stroke();

    if (shieldRaised || shieldRatio > 0.01) {
      g.strokeStyle = `rgba(120, 190, 255, ${0.25 + shieldRatio * 0.7})`;
      g.lineWidth = shieldRaised ? 2.5 : 1.2;
      g.beginPath();
      g.arc(CX, CY, 16, 0, Math.PI * 2);
      g.stroke();
    }

    g.fillStyle = '#99ccff';
    g.beginPath();
    g.moveTo(CX, CY - 9);
    g.lineTo(CX - 7, CY + 8);
    g.lineTo(CX + 7, CY + 8);
    g.closePath();
    g.fill();

    const cx = (st.tx / 100) * W;
    const cy = (st.ty / 100) * H;
    g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(cx, cy, 8, 0, Math.PI * 2);
    g.moveTo(cx - 16, cy);
    g.lineTo(cx + 16, cy);
    g.moveTo(cx, cy - 16);
    g.lineTo(cx, cy + 16);
    g.stroke();

    st.beams = st.beams.filter(b => --b.l > 0);
    st.beams.forEach(b => {
      g.strokeStyle = `rgba(255, ${140 + b.l * 6}, 70, ${b.l / 12})`;
      g.lineWidth = b.l / 2 + 1.5;
      g.beginPath();
      g.moveTo(CX, CY);
      g.lineTo(b.x, b.y);
      g.stroke();
    });

    st.tors = st.tors.filter(t => {
      t.p += 0.05;
      const x = CX + (t.x - CX) * t.p;
      const y = CY + (t.y - CY) * t.p;
      const rg = g.createRadialGradient(x, y, 0, x, y, 9);
      rg.addColorStop(0, '#fff');
      rg.addColorStop(0.45, '#ff8822');
      rg.addColorStop(1, 'rgba(255, 100, 0, 0)');
      g.fillStyle = rg;
      g.beginPath();
      g.arc(x, y, 9, 0, Math.PI * 2);
      g.fill();
      if (t.p >= 1) {
        st.booms.push({ x: t.x, y: t.y, r: 4, a: 1 });
        CONSOLE_SFX.torpedoImpact();
        CONSOLE_SFX.torpedoExplosion();
        return false;
      }
      return true;
    });

    st.booms = st.booms.filter(b => {
      b.r += 2.2;
      b.a -= 0.04;
      const a = Math.max(0, b.a);
      g.strokeStyle = `rgba(255, 170, 50, ${a})`;
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      g.stroke();
      return b.a > 0;
    });

    const scanner = partMap.get('LIVE TACTICAL TARGETING SCANNER');
    if (scanner) {
      scanner.querySelector('.caption').textContent = `RETICLE ${Math.round(st.tx)} / ${Math.round(st.ty)}`;
    }

    rafId = requestAnimationFrame(drawScanner);
  }

  function mount(shadowRoot, { requestClose }) {
    root = shadowRoot;
    ensureAlertOverlay();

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
    closeBtn.textContent = 'Tactical · 3';
    closeBtn.title = 'Press 3 to hide Tactical Console';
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
        height: item.height + 'px'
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

      e.append(art, cap);
      board.appendChild(e);
      partMap.set(item.label, e);
    });

    const scanner = partMap.get('LIVE TACTICAL TARGETING SCANNER');
    scanner.querySelectorAll('svg path[fill="none"], svg rect[fill="none"]').forEach(n => n.remove());
    cv = document.createElement('canvas');
    cv.id = 'scv';
    cv.width = 890;
    cv.height = 132;
    scanner.insertBefore(cv, scanner.querySelector('.caption'));
    g = cv.getContext('2d');

    const nfTag = document.createElement('div');
    nfTag.className = 'tac-nf-overlay';
    nfTag.innerHTML = 'HOSTILE CONTACTS &amp; LIVE COMBAT FIRING <span class="nf-badge">NON-FUNCTIONAL</span>';
    scanner.appendChild(nfTag);

    cv.addEventListener('pointerdown', e => {
      unlockConsoleAudio();
      const r = cv.getBoundingClientRect();
      st.tx = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
      st.ty = Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100));
      CONSOLE_SFX.blip();
      msg(`RETICLE LOCKED ${Math.round(st.tx)} / ${Math.round(st.ty)} · COMBAT NON-FUNCTIONAL`);
    });

    const mkBar = (part, color) => {
      const d = document.createElement('div');
      d.className = 'bar';
      d.style.background = color;
      part.insertBefore(d, part.querySelector('.caption'));
      return d;
    };
    shBar = mkBar(partMap.get('SHIELDS POWER STATUS'), 'rgba(102, 170, 255, 0.45)');
    pBar = mkBar(partMap.get('PHASER CHARGE STATUS'), 'rgba(255, 165, 75, 0.45)');
    tBar = mkBar(partMap.get('TORPEDO COUNT STATUS'), 'rgba(255, 110, 75, 0.45)');

    const bindBtn = (label, handler) => {
      const part = partMap.get(label);
      if (!part) return;
      part.classList.add('btn');
      part.addEventListener('pointerdown', e => {
        e.preventDefault();
        unlockConsoleAudio();
        flash(part);
        handler(e);
      });
    };

    bindBtn('RAIS SHIELDS BUTTON', () => toggleShields());
    bindBtn('ALERT MODE BUTTON 1', () => setAlert('red'));
    bindBtn('ALERT MODE BUTTON 2', () => setAlert('yellow'));
    bindBtn('ALERT MODE BUTTON 3', () => setAlert('green'));

    bindBtn('PHASER FIRE BUTTON', () => {
      const fireL = partMap.get('WEAPON FIRE STATUS');
      if (st.alert === 'green') {
        CONSOLE_SFX.deny();
        setTint(fireL, 'rgba(220, 60, 60, 0.55)', 'rgba(255, 110, 110, 0.85)');
        setTimeout(() => setTint(fireL, null), 350);
        msg('RAISE YELLOW OR RED ALERT TO FIRE WEAPON PREVIEW');
        return;
      }
      CONSOLE_SFX.phaserPreview();
      setTint(fireL, 'rgba(255, 145, 55, 0.55)');
      setTimeout(() => setTint(fireL, null), 300);
      st.beams.push({ x: (st.tx / 100) * 890, y: (st.ty / 100) * 132, l: 12 });
      msg('PHASER PREVIEW FIRED · LIVE COMBAT NON-FUNCTIONAL');
      onReport?.('Tactical Phaser preview fired (live 3D combat remains NON-FUNCTIONAL).');
    });

    bindBtn('TORPEDO FIRE BUTTON', () => {
      const fireL = partMap.get('WEAPON FIRE STATUS');
      if (st.alert === 'green') {
        CONSOLE_SFX.deny();
        setTint(fireL, 'rgba(220, 60, 60, 0.55)', 'rgba(255, 110, 110, 0.85)');
        setTimeout(() => setTint(fireL, null), 350);
        msg('RAISE YELLOW OR RED ALERT TO FIRE WEAPON PREVIEW');
        return;
      }
      CONSOLE_SFX.torpedoPreview();
      setTint(fireL, 'rgba(255, 145, 55, 0.55)');
      setTimeout(() => setTint(fireL, null), 300);
      st.tors.push({ x: (st.tx / 100) * 890, y: (st.ty / 100) * 132, p: 0 });
      msg('TORPEDO PREVIEW LAUNCHED · LIVE COMBAT NON-FUNCTIONAL');
      onReport?.('Tactical Torpedo preview launched (live 3D combat remains NON-FUNCTIONAL).');
    });

    bindBtn('TORPEDO COUNT STATUS', () => {
      CONSOLE_SFX.blip();
      msg('TORPEDO RESUPPLY: NON-FUNCTIONAL');
    });

    setAlert('green', true);
    updateTelemetry();

    readoutTimer = setInterval(() => {
      if (!visible) return;
      ['NUMBER READOUT 1', 'NUMBER READOUT 2'].forEach(label => {
        const cap = partMap.get(label)?.querySelector('.caption');
        if (!cap) return;
        cap.textContent = cap.textContent.replace(/\d+/g, m => {
          let o = '';
          for (let i = 0; i < m.length; i += 1) o += Math.floor(Math.random() * 10);
          return o[0] === '0' ? '1' + o.slice(1) : o;
        });
      });
    }, 350);
  }

  return {
    mount,
    onScale(scale) {
      if (board && stage) {
        board.style.transform = `scale(${scale})`;
        stage.style.height = `${Math.round(280 * scale)}px`;
      }
    },
    onVisibilityChange(open) {
      visible = Boolean(open);
      if (visible) {
        updateTelemetry();
        if (!rafId) rafId = requestAnimationFrame(drawScanner);
      } else if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
    refresh() {
      if (visible) updateTelemetry();
    },
    dispose() {
      visible = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (readoutTimer) clearInterval(readoutTimer);
      clearTimeout(st.hdrTimer);
      redOverlay?.remove();
      alertStyle?.remove();
    }
  };
}
