/**
 * Andromeda Diplomacy, Reputation (-100..+100 / bands -5..+5),
 * CONN Subspace Dialogue, Trade Credits, and Market Barter Engine.
 */

import { ANDROMEDA_RACES, getSystemFaction, getFactionHomeSystem } from './andromedaData.js';
import { speakTextWithSettings, prefetchRaceLines } from './voiceSettings.js';

const DIPLO_STORAGE_KEY = 'andromeda.diplomacy.v1';
const STARTING_CREDITS = 1500;

export const REPUTATION_BANDS = Object.freeze({
  5: { name: 'Allied', summary: 'Military support, best prices (-15%)' },
  4: { name: 'Confidant', summary: 'Tech & artifact trade, officer offers (-12%)' },
  3: { name: 'Trusted', summary: 'Rare goods, bigger missions (-9%)' },
  2: { name: 'Friendly', summary: 'Better prices, shared sensor info (-6%)' },
  1: { name: 'Acquaintance', summary: 'Hails answered, basic trade (-3%)' },
  0: { name: 'Unknown', summary: 'Standard dealings (0%)' },
  '-1': { name: 'Wary', summary: 'Cold hails, worse prices (+3%)' },
  '-2': { name: 'Unfriendly', summary: 'Limited goods, refuses missions (+6%)' },
  '-3': { name: 'Hostile', summary: 'Refuses trade and open hails' },
  '-4': { name: 'Aggressive', summary: 'Warning shots and threats' },
  '-5': { name: 'Enemy', summary: 'Attacks on sight' }
});

export const TRADE_CATALOG = Object.freeze([
  { id: 'food-10', kind: 'cargo', itemID: 'food', amount: 10, label: 'Hydroponic Rations (+10% Food)', basePrice: 120, unit: '% food' },
  { id: 'repair-5', kind: 'cargo', itemID: 'repairMaterial', amount: 5000, label: 'Hull Alloy Bulk (+5.000 Repair Units)', basePrice: 150, unit: 'units' },
  { id: 'repair-20', kind: 'cargo', itemID: 'repairMaterial', amount: 20000, label: 'Dockyard Alloy Crate (+20.000 Repair Units)', basePrice: 540, unit: 'units' },
  { id: 'torp-5', kind: 'cargo', itemID: 'class7Torpedoes', amount: 5, label: 'Class 7 Photon Torpedoes (+5)', basePrice: 280, unit: 'torpedoes' },
  { id: 'am-25', kind: 'fuel', itemID: 'antimatter', amount: 25, label: 'Antimatter Containment (+25 Units)', basePrice: 210, unit: 'units' },
  { id: 'deut-50', kind: 'fuel', itemID: 'deuterium', amount: 50, label: 'Cryogenic Deuterium (+50 Units)', basePrice: 140, unit: 'units' }
]);

function createDefaultState() {
  const reputation = {};
  const contacted = {};
  for (const race of ANDROMEDA_RACES) {
    reputation[race.id] = 0;
    contacted[race.id] = false;
  }
  return {
    credits: STARTING_CREDITS,
    reputation,
    contacted,
    scannedTargets: {},
    log: []
  };
}

let state = loadState();

