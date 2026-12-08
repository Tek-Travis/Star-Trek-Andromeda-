/**
 * Local Text-to-Voice (SpeechSynthesis) preferences for Diplomacy / CONN hails.
 * Supports global settings (enabled, voiceURI, rate, pitch, volume) plus
 * per-faction voice overrides across the 10 Andromeda civilizations.
 */

import { isConsoleMuted } from './consoles/lcarsHost.js';

export const TTS_STORAGE_KEY = 'andromeda.tts.settings.v1';

const clamp = (v, lo, hi, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
};

const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  voiceURI: '',
  rate: 1.0,
  pitch: 1.0,
  volume: 0.7,
  factions: {}
});

function sanitizeFactionEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const voiceURI = typeof raw.voiceURI === 'string' ? raw.voiceURI : '';
  const rate = raw.rate === null || raw.rate === undefined || raw.rate === ''
    ? null
    : clamp(raw.rate, 0.5, 2.0, 1.0);
  const pitch = raw.pitch === null || raw.pitch === undefined || raw.pitch === ''
    ? null
    : clamp(raw.pitch, 0.3, 2.0, 1.0);
  if (!voiceURI && rate === null && pitch === null) return null;
  return { voiceURI, rate, pitch };
}

function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const factions = {};
  if (src.factions && typeof src.factions === 'object') {
    for (const [raceId, entry] of Object.entries(src.factions)) {
      const clean = sanitizeFactionEntry(entry);
      if (clean) factions[raceId] = clean;
    }
  }
  return {
    enabled: src.enabled !== false,
    voiceURI: typeof src.voiceURI === 'string' ? src.voiceURI : '',
    rate: clamp(src.rate, 0.5, 2.0, DEFAULT_SETTINGS.rate),
    pitch: clamp(src.pitch, 0.3, 2.0, DEFAULT_SETTINGS.pitch),
    volume: clamp(src.volume, 0, 1.0, DEFAULT_SETTINGS.volume),
    factions
  };
}

let cached = null;

export function loadVoiceSettings() {
  let raw = null;
  try {
    if (typeof localStorage !== 'undefined') {
      raw = JSON.parse(localStorage.getItem(TTS_STORAGE_KEY) || 'null');
    }
  } catch {
    raw = null;
  }
  cached = sanitizeSettings(raw);
  return cached;
}

cached = loadVoiceSettings();

export function getVoiceSettings() {
  return cached || loadVoiceSettings();
}

function persist(next) {
  cached = sanitizeSettings(next);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TTS_STORAGE_KEY, JSON.stringify(cached));
    }
  } catch {
    // Ignore storage restriction issues.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('andromeda:tts-settings-changed', { detail: cached }));
  }
  return cached;
}

export function saveVoiceSettings(patch) {
  const cur = getVoiceSettings();
  return persist({
    ...cur,
    ...(patch || {}),
    factions: patch?.factions !== undefined ? patch.factions : cur.factions
  });
}

export function setFactionVoiceOverride(raceId, patch) {
  if (!raceId) return getVoiceSettings();
  const cur = getVoiceSettings();
  const nextFactions = { ...cur.factions };
  const merged = { ...(nextFactions[raceId] || {}), ...(patch || {}) };
  const clean = sanitizeFactionEntry(merged);
  if (clean) nextFactions[raceId] = clean;
  else delete nextFactions[raceId];
  return persist({ ...cur, factions: nextFactions });
}

export function clearFactionVoiceOverride(raceId) {
  if (!raceId) return getVoiceSettings();
  const cur = getVoiceSettings();
  const nextFactions = { ...cur.factions };
  delete nextFactions[raceId];
  return persist({ ...cur, factions: nextFactions });
}

export function resetVoiceSettings() {
  return persist({
    ...DEFAULT_SETTINGS,
    factions: {}
  });
}

export function listAvailableVoices() {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
    const list = window.speechSynthesis.getVoices() || [];
    return [...list].sort((a, b) => {
      if (Boolean(a.default) !== Boolean(b.default)) return a.default ? -1 : 1;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
  } catch {
    return [];
  }
}

export function onVoicesChanged(callback) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof callback !== 'function') {
    return () => {};
  }
  const synth = window.speechSynthesis;
  const handler = () => callback(listAvailableVoices());
  if (typeof synth.addEventListener === 'function') {
    synth.addEventListener('voiceschanged', handler);
    return () => synth.removeEventListener('voiceschanged', handler);
  }
  const prev = synth.onvoiceschanged;
  synth.onvoiceschanged = event => {
    if (typeof prev === 'function') prev(event);
    handler();
  };
  return () => {
    if (synth.onvoiceschanged) synth.onvoiceschanged = prev || null;
  };
}

export function stopSpeaking() {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore browser speech synthesis restrictions.
  }
}

export function resolveVoiceParams(raceId = null, raceVoice = null) {
  const cfg = getVoiceSettings();
  const ov = raceId ? cfg.factions?.[raceId] : null;
  const voiceURI = ov?.voiceURI || cfg.voiceURI || '';
  const baseRate = raceVoice?.rate ?? 1.0;
  const basePitch = raceVoice?.pitch ?? 1.0;

  return {
    enabled: cfg.enabled,
    voiceURI,
    rate: clamp(ov?.rate ?? baseRate * cfg.rate, 0.5, 2.0, 1.0),
    pitch: clamp(ov?.pitch ?? basePitch * cfg.pitch, 0.3, 2.0, 1.0),
    volume: clamp(cfg.volume, 0, 1.0, 0.7)
  };
}

export function speakTextWithSettings(text, { raceId = null, raceVoice = null } = {}) {
  const cfg = getVoiceSettings();
  if (!cfg.enabled) return { ok: false, reason: 'Text-to-Voice is disabled in Settings.' };
  if (isConsoleMuted()) return { ok: false, reason: 'Console Audio is muted.' };

  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return { ok: false, reason: 'Browser SpeechSynthesis is unavailable.' };
    }
    const params = resolveVoiceParams(raceId, raceVoice);
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(String(text || ''));
    if (params.voiceURI) {
      const match = listAvailableVoices().find(
        v => v.voiceURI === params.voiceURI || v.name === params.voiceURI
      );
      if (match) utter.voice = match;
    }
    utter.rate = params.rate;
    utter.pitch = params.pitch;
    utter.volume = params.volume;
    window.speechSynthesis.speak(utter);
    return { ok: true, params };
  } catch {
    return { ok: false, reason: 'Speech synthesis failed.' };
  }
}
