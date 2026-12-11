/**
 * CONN overlays:
 *   1) Bottom-right incoming HAIL button + live subspace diplomacy dialogue card
 *      with alien leader portraits, Kokoro voice playback, subtitles, loading
 *      indicator, and skip/interrupt control.
 *   2) Right-click Target Click Options Menu on stars & planets without
 *      breaking left-click navigation or right-drag camera rotation.
 */

import { buildHailSession, resolveHailChoice, speakLeaderLine } from '../diplomacy.js';
import { getSystemFaction } from '../andromedaData.js';
import { getRacePortraitUrl } from '../audio/voiceProfiles.js';
import {
  stopSpeaking,
  onVoiceStateChanged,
  getVoiceEngineState,
  unlockVoiceAudio,
  resumeBlockedVoice,
  retryKokoroModel
} from '../voiceSettings.js';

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
      width: min(410px, calc(100vw - 32px));
      max-height: min(82vh, calc(100vh - 84px));
      overflow-y: auto;
      padding: 14px 16px;
      border-radius: 12px;
      border: 1px solid rgba(255, 255, 255, 0.34);
      background: rgba(34, 37, 42, 0.92);
      -webkit-backdrop-filter: blur(18px);
      backdrop-filter: blur(18px);
      box-shadow: 0 14px 42px rgba(0, 0, 0, 0.58), inset 0 1px 0 rgba(255, 255, 255, 0.16);
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .hail-portrait-stage {
      position: relative;
      width: 100%;
      height: 190px;
      border-radius: 8px;
      overflow: hidden;
      border: 1px solid rgba(255, 255, 255, 0.2);
      background: radial-gradient(circle at 50% 34%, rgba(120, 178, 232, 0.2), rgba(12, 16, 24, 0.96) 72%);
      display: flex;
      align-items: flex-end;
      justify-content: center;
      flex-shrink: 0;
    }
    .hail-portrait-stage img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      object-position: center bottom;
      display: block;
      filter: drop-shadow(0 8px 18px rgba(0, 0, 0, 0.65));
    }
    .hail-portrait-fallback {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 6px;
      color: #b7cde4;
      font-size: 12px;
      text-align: center;
      padding: 12px;
    }
    .hail-portrait-scrim {
      position: absolute;
      inset: 0;
      pointer-events: none;
      background: linear-gradient(to top, rgba(10, 13, 19, 0.88) 0%, rgba(10, 13, 19, 0.25) 36%, transparent 64%);
    }
    .hail-portrait-caption {
      position: absolute;
      left: 11px;
      right: 11px;
      bottom: 8px;
      pointer-events: none;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    #andromeda-hail-card h4 {
      margin: 0;
      font-size: 13px;
      letter-spacing: 0.7px;
      color: #ffffff;
      text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85);
    }
    .hail-meta {
      font-size: 11px;
      color: #b8dcff;
      text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85);
    }
    #andromeda-hail-card p {
      margin: 0;
      color: #eceff4;
      font-size: 12.5px;
      line-height: 1.48;
    }
    .hail-voice-box {
      padding: 8px 10px;
      border-radius: 7px;
      border: 1px solid rgba(153, 204, 255, 0.26);
      background: rgba(15, 20, 28, 0.7);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .hail-voice-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 11px;
      color: #9ecbff;
    }
    .hail-voice-progress-track {
      width: 100%;
      height: 4px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.14);
      overflow: hidden;
    }
    .hail-voice-progress-fill {
      height: 100%;
      width: 0%;
      background: #99ccff;
      transition: width 0.18s ease;
    }
    #hail-subtitle {
      font-size: 12px;
      line-height: 1.4;
      color: #ffffff;
      background: rgba(0, 0, 0, 0.35);
      padding: 6px 8px;
      border-radius: 5px;
      border: 1px solid rgba(255, 255, 255, 0.1);
    }
    #hail-skip-voice,
    #hail-play-voice,
    #hail-retry-voice {
      width: auto !important;
      flex: none;
      padding: 4px 9px !important;
      font-size: 11px !important;
      border-color: rgba(153, 204, 255, 0.45) !important;
      background: rgba(153, 204, 255, 0.14) !important;
      color: #e8f4ff !important;
    }
    #hail-skip-voice:hover,
    #hail-play-voice:hover,
    #hail-retry-voice:hover {
      background: rgba(153, 204, 255, 0.28) !important;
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
        <div class="hail-portrait-stage" id="hail-portrait-stage" hidden>
          <img id="hail-portrait-img" alt="" referrerpolicy="no-referrer">
          <div class="hail-portrait-fallback" id="hail-portrait-fallback" hidden>
            <svg width="46" height="46" viewBox="0 0 48 48" fill="none" aria-hidden="true">
              <circle cx="24" cy="24" r="20" stroke="currentColor" stroke-width="1.5" opacity="0.6"/>
              <circle cx="24" cy="18" r="7" stroke="currentColor" stroke-width="1.5"/>
              <path d="M12 38c2.8-6 7.4-9 12-9s9.2 3 12 9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            </svg>
            <span id="hail-portrait-fallback-label">Subspace Signal</span>
          </div>
          <div class="hail-portrait-scrim"></div>
          <div class="hail-portrait-caption">
            <h4 id="hail-title">CONN · INCOMING HAIL</h4>
            <div class="hail-meta" id="hail-meta"></div>
          </div>
        </div>
        <div id="hail-no-portrait-head" hidden>
          <h4 id="hail-title-plain">CONN · INCOMING HAIL</h4>
          <div class="hail-meta" id="hail-meta-plain"></div>
        </div>
        <p id="hail-body"></p>
        <div class="hail-voice-box" id="hail-voice-box" hidden>
          <div class="hail-voice-top">
            <span id="hail-voice-status">Subspace Voice</span>
            <div style="display:flex;gap:6px;align-items:center">
              <button type="button" id="hail-play-voice" hidden>Play Voice</button>
              <button type="button" id="hail-retry-voice" hidden>Retry Voice</button>
              <button type="button" id="hail-skip-voice" hidden>Skip Voice</button>
            </div>
          </div>
          <div class="hail-voice-progress-track" id="hail-voice-progress-track" hidden>
            <div class="hail-voice-progress-fill" id="hail-voice-progress-fill"></div>
          </div>
          <p id="hail-subtitle" hidden></p>
        </div>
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
  const portraitStage = root.querySelector('#hail-portrait-stage');
  const portraitImg = root.querySelector('#hail-portrait-img');
  const portraitFallback = root.querySelector('#hail-portrait-fallback');
  const portraitFallbackLabel = root.querySelector('#hail-portrait-fallback-label');
  const noPortraitHead = root.querySelector('#hail-no-portrait-head');
  const hailTitle = root.querySelector('#hail-title');
  const hailMeta = root.querySelector('#hail-meta');
  const hailTitlePlain = root.querySelector('#hail-title-plain');
  const hailMetaPlain = root.querySelector('#hail-meta-plain');
  const hailBody = root.querySelector('#hail-body');
  const hailVoiceBox = root.querySelector('#hail-voice-box');
  const hailVoiceStatus = root.querySelector('#hail-voice-status');
  const hailVoiceProgressTrack = root.querySelector('#hail-voice-progress-track');
  const hailVoiceProgressFill = root.querySelector('#hail-voice-progress-fill');
  const hailSubtitle = root.querySelector('#hail-subtitle');
  const hailPlayVoice = root.querySelector('#hail-play-voice');
  const hailRetryVoice = root.querySelector('#hail-retry-voice');
  const hailSkipVoice = root.querySelector('#hail-skip-voice');
  const hailChoices = root.querySelector('#hail-choices');
  const hailBtnLabel = root.querySelector('#hail-btn-label');
  const hailDismiss = root.querySelector('#hail-dismiss');
  const menu = root.querySelector('#andromeda-target-menu');

  let activeHail = null;
  let currentTarget = null;
  let disposed = false;

  portraitImg.addEventListener('error', () => {
    portraitImg.hidden = true;
    portraitFallback.hidden = false;
  });

  function updatePortrait(faction) {
    const url = faction ? getRacePortraitUrl(faction.id) : null;
    if (!faction || !url) {
      portraitStage.hidden = true;
      noPortraitHead.hidden = false;
      portraitImg.removeAttribute('src');
      return;
    }

    portraitStage.hidden = false;
    noPortraitHead.hidden = true;
    portraitFallback.hidden = true;
    portraitImg.hidden = false;
    portraitImg.alt = `${faction.leader} — ${faction.name}`;
    portraitFallbackLabel.textContent = `${faction.leader} · ${faction.name}`;
    if (portraitImg.getAttribute('src') !== url) {
      portraitImg.setAttribute('src', url);
    }
  }

  function renderVoiceState(state) {
    if (disposed || !activeHail) {
      hailVoiceBox.hidden = true;
      return;
    }
    const vState = state || getVoiceEngineState();
    const isBlocked = vState.status === 'blocked' || Boolean(vState.needsAudioUnlock);
    const isError = vState.status === 'error' || Boolean(vState.error);
    const isBusy = vState.status === 'loading' || vState.status === 'generating' || vState.status === 'speaking' || isBlocked;
    const hasSubtitle = Boolean(vState.subtitle?.visible && vState.subtitle?.text);

    if (!isBusy && !hasSubtitle && !isError) {
      hailVoiceBox.hidden = true;
      return;
    }

    hailVoiceBox.hidden = false;
    hailVoiceStatus.textContent = vState.statusText || 'Subspace Voice';
    hailPlayVoice.hidden = !isBlocked;
    hailRetryVoice.hidden = !isError;
    hailSkipVoice.hidden = !isBusy;

    if (vState.status === 'loading') {
      hailVoiceProgressTrack.hidden = false;
      hailVoiceProgressFill.style.width = `${Math.max(4, Math.min(100, vState.progress || 0))}%`;
    } else if (vState.status === 'generating' && vState.sentenceTotal > 0) {
      hailVoiceProgressTrack.hidden = false;
      const pct = Math.round(((Math.max(1, vState.sentenceIndex) - 0.5) / vState.sentenceTotal) * 100);
      hailVoiceProgressFill.style.width = `${Math.max(8, Math.min(98, pct))}%`;
    } else {
      hailVoiceProgressTrack.hidden = true;
      hailVoiceProgressFill.style.width = '0%';
    }

    if (hasSubtitle) {
      hailSubtitle.hidden = false;
      const prefix = vState.subtitle.speaker ? `${vState.subtitle.speaker}: ` : '';
      hailSubtitle.textContent = `${prefix}${vState.subtitle.text}`;
    } else {
      hailSubtitle.hidden = true;
      hailSubtitle.textContent = '';
    }
  }

  function renderHailSession(overrideReply = null) {
    if (!activeHail) return;
    if (activeHail.systemID) {
      const session = buildHailSession(activeHail.systemID);
      if (session) {
        activeHail.session = session;
        const f = session.faction;
        updatePortrait(f);
        hailBtnLabel.textContent = `HAIL: ${f.name}`;
        hailTitle.textContent = `${f.leader} · ${f.name}`;
        hailMeta.textContent = `${f.tier} Power · ${f.archetype} · Standing: ${f.band >= 0 ? '+' : ''}${f.band} (${f.bandLabel})`;
        hailTitlePlain.textContent = hailTitle.textContent;
        hailMetaPlain.textContent = hailMeta.textContent;
        hailBody.textContent = overrideReply || session.greeting;
        hailChoices.innerHTML = session.choices
          .map(c => `<button type="button" data-hail-choice="${escapeHTML(c.id)}"><span>${escapeHTML(c.label)}</span></button>`)
          .join('');
        renderVoiceState();
        return;
      }
    }

    updatePortrait(null);
    hailBtnLabel.textContent = `HAIL: ${activeHail.from}`;
    hailTitlePlain.textContent = `CONN · ${activeHail.from}`;
    hailMetaPlain.textContent = 'Subspace frequency open';
    hailBody.textContent = overrideReply || activeHail.note;
    hailChoices.innerHTML = '';
    renderVoiceState();
  }

  function speakOpeningGreetingIfNeeded() {
    if (!activeHail || activeHail.greetingSpoken) return;
    activeHail.greetingSpoken = true;
    const session = activeHail.session;
    if (session?.faction?.id && session.spokenGreeting) {
      speakLeaderLine(session.faction.id, session.spokenGreeting, session.prefetchLines);
    } else if (activeHail.note) {
      speakLeaderLine(null, activeHail.note);
    }
  }

  function setIncomingHail(detail) {
    if (disposed) return;
    if (!detail || !detail.active) {
      activeHail = null;
      hailWrap.hidden = true;
      hailCard.hidden = true;
      hailChoices.replaceChildren();
      stopSpeaking({ clearSubtitle: true });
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
      ),
      greetingSpoken: false
    };
    renderHailSession();
    hailWrap.hidden = false;
    hailCard.hidden = !detail.openCard;
    if (detail.openCard) {
      speakOpeningGreetingIfNeeded();
    } else {
      stopSpeaking({ clearSubtitle: true });
    }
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
    unlockVoiceAudio();
    if (!hailCard.hidden) {
      hailCard.hidden = true;
      stopSpeaking();
    } else {
      renderHailSession();
      hailCard.hidden = false;
      speakOpeningGreetingIfNeeded();
    }
  });

  hailPlayVoice.addEventListener('click', event => {
    event.stopPropagation();
    void resumeBlockedVoice();
  });

  hailRetryVoice.addEventListener('click', event => {
    event.stopPropagation();
    unlockVoiceAudio();
    void retryKokoroModel().then(() => {
      if (activeHail) {
        activeHail.greetingSpoken = false;
        speakOpeningGreetingIfNeeded();
      }
    });
  });

  hailSkipVoice.addEventListener('click', event => {
    event.stopPropagation();
    stopSpeaking();
  });

  hailChoices.addEventListener('click', event => {
    event.stopPropagation();
    unlockVoiceAudio();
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
      unlockVoiceAudio();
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

  const unsubscribeVoice = onVoiceStateChanged(renderVoiceState);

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
      unsubscribeVoice();
      stopSpeaking({ clearSubtitle: true });
      window.removeEventListener('pointerdown', onWindowPointerDown);
      window.removeEventListener('andromeda:incoming-hail', onIncomingHailEvent);
      window.removeEventListener('andromeda:target-context-menu', onContextMenuEvent);
      window.removeEventListener('keydown', onKeyDown);
      root.remove();
      style.remove();
    }
  };
}