function loadState() {
  const base = createDefaultState();
  try {
    const raw = localStorage.getItem(DIPLO_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return base;
    if (typeof parsed.credits === 'number' && Number.isFinite(parsed.credits) && parsed.credits >= 0) {
      base.credits = Math.round(parsed.credits);
    }
    for (const race of ANDROMEDA_RACES) {
      const s = parsed.reputation?.[race.id];
      if (typeof s === 'number' && Number.isFinite(s)) {
        base.reputation[race.id] = Math.max(-100, Math.min(100, Math.round(s)));
      }
      base.contacted[race.id] = Boolean(parsed.contacted?.[race.id]);
    }
    if (parsed.scannedTargets && typeof parsed.scannedTargets === 'object') {
      base.scannedTargets = { ...parsed.scannedTargets };
    }
    if (Array.isArray(parsed.log)) {
      base.log = parsed.log.slice(0, 40);
    }
  } catch {
    // Ignore storage restriction errors.
  }
  return base;
}

function saveState(reason = 'updated') {
  try {
    localStorage.setItem(DIPLO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage issues.
  }
  window.dispatchEvent(new CustomEvent('andromeda:diplomacy-changed', { detail: { reason } }));
}

export function reputationBand(score) {
  const abs = Math.abs(score);
  if (abs <= 10) return 0;
  const band = Math.min(5, Math.ceil((abs - 10) / 20));
  return score >= 0 ? band : -band;
}

export function getRaceStatus(raceId) {
  const race = ANDROMEDA_RACES.find(r => r.id === raceId);
  if (!race) return null;
  const score = state.reputation[raceId] ?? 0;
  const band = reputationBand(score);
  const bandInfo = REPUTATION_BANDS[String(band)] || REPUTATION_BANDS[0];
  const tradeAllowed = band >= (race.tradeThreshold ?? 1) && band > -3;
  const priceMultiplier = 1 - band * 0.03;

  return {
    ...race,
    homeSystemID: getFactionHomeSystem(raceId),
    contacted: Boolean(state.contacted[raceId]),
    score,
    band,
    bandLabel: bandInfo.name,
    bandSummary: bandInfo.summary,
    tradeAllowed,
    priceMultiplier
  };
}

export function getAllRaceStatuses() {
  return ANDROMEDA_RACES.map(r => getRaceStatus(r.id));
}

export function getTradeCredits() {
  return state.credits;
}

export function getDiplomacyLog() {
  return [...state.log];
}

function addDiploLog(text) {
  state.log.unshift({
    at: new Date().toISOString(),
    text: String(text)
  });
  state.log = state.log.slice(0, 40);
}

export function markRaceContacted(raceId) {
  if (!(raceId in state.contacted)) return false;
  if (!state.contacted[raceId]) {
    state.contacted[raceId] = true;
    const race = ANDROMEDA_RACES.find(r => r.id === raceId);
    addDiploLog(`First Contact established with ${race?.name || raceId} (${race?.leader || 'Envoy'}).`);
    saveState('contacted');
    return true;
  }
  return false;
}

export function adjustReputation(raceId, delta, reason = '') {
  if (!(raceId in state.reputation)) return null;
  const before = state.reputation[raceId];
  // Blueprint rule: gains shrink slightly as standing rises; losses hit harder.
  let effectiveDelta = delta;
  if (delta > 0 && before > 20) {
    effectiveDelta = Math.max(1, Math.round(delta * (1 - before / 150)));
  } else if (delta < 0) {
    effectiveDelta = Math.round(delta * 1.2);
  }
  const after = Math.max(-100, Math.min(100, before + effectiveDelta));
  state.reputation[raceId] = after;
  state.contacted[raceId] = true;
  const race = ANDROMEDA_RACES.find(r => r.id === raceId);
  if (reason) {
    addDiploLog(`${race?.name || raceId}: ${reason} (${effectiveDelta >= 0 ? '+' : ''}${effectiveDelta} rep -> ${after})`);
  }
  saveState('reputation');
  return getRaceStatus(raceId);
}

export function recordScienceScan(targetKey, label) {
  if (!targetKey || state.scannedTargets[targetKey]) return { firstScan: false, reward: 0 };
  state.scannedTargets[targetKey] = new Date().toISOString();
  const reward = targetKey.startsWith('s:') ? 60 : 35;
  state.credits += reward;
  addDiploLog(`Science Survey logged for ${label}: +${reward} CR telemetry stipend.`);
  saveState('scan');
  return { firstScan: true, reward, credits: state.credits };
}

export function speakLeaderLine(raceId, text, prefetchLines = null) {
  const race = raceId ? ANDROMEDA_RACES.find(r => r.id === raceId) : null;
  return speakTextWithSettings(text, {
    raceId,
    raceVoice: race?.voice || null,
    speaker: race?.leader || 'Subspace Transmission',
    prefetchLines
  });
}

export function prefetchLeaderLines(raceId, lines) {
  return prefetchRaceLines(raceId, lines);
}

export function buildHailSession(systemID) {
  const faction = getSystemFaction(systemID);
  if (!faction) return null;
  markRaceContacted(faction.id);
  const status = getRaceStatus(faction.id);

  const choices = [
    {
      id: 'diplomatic',
      label: 'Transmit peaceful Federation greeting (D20 Diplomacy)',
      description: 'Formal Captain-to-Leader subspace courtesy.'
    },
    {
      id: 'charts',
      label: 'Share non-sensitive Milky Way star charts (+Credits)',
      description: 'Exchange scientific data to build goodwill.'
    },
    {
      id: 'trade',
      label: status.tradeAllowed
        ? 'Open Trade & Supply Channel [Command -> Trade]'
        : `Request Trade Access (Requires Band +${faction.tradeThreshold})`,
      description: status.tradeAllowed
        ? 'Opens Command Trade Panel with local faction pricing.'
        : 'Attempt to persuade the faction to permit orbital barter.'
    },
    {
      id: 'firm',
      label: 'Assert starship defenses & hold perimeter',
      description: 'Firm Starfleet posture.'
    }
  ];

  const spokenGreeting = status.band <= -3
    ? `You are unwelcome here, intruder. Leave ${systemID} immediately.`
    : faction.greeting;

  const prefetchLines = [
    'Well spoken, Captain. Our ships will note your transponder favorably.',
    'We appreciate the updated sensor logs, Captain.',
    status.tradeAllowed
      ? 'Trade channel authenticated. Opening cargo barter ledger.'
      : 'Very well—our orbital merchants will honor your barter request.'
  ];

  return {
    systemID,
    faction: status,
    greeting: `${status.leader}: "${spokenGreeting}"`,
    spokenGreeting,
    prefetchLines,
    choices
  };
}

export function resolveHailChoice(systemID, choiceId) {
  const faction = getSystemFaction(systemID);
  if (!faction) return { ok: false, message: 'No faction in this system.' };
  const status = getRaceStatus(faction.id);
  const roll = Math.floor(Math.random() * 20) + 1;
  const mod = Math.floor(status.band / 2);
  const total = roll + mod;

  if (choiceId === 'diplomatic') {
    const success = total >= (faction.id === 'vorrak' || faction.id === 'silth' ? 12 : 8);
    const delta = success ? 8 : -3;
    const next = adjustReputation(
      faction.id,
      delta,
      `Diplomatic channel roll ${roll}${mod >= 0 ? '+' : ''}${mod}=${total}`
    );
    const spoken = success
      ? 'Well spoken, Captain. Our ships will note your transponder favorably.'
      : 'Empty words from an unknown hull. Prove your intentions with actions.';
    const line = `${faction.leader}: "${spoken}"`;
    speakLeaderLine(faction.id, spoken);
    return {
      ok: true,
      roll,
      total,
      delta,
      faction: next,
      reply: `${line} (D20: ${roll}${mod >= 0 ? '+' : ''}${mod} = ${total})`,
      openTrade: false
    };
  }

  if (choiceId === 'charts') {
    const alreadyKey = `charts:${faction.id}`;
    const bonusCredits = state.scannedTargets[alreadyKey] ? 0 : 90;
    state.scannedTargets[alreadyKey] = new Date().toISOString();
    state.credits += bonusCredits;
    const next = adjustReputation(faction.id, bonusCredits > 0 ? 7 : 2, 'Shared stellar cartography');
    const spoken = bonusCredits > 0
      ? `Fascinating Milky Way astrometrics! Take ${bonusCredits} CR for the archive.`
      : 'We appreciate the updated sensor logs, Captain.';
    const line = `${faction.leader}: "${spoken}"`;
    speakLeaderLine(faction.id, spoken);
    return {
      ok: true,
      delta: bonusCredits > 0 ? 7 : 2,
      creditsAwarded: bonusCredits,
      faction: next,
      reply: line,
      openTrade: false
    };
  }

  if (choiceId === 'trade') {
    if (status.tradeAllowed) {
      const spoken = 'Trade channel authenticated. Opening cargo barter ledger.';
      const line = `${faction.leader}: "${spoken}"`;
      speakLeaderLine(faction.id, spoken);
      return {
        ok: true,
        faction: status,
        reply: line,
        openTrade: true
      };
    }
    const success = total >= 11;
    const delta = success ? 12 : -2;
    const next = adjustReputation(faction.id, delta, success ? 'Trade permit granted' : 'Trade request rebuffed');
    const spoken = next.tradeAllowed
      ? 'Very well—our orbital merchants will honor your barter request.'
      : `Your standing (${next.bandLabel}) is insufficient for trade clearance.`;
    const line = `${faction.leader}: "${spoken}"`;
    speakLeaderLine(faction.id, spoken);
    return {
      ok: true,
      delta,
      faction: next,
      reply: `${line} (D20: ${total})`,
      openTrade: next.tradeAllowed
    };
  }

  // 'firm'
  const delta = faction.id === 'vorrak' ? 4 : -4;
  const next = adjustReputation(faction.id, delta, 'Asserted defensive perimeter');
  const spoken = faction.id === 'vorrak'
    ? 'Hah! A Starfleet vessel with teeth. Perhaps you earn some respect.'
    : 'Hostile posturing is noted in our sensor logs.';
  const line = `${faction.leader}: "${spoken}"`;
  speakLeaderLine(faction.id, spoken);
  return {
    ok: true,
    delta,
    faction: next,
    reply: line,
    openTrade: false
  };
}

export function getMarketContext(currentSystemID) {
  const faction = currentSystemID ? getSystemFaction(currentSystemID) : null;
  if (faction) {
    const status = getRaceStatus(faction.id);
    return {
      mode: 'faction',
      systemID: currentSystemID,
      faction: status,
      partnerLabel: `${status.name} (${status.leader})`,
      tradeAllowed: status.tradeAllowed,
      priceMultiplier: status.priceMultiplier,
      note: status.tradeAllowed
        ? `Local ${status.tier} exchange active (${status.bandLabel}, ${Math.round((status.priceMultiplier - 1) * 100)}% price adj).`
        : `${status.name} requires Band +${status.tradeThreshold} (current: ${status.band}) to trade. Hail them via CONN first.`
    };
  }

  return {
    mode: 'replicator',
    systemID: currentSystemID || null,
    faction: null,
    partnerLabel: currentSystemID
      ? `Deep-Space Salvage / Replicator Exchange (${currentSystemID})`
      : 'Shipboard Emergency Replicator Exchange',
    tradeAllowed: true,
    priceMultiplier: 1.15,
    note: 'No alien trade hub in range. Shipboard replicator & salvage synthesizer operates at +15% energy surcharge.'
  };
}

export function executeMarketPurchase(itemCatalogId, { currentSystemID, store, resupplyCargo, resupplyFuel }) {
  const offer = TRADE_CATALOG.find(o => o.id === itemCatalogId);
  if (!offer) return { ok: false, message: 'Unknown trade item.' };
  if (!store || !resupplyCargo || !resupplyFuel) {
    return { ok: false, message: 'Ship supply systems are not connected yet.' };
  }

  const ctx = getMarketContext(currentSystemID);
  if (!ctx.tradeAllowed) {
    return { ok: false, message: ctx.note };
  }

  const price = Math.max(10, Math.round(offer.basePrice * ctx.priceMultiplier));
  if (state.credits < price) {
    return { ok: false, message: `Insufficient credits (${price} CR required, ${state.credits} CR available).` };
  }

  let res;
  if (offer.kind === 'cargo') {
    res = resupplyCargo({
      itemID: offer.itemID,
      amount: offer.amount,
      reason: `Trade purchase (${ctx.partnerLabel})`
    });
  } else {
    res = resupplyFuel({
      [offer.itemID]: offer.amount,
      reason: `Fuel trade (${ctx.partnerLabel})`
    });
  }

  if (!res || res.ok === false) {
    return { ok: false, message: res?.message || 'Storage is already full or rejected the transfer.' };
  }

  state.credits -= price;
  addDiploLog(`Purchased ${offer.label} at ${ctx.partnerLabel} for ${price} CR.`);
  saveState('trade');
  return {
    ok: true,
    price,
    credits: state.credits,
    message: `Transferred ${offer.label} for ${price} CR.`
  };
}
