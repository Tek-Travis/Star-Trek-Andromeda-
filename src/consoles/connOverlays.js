/**
 * CONN overlays:
 *   1) Bottom-right incoming HAIL button + live subspace diplomacy dialogue card.
 *   2) Right-click Target Click Options Menu on stars & planets without
 *      breaking left-click navigation or right-drag camera rotation.
 */

import { buildHailSession, resolveHailChoice } from '../diplomacy.js';
import { getSystemFaction } from '../andromedaData.js';

const escapeHTML = value =>
  String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));

export function createConnOverlays({
  onApproach,
  onEnterSystem,
  onInspectScience,
  onOpenTrade,
  onReport
} = {}) {
  document.getElementById('andromeda-conn-overlays')?.remove();
  document.getElementById('andromeda-conn-style')?.remove();

  const style = document.createElement('style');
  style.id = 'andromeda-conn-style';
  style.textContent = `
    #andromeda-conn-overlays {
      position: fixed;
      inset: 0;
      z-index: 96;
      pointer-events: none;
      font: 13px/1.45 'Segoe UI', Tahoma, Arial, sans-serif;
      color: #ffffff;
    }
    #andromeda-conn-overlays [hidden] {
      display: none !important;
    }
    #andromeda-hail-wrap {
      position: fixed;
      right: 16px;
      bottom: calc(var(--andromeda-dock-height, 0px) + 16px);
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 8px;
      pointer-events: auto;
      transition: bottom 0.16s ease;
    }
    #andromeda-hail-btn {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      padding: 10px 16px;
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.36);
      background: rgba(42, 43, 43, 0.84);
      -webkit-backdrop-filter: blur(18px);
      backdrop-filter: blur(18px);
      box-shadow: 0 12px 34px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.18);
      color: #ffffff;
      font: 600 12px/1 'Segoe UI', Tahoma, Arial, sans-serif;
      letter-spacing: 1px;
      text-transform: uppercase;
      cursor: pointer;
    }
    #andromeda-hail-btn:hover {
      background: rgba(255, 255, 255, 0.22);
      border-color: rgba(255, 255, 255, 0.7);
    }
    .conn-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #99ccff;
      box-shadow: 0 0 8px #99ccff;
      animation: connPulse 1.2s ease-in-out infinite;
    }
    @keyframes connPulse {
      0%, 100% { opacity: 0.45; transform: scale(0.9); }
      50% { opacity: 1; transform: scale(1.15); }
    }
    .conn-badge {
      padding: 2px 6px;
      border-radius: 4px;
      border: 1px solid rgba(255, 255, 255, 0.32);
      background: rgba(255, 255, 255, 0.1);
      color: #d0d0d0;
      font-size: 9px;
      font-weight: 600;
      letter-spacing: 0.7px;
      text-transform: uppercase;
    }
    .conn-badge.live {
      border-color: rgba(153, 204, 255, 0.55);
      background: rgba(153, 204, 255, 0.16);
      color: #e8f4ff;
    }
    #andromeda-hail-card {
      width: min(380px, calc(100vw - 32px));
      padding: 13px 15px;
      border-radius: 12px;
      border: 1px solid rgba(255, 255, 255, 0.34);
      background: rgba(42, 43, 43, 0.88);
      -webkit-backdrop-filter: blur(18px);
      backdrop-filter: blur(18px);
      box-shadow: 0 14px 40px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.16);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    #andromeda-hail-card h4 {
      margin: 0;
      font-size: 13px;
      letter-spacing: 1px;
      text-transform: uppercase;
    }
    .hail-meta {
      font-size: 11px;
      color: #99ccff;
    }
    #andromeda-hail-card p {
      margin: 0;
      color: #e6e6e6;
      font-size: 12px;
      line-height: 1.45;
    }
    #hail-choices {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    #andromeda-hail-card button,
    #andromeda-target-menu button {
      width: 100%;
      padding: 7px 10px;
      border: 1px solid rgba(255, 255, 255, 0.25);
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.08);
      color: #ffffff;
      font: 12px/1.3 'Segoe UI', Tahoma, Arial, sans-serif;
      text-align: left;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    #andromeda-hail-card button:hover,
    #andromeda-target-menu button:hover {
      background: rgba(255, 255, 255, 0.2);
      border-color: rgba(255, 255, 255, 0.65);
    }
    #andromeda-target-menu {
      position: fixed;
      min-width: 245px;
      max-width: min(310px, calc(100vw - 24px));
      padding: 10px;
      border-radius: 12px;
      border: 1px solid rgba(255, 255, 255, 0.34);
      background: rgba(42, 43, 43, 0.84);
      -webkit-backdrop-filter: blur(18px);
      backdrop-filter: blur(18px);
      box-shadow: 0 16px 48px rgba(0, 0, 0, 0.56), inset 0 1px 0 rgba(255, 255, 255, 0.16);
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .tm-head {
      padding: 2px 4px 7px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.18);
      margin-bottom: 2px;
    }
    .tm-title {
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.7px;
      color: #ffffff;
    }
    .tm-sub {
      font-size: 11px;
      color: #d0d0d0;
    }
    #andromeda-target-menu button.nf {
      color: #c6c6c6;
    }
  `;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'andromeda-conn-overlays';
  root.innerHTML = `
    <div id="andromeda-hail-wrap" hidden>
      <div id="andromeda-hail-card" hidden>
        <h4 id="hail-title">CONN · INCOMING HAIL</h4>
        <div class="hail-meta" id="hail-meta"></div>
        <p id="hail-body"></p>
        <div id="hail-choices"></div>
        <button type="button" id="hail-dismiss">Close channel</button>
      </div>
      <button type="button" id="andromeda-hail-btn">
        <span class="conn-dot"></span>
        <span id="hail-btn-label">HAIL · CONN</span>
        <span class="conn-badge live">SUBSPACE</span>
      </button>
    </div>
    <div id="andromeda-target-menu" role="menu" hidden></div>
  `;
  document.body.appendChild(root);

  const hailWrap = root.querySelector('#andromeda-hail-wrap');
  const hailBtn = root.querySelector('#andromeda-hail-btn');
  const hailCard = root.querySelector('#andromeda-hail-card');
  const hailTitle = root.querySelector('#hail-title');
  const hailMeta = root.querySelector('#hail-meta');
  const hailBody = root.querySelector('#hail-body');
  const hailChoices = root.querySelector('#hail-choices');
  const hailBtnLabel = root.querySelector('#hail-btn-label');
  const hailDismiss = root.querySelector('#hail-dismiss');
  const menu = root.querySelector('#andromeda-target-menu');

  let activeHail = null;
  let currentTarget = null;
  let disposed = false;

  function renderHailSession(overrideReply = null) {
    if (!activeHail) return;
    if (activeHail.systemID) {
      const session = buildHailSession(activeHail.systemID);
      if (session) {
        activeHail.session = session;
        const f = session.faction;
        hailBtnLabel.textContent = `HAIL: ${f.name}`;
        hailTitle.textContent = `CONN · ${f.name}`;
        hailMeta.textContent = `${f.leader} (${f.tier}) · Standing: ${f.band >= 0 ? '+' : ''}${f.band} (${f.bandLabel})`;
        hailBody.textContent = overrideReply || session.greeting;
        hailChoices.innerHTML = session.choices
          .map(c => `<button type="button" data-hail-choice="${escapeHTML(c.id)}"><span>${escapeHTML(c.label)}</span></button>`)
          .join('');
        return;
      }
    }

    hailBtnLabel.textContent = `HAIL: ${activeHail.from}`;
    hailTitle.textContent = `CONN · ${activeHail.from}`;
    hailMeta.textContent = 'Subspace frequency open';
    hailBody.textContent = overrideReply || activeHail.note;
    hailChoices.innerHTML = '';
  }

  function setIncomingHail(detail) {
    if (disposed) return;
    if (!detail || !detail.active) {
      activeHail = null;
      hailWrap.hidden = true;
      hailCard.hidden = true;
      hailChoices.replaceChildren();
      window.dispatchEvent(new CustomEvent('andromeda:incoming-hail-changed', { detail: { active: false } }));
      return;
    }

    const systemID = detail.systemID || null;
    const faction = systemID ? getSystemFaction(systemID) : null;
    activeHail = {
      systemID,
      from: String(detail.from || faction?.name || 'Unknown Subspace Vessel'),
      note: String(
        detail.note ||
        faction?.greeting ||
        'Subspace greeting received on standard Starfleet frequencies.'
      )
    };
    renderHailSession();
    hailWrap.hidden = false;
    hailCard.hidden = !detail.openCard;
    window.dispatchEvent(
      new CustomEvent('andromeda:incoming-hail-changed', {
        detail: { active: true, systemID, from: activeHail.from }
      })
    );
  }

  function closeTargetMenu() {
    if (disposed) return;
    currentTarget = null;
    menu.hidden = true;
    menu.replaceChildren();
  }

  function openTargetMenu(detail) {
    if (disposed || !detail) return;
    currentTarget = detail;

    const sysId = detail.systemID || (detail.kind === 'star' ? detail.id : null);
    const faction = sysId ? getSystemFaction(sysId) : null;

    const actions = [];
    if (detail.canEnter) {
      actions.push({
        id: 'enter',
        label: 'Enter Solar System',
        nf: false
      });
    } else {
      actions.push({
        id: 'approach',
        label: detail.kind === 'planet' ? 'Fly To / Orbit' : 'Approach / Set Course',
        nf: false
      });
    }

    actions.push(
      { id: 'science', label: 'Inspect on Science [4]', nf: false },
      { id: 'hail', label: faction ? `Hail (${faction.name})` : 'Hail (Scan Channel)', nf: false },
      { id: 'trade', label: 'Trade [Command]', nf: false },
      { id: 'phasers', label: 'Fire Phasers', nf: true },
      { id: 'torpedoes', label: 'Fire Torpedoes', nf: true }
    );

    menu.innerHTML = `
      <div class="tm-head">
        <div class="tm-title">${escapeHTML(detail.name || detail.id || 'Target')}</div>
        <div class="tm-sub">${escapeHTML(detail.subtitle || '')}${faction ? ` · ${escapeHTML(faction.name)}` : ''}</div>
      </div>
      ${actions
        .map(
          a => `
        <button type="button" data-tm-act="${a.id}" class="${a.nf ? 'nf' : ''}">
          <span>${escapeHTML(a.label)}</span>
          ${a.nf ? '<span class="conn-badge">NON-FUNCTIONAL</span>' : ''}
        </button>
      `
        )
        .join('')}
    `;

    menu.hidden = false;
    const rect = menu.getBoundingClientRect();
    const x = Math.max(
      8,
      Math.min(window.innerWidth - (rect.width || 260) - 10, (detail.clientX ?? 24) + 8)
    );
    const y = Math.max(
      8,
      Math.min(window.innerHeight - (rect.height || 260) - 10, (detail.clientY ?? 24) + 8)
    );
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
  }

  hailBtn.addEventListener('click', event => {
    event.stopPropagation();
    if (!hailCard.hidden) {
      hailCard.hidden = true;
    } else {
      renderHailSession();
      hailCard.hidden = false;
    }
  });

  hailChoices.addEventListener('click', event => {
    event.stopPropagation();
    const btn = event.target.closest('[data-hail-choice]');
    if (!btn || !activeHail?.systemID) return;
    const choiceId = btn.dataset.hailChoice;
    const result = resolveHailChoice(activeHail.systemID, choiceId);
    renderHailSession(result.reply);
    if (result.reply) onReport?.(result.reply);
    if (result.openTrade) {
      onOpenTrade?.({ systemID: activeHail.systemID, faction: result.faction });
    }
  });

  hailDismiss.addEventListener('click', event => {
    event.stopPropagation();
    setIncomingHail(null);
  });

  menu.addEventListener('click', event => {
    event.stopPropagation();
    const btn = event.target.closest('[data-tm-act]');
    if (!btn || !currentTarget) return;
    const act = btn.dataset.tmAct;
    const target = currentTarget;
    closeTargetMenu();

    if (act === 'enter') {
      onEnterSystem?.(target);
      return;
    }
    if (act === 'approach') {
      onApproach?.(target);
      return;
    }
    if (act === 'science') {
      onInspectScience?.(target);
      return;
    }
    if (act === 'hail') {
      const sysId = target.systemID || (target.kind === 'star' ? target.id : null);
      const faction = sysId ? getSystemFaction(sysId) : null;
      if (faction) {
        setIncomingHail({
          active: true,
          systemID: sysId,
          from: faction.name,
          openCard: true
        });
        onReport?.(`Opened subspace channel to ${faction.name} in ${sysId}.`);
      } else {
        onReport?.(`No subspace transponder or inhabited civilization detected at ${target.name || target.id}.`);
      }
      return;
    }
    if (act === 'trade') {
      onOpenTrade?.(target);
      return;
    }

    const label = {
      phasers: 'Fire Phasers',
      torpedoes: 'Fire Torpedoes'
    }[act] || act;
    onReport?.(`${label} on ${target.name || target.id}: NON-FUNCTIONAL in this milestone.`);
  });

  const onWindowPointerDown = event => {
    if (!menu.hidden && !menu.contains(event.target)) {
      closeTargetMenu();
    }
  };
  const onIncomingHailEvent = event => setIncomingHail(event.detail);
  const onContextMenuEvent = event => openTargetMenu(event.detail);
  const onKeyDown = event => {
    if (event.key === 'Escape' && !menu.hidden) {
      closeTargetMenu();
    }
  };

  window.addEventListener('pointerdown', onWindowPointerDown);
  window.addEventListener('andromeda:incoming-hail', onIncomingHailEvent);
  window.addEventListener('andromeda:target-context-menu', onContextMenuEvent);
  window.addEventListener('keydown', onKeyDown);

  return {
    setIncomingHail,
    openTargetMenu,
    closeTargetMenu,
    isMenuOpen: () => !menu.hidden,
    dispose() {
      if (disposed) return;
      disposed = true;
      window.removeEventListener('pointerdown', onWindowPointerDown);
      window.removeEventListener('andromeda:incoming-hail', onIncomingHailEvent);
      window.removeEventListener('andromeda:target-context-menu', onContextMenuEvent);
      window.removeEventListener('keydown', onKeyDown);
      root.remove();
      style.remove();
    }
  };
}
