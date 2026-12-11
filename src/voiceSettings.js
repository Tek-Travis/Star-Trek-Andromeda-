/**
 * Andromeda Alien Voice Engine (Kokoro-82M Static Web Worker + Web Audio DSP).
 *
 * - Powered exclusively by Kokoro-82M (`onnx-community/Kokoro-82M-v1.0-ONNX`, q8 WASM)
 *   running inside `<base>kokoro/kokoroWorker.js` with zero browser speechSynthesis fallback.
 * - Preloads automatically in the background at game launch (~88 MB cached in Cache API)
 *   and pre-warms all 10 race voice `.bin` files from `voices_acff40ec.json`.
 * - Streams multi-sentence transmissions sentence-by-sentence through Web Audio DSP so
 *   Sentence 1 starts speaking right away, then caches the full joined line in memory.
 * - Exposes a clean voice interface (`speak`, `stop`, `setVolume`, `setMuted`, `prefetch`),
 *   diagnostics, Audio Self-Test, Retry Kokoro, and console debug commands.
 */

import { ANDROMEDA_RACES } from './andromedaData.js';
import {
  loadVoiceProfiles,
  getVoiceProfilesSync,
  getVoiceProfile,
  computeModelSpeed
} from './audio/voiceProfiles.js';
import { playBufferWithAlienEffects } from './audio/alienEffects.js';
import { installLocalKokoroFetch, analyzePcmBuffer } from './audio/kokoroLocalFetch.js';

export const TTS_STORAGE_KEY = 'andromeda.tts.settings.v1';
const DEBUG_STORAGE_KEY = 'andromeda.tts.debug.v1';
const MAX_PCM_CACHE_ENTRIES = 64;

const clamp = (v, lo, hi, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
};

const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  subtitles: true,
  volume: 0.85,
  selectedTestRace: 'vorrak'
});

function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const selectedTestRace = typeof src.selectedTestRace === 'string' && src.selectedTestRace.trim()
    ? src.selectedTestRace.trim().toLowerCase()
    : DEFAULT_SETTINGS.selectedTestRace;
  return {
    enabled: src.enabled !== false,
    subtitles: src.subtitles !== false,
    volume: clamp(src.volume, 0, 1.0, DEFAULT_SETTINGS.volume),
    selectedTestRace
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
  if (activePlayback?.setVolume) {
    activePlayback.setVolume(cached.volume);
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
    ...(patch || {})
  });
}

export function resetVoiceSettings() {
  return persist({
    ...DEFAULT_SETTINGS
  });
}

export function setVolume(volume) {
  return saveVoiceSettings({ volume: clamp(volume, 0, 1.0, DEFAULT_SETTINGS.volume) });
}

export function setMuted(muted) {
  const nextEnabled = !muted;
  const updated = saveVoiceSettings({ enabled: nextEnabled });
  if (!nextEnabled) {
    stopSpeaking();
  }
  return updated;
}

// ---------------------------------------------------------------------------
// Kokoro Worker, Audio Cache, Streaming DSP Playback & Diagnostics
// ---------------------------------------------------------------------------

let audioCtx = null;
let audioUnlockedOnce = false;
let worker = null;
let workerUnavailable = false;
let modelReady = false;
let modelLoading = false;
let jobCounter = 0;
let activeSpeakToken = 0;
let activeWorkerJobId = null;
let activePlayback = null;
let activePrefetchTargets = [];
let pendingAudioReplay = null;
let elapsedTimer = null;
let activeSequenceId = 0;
let rawStage1TtsPromise = null;

const pendingJobs = new Map();
const pcmCache = new Map();

const engineState = {
  status: 'idle', // 'idle' | 'loading' | 'ready' | 'generating' | 'speaking' | 'blocked' | 'error'
  device: null,   // 'wasm' | null
  stage: 'idle',  // 'idle' | 'importing-runtime' | 'loading-local-model' | 'ready' | 'synthesizing' | 'speaking' | 'blocked' | 'error'
  progress: 0,
  bytesLoaded: 0,
  bytesTotal: 0,
  sentenceIndex: 0,
  sentenceTotal: 0,
  startedAt: 0,
  elapsedSec: 0,
  lastLatencyMs: 0,
  voicesWarmed: 0,
  voicesTotal: 10,
  audioContextState: 'uninitialized',
  needsAudioUnlock: false,
  statusText: 'Starting packaged Kokoro alien voice engine...',
  stageReport: '',
  error: null,
  cacheSize: 0,
  workerReady: false,
  subtitle: {
    visible: false,
    active: false,
    speaker: '',
    raceId: null,
    text: ''
  }
};

function syncAudioContextState() {
  engineState.audioContextState = audioCtx?.state || 'uninitialized';
}

function updateElapsedTick() {
  if (!engineState.startedAt) {
    engineState.elapsedSec = 0;
    return;
  }
  engineState.elapsedSec = Math.max(0, Math.floor((Date.now() - engineState.startedAt) / 1000));
}

function ensureElapsedTimer() {
  const needsTick = engineState.status === 'loading' || engineState.status === 'generating';
  if (needsTick && !elapsedTimer && typeof setInterval === 'function') {
    elapsedTimer = setInterval(() => {
      if (engineState.status !== 'loading' && engineState.status !== 'generating') {
        stopElapsedTimer();
        return;
      }
      const prev = engineState.elapsedSec;
      updateElapsedTick();
      if (engineState.elapsedSec !== prev) {
        notifyVoiceState();
      }
    }, 500);
  } else if (!needsTick && elapsedTimer) {
    stopElapsedTimer();
  }
}

function stopElapsedTimer() {
  if (elapsedTimer) {
    clearInterval(elapsedTimer);
    elapsedTimer = null;
  }
}

function notifyVoiceState() {
  engineState.cacheSize = pcmCache.size;
  syncAudioContextState();
  ensureElapsedTimer();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('andromeda:voice-state-changed', {
        detail: getVoiceEngineState()
      })
    );
  }
}

export function getVoiceEngineState() {
  syncAudioContextState();
  return {
    ...engineState,
    subtitle: { ...engineState.subtitle }
  };
}

export function onVoiceStateChanged(callback) {
  if (typeof window === 'undefined' || typeof callback !== 'function') {
    return () => {};
  }
  const handler = event => callback(event.detail);
  window.addEventListener('andromeda:voice-state-changed', handler);
  return () => window.removeEventListener('andromeda:voice-state-changed', handler);
}

function cachePut(key, entry) {
  if (pcmCache.has(key)) {
    pcmCache.delete(key);
  } else if (pcmCache.size >= MAX_PCM_CACHE_ENTRIES) {
    const oldestKey = pcmCache.keys().next().value;
    if (oldestKey) pcmCache.delete(oldestKey);
  }
  pcmCache.set(key, entry);
  engineState.cacheSize = pcmCache.size;
}

function concatFloat32Arrays(arrays) {
  let total = 0;
  for (const a of arrays) total += a.length;
  const out = new Float32Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function playSilentWarmup(ctx) {
  if (!ctx || audioUnlockedOnce) return;
  try {
    const buf = ctx.createBuffer(1, 1, ctx.sampleRate || 24000);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(0);
    audioUnlockedOnce = true;
  } catch (err) {
    console.warn('[voice] Silent AudioContext warmup warning:', err);
  }
}

export function unlockVoiceAudio() {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  syncAudioContextState();
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().then(() => {
      syncAudioContextState();
      playSilentWarmup(audioCtx);
      if (pendingAudioReplay) {
        void resumeBlockedVoice();
      } else {
        notifyVoiceState();
      }
    }).catch(err => {
      console.warn('[voice] AudioContext resume deferred until user gesture:', err?.message || err);
      syncAudioContextState();
    });
  } else {
    playSilentWarmup(audioCtx);
  }
  return audioCtx;
}

if (typeof window !== 'undefined') {
  const onGestureUnlock = () => {
    unlockVoiceAudio();
  };
  window.addEventListener('pointerdown', onGestureUnlock, { capture: true, passive: true });
  window.addEventListener('keydown', onGestureUnlock, { capture: true, passive: true });
}

function resolveWorkerAssets() {
  const baseUrl = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  const basePrefix = baseUrl.replace(/\/?$/, '/');
  const originHref = typeof window !== 'undefined' ? window.location.href : 'http://localhost/';
  const pageBase = new URL(basePrefix, originHref);
  return {
    kokoroWorkerUrl: new URL('kokoro/kokoroWorker.js', pageBase).href,
    kokoroBundleUrl: new URL('kokoro/kokoro.web.js', pageBase).href,
    ortWasmDirUrl: new URL('ort/', pageBase).href,
    localModelBaseUrl: new URL('models/onnx-community/Kokoro-82M-v1.0-ONNX/', pageBase).href
  };
}

function collectVoiceIdsFromProfiles(profiles) {
  if (!profiles || typeof profiles !== 'object') return [];
  const ids = [];
  for (const p of Object.values(profiles)) {
    if (p?.voice) ids.push(String(p.voice).trim());
  }
  return [...new Set(ids.filter(Boolean))];
}

function terminateWorker() {
  if (worker) {
    try { worker.terminate(); } catch (err) { console.warn('[voice] Worker terminate error:', err); }
    worker = null;
  }
  modelLoading = false;
  modelReady = false;
  engineState.workerReady = false;
}

function getWorker() {
  if (worker) return worker;
  if (workerUnavailable || typeof Worker === 'undefined') return null;

  const { kokoroWorkerUrl, kokoroBundleUrl, ortWasmDirUrl, localModelBaseUrl } = resolveWorkerAssets();
  console.log('[voice] Creating static Kokoro Web Worker:', kokoroWorkerUrl);

  try {
    worker = new Worker(kokoroWorkerUrl, { type: 'module' });
  } catch (error) {
    workerUnavailable = true;
    engineState.workerReady = false;
    engineState.status = 'error';
    engineState.stage = 'error';
    engineState.device = null;
    engineState.error = error?.message || String(error);
    engineState.statusText = `Kokoro worker unavailable: ${engineState.error}`;
    console.error('[voice] Failed to start Kokoro Web Worker:', error);
    notifyVoiceState();
    return null;
  }

  engineState.workerReady = true;

  const cachedProfiles = getVoiceProfilesSync();
  const initialVoiceIds = collectVoiceIdsFromProfiles(cachedProfiles);
  if (initialVoiceIds.length) {
    engineState.voicesTotal = initialVoiceIds.length;
  }

  worker.postMessage({
    type: 'init',
    kokoroBundleUrl,
    ortWasmDirUrl,
    localModelBaseUrl,
    voiceIds: initialVoiceIds
  });

  if (!initialVoiceIds.length) {
    void loadVoiceProfiles()
      .then(profiles => {
        const ids = collectVoiceIdsFromProfiles(profiles);
        if (ids.length) {
          engineState.voicesTotal = ids.length;
          if (worker) {
            worker.postMessage({ type: 'warm-voices', voiceIds: ids });
          }
        }
      })
      .catch(err => {
        console.error('[voice] Failed loading voice profiles JSON:', err);
      });
  }

  worker.onmessage = event => {
    const msg = event.data || {};
    if (msg.type === 'status' && msg.status === 'loading') {
      modelLoading = true;
      if (!engineState.startedAt || engineState.status !== 'loading') {
        engineState.startedAt = Date.now();
        engineState.elapsedSec = 0;
      }
      engineState.status = 'loading';
      engineState.stage = msg.stage || 'importing-runtime';
      engineState.error = null;
      engineState.progress = Number(msg.percent) || 0;
      engineState.bytesLoaded = Number(msg.bytesLoaded) || 0;
      engineState.bytesTotal = Number(msg.bytesTotal) || 0;
      engineState.statusText = msg.message || 'Loading Kokoro alien voice engine...';
      notifyVoiceState();
      return;
    }

    if (msg.type === 'progress') {
      modelLoading = true;
      if (!engineState.startedAt || engineState.status !== 'loading') {
        engineState.startedAt = Date.now();
        engineState.elapsedSec = 0;
      }
      engineState.status = 'loading';
      engineState.stage = msg.stage || 'downloading-model';
      engineState.error = null;
      engineState.progress = Number(msg.percent) || 0;
      engineState.bytesLoaded = Number(msg.bytesLoaded) || 0;
      engineState.bytesTotal = Number(msg.bytesTotal) || 0;
      engineState.statusText = msg.message || `Loading Kokoro voice model (${engineState.progress}%)...`;
      notifyVoiceState();
      return;
    }

    if (msg.type === 'voices-warmed') {
      engineState.voicesWarmed = Number(msg.warmed) || 0;
      engineState.voicesTotal = Number(msg.total) || engineState.voicesTotal;
      notifyVoiceState();
      return;
    }

    if (msg.type === 'ready') {
      modelLoading = false;
      modelReady = true;
      engineState.device = msg.device || 'wasm';
      engineState.error = null;
      engineState.progress = 100;
      if (engineState.status === 'loading') {
        engineState.status = 'ready';
        engineState.stage = 'ready';
        engineState.startedAt = 0;
        engineState.elapsedSec = 0;
        engineState.statusText = msg.message || 'Kokoro alien voice engine ready (WASM q8).';
      }
      notifyVoiceState();
      return;
    }

    if (msg.type === 'load-error') {
      modelLoading = false;
      modelReady = false;
      engineState.status = 'error';
      engineState.stage = 'error';
      engineState.device = null;
      engineState.startedAt = 0;
      engineState.error = msg.error || 'Failed to load Kokoro voice model.';
      engineState.statusText = `Kokoro model load error: ${engineState.error}`;
      for (const [, pending] of pendingJobs.entries()) {
        pending.reject(new Error(engineState.error));
      }
      pendingJobs.clear();
      notifyVoiceState();
      return;
    }

    if (msg.type === 'generating') {
      if (msg.id === activeWorkerJobId) {
        if (!engineState.startedAt || engineState.status !== 'generating') {
          engineState.startedAt = Date.now();
          engineState.elapsedSec = 0;
        }
        engineState.sentenceIndex = Number(msg.sentenceIndex) || 1;
        engineState.sentenceTotal = Number(msg.sentenceTotal) || 1;
        if (engineState.status !== 'speaking') {
          engineState.status = 'generating';
          engineState.stage = msg.stage || 'synthesizing';
          engineState.error = null;
          engineState.statusText = engineState.sentenceTotal > 1
            ? `Synthesizing sentence ${engineState.sentenceIndex}/${engineState.sentenceTotal} (${engineState.elapsedSec}s)...`
            : `Synthesizing alien transmission (${engineState.elapsedSec}s)...`;
        }
        notifyVoiceState();
      }
      return;
    }

    if (msg.type === 'chunk') {
      const pending = pendingJobs.get(msg.id);
      if (pending) {
        if (typeof pending.onChunk === 'function') {
          pending.onChunk({
            chunkIndex: Number(msg.chunkIndex) || 0,
            chunkTotal: Number(msg.chunkTotal) || 1,
            sentenceText: msg.sentenceText || '',
            audio: msg.audio,
            samplingRate: Number(msg.samplingRate) || 24000,
            device: msg.device || 'wasm',
            durationMs: Number(msg.durationMs) || 0
          });
        }
      }
      return;
    }

    if (msg.type === 'chunk-done') {
      const pending = pendingJobs.get(msg.id);
      if (pending) {
        pendingJobs.delete(msg.id);
        pending.resolve({
          chunkTotal: Number(msg.chunkTotal) || 1,
          device: msg.device || 'wasm'
        });
      }
      return;
    }

    if (msg.type === 'result') {
      const pending = pendingJobs.get(msg.id);
      if (pending) {
        pendingJobs.delete(msg.id);
        pending.resolve({
          audio: msg.audio,
          samplingRate: msg.samplingRate,
          device: msg.device
        });
      }
      return;
    }

    if (msg.type === 'error') {
      const pending = pendingJobs.get(msg.id);
      if (pending) {
        pendingJobs.delete(msg.id);
        pending.reject(new Error(msg.error || 'Kokoro synthesis error'));
      }
    }
  };

  worker.onerror = event => {
    const detail = event?.message || 'Kokoro worker script failed to initialize.';
    terminateWorker();
    engineState.status = 'error';
    engineState.stage = 'error';
    engineState.device = null;
    engineState.startedAt = 0;
    engineState.error = detail;
    engineState.statusText = `Kokoro worker error: ${detail}`;
    for (const [, pending] of pendingJobs.entries()) {
      pending.reject(new Error(detail));
    }
    pendingJobs.clear();
    notifyVoiceState();
  };

  return worker;
}

function requestWorkerSynthesis({ text, voice, speed, cacheKey, priority = 'high', rawSingleChunk = false, onChunk = null }) {
  const w = getWorker();
  if (!w) {
    return Promise.reject(new Error(engineState.error || 'Kokoro worker unavailable.'));
  }

  jobCounter += 1;
  const id = `job-${jobCounter}`;
  console.log(`[voice] Dispatching worker job ${id}: voice=${voice}, speed=${speed}, priority=${priority}, text="${text}"`);

  return new Promise((resolve, reject) => {
    pendingJobs.set(id, { resolve, reject, priority, cacheKey, onChunk });
    if (priority === 'high') {
      activeWorkerJobId = id;
    }
    w.postMessage({
      type: 'generate',
      id,
      text,
      voice,
      speed,
      cacheKey,
      rawSingleChunk,
      priority
    });
  }).then(result => {
    if (priority === 'low' && cacheKey && result?.audio?.length) {
      cachePut(cacheKey, {
        pcm: result.audio,
        samplingRate: result.samplingRate
      });
    }
    return result;
  });
}

function cleanSpokenText(rawText, leaderName = '') {
  let text = String(rawText || '').trim();
  if (leaderName) {
    const escaped = leaderName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const prefixRe = new RegExp(`^${escaped}\\s*:\\s*`, 'i');
    text = text.replace(prefixRe, '').trim();
  }
  if (
    (text.startsWith('"') && text.endsWith('"'))
    || (text.startsWith('“') && text.endsWith('”'))
  ) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

function startChunkPlayback(ctx, chunk, profile, {
  speakerName,
  raceId,
  spokenText,
  chunkIndex,
  chunkTotal,
  effectStage = 'full',
  onEnded
}) {
  const stats = analyzePcmBuffer(chunk.pcm, chunk.samplingRate || 24000);
  console.log(`[voice] Starting chunk playback ${chunkIndex + 1}/${chunkTotal}:`, {
    speakerName,
    raceId,
    effectStage,
    audioContextState: ctx.state,
    masterVolume: getVoiceSettings().volume,
    ...stats
  });

  const audioBuffer = ctx.createBuffer(1, chunk.pcm.length, stats.samplingRate);
  audioBuffer.copyToChannel(chunk.pcm, 0);

  engineState.status = 'speaking';
  engineState.stage = 'speaking';
  engineState.needsAudioUnlock = false;
  engineState.error = null;
  engineState.startedAt = 0;
  engineState.elapsedSec = 0;
  engineState.sentenceIndex = chunkIndex + 1;
  engineState.sentenceTotal = chunkTotal;
  engineState.statusText = chunkTotal > 1
    ? `Speaking (${speakerName} · ${chunkIndex + 1}/${chunkTotal}) · Kokoro WASM`
    : `Speaking (${speakerName}) · Kokoro WASM`;
  if (effectStage !== 'full' || engineState.stageReport.startsWith('Stage 4')) {
    engineState.stageReport = `Stage 4 (${effectStage}) playing: ${stats.sampleCount} samples @ ${stats.samplingRate}Hz, peak=${stats.peak.toFixed(4)}, ctx=${ctx.state}, vol=${Math.round(getVoiceSettings().volume * 100)}%`;
  }
  engineState.subtitle = {
    visible: true,
    active: true,
    speaker: speakerName,
    raceId,
    text: spokenText
  };
  notifyVoiceState();

  activePlayback = playBufferWithAlienEffects(ctx, audioBuffer, profile, {
    masterVolume: getVoiceSettings().volume,
    effectStage,
    onEnded
  });
}

export async function resumeBlockedVoice() {
  const replay = pendingAudioReplay;
  if (!replay) return { ok: false, reason: 'No pending blocked transmission.' };
  const ctx = unlockVoiceAudio();
  if (!ctx) return { ok: false, reason: 'Web Audio API unavailable.' };

  if (ctx.state === 'suspended') {
    await ctx.resume().catch(err => console.warn('[voice] resumeBlockedVoice resume error:', err));
  }
  syncAudioContextState();
  if (ctx.state !== 'running') {
    return { ok: false, reason: 'Browser audio is still locked; click Play Voice to enable audio.' };
  }

  pendingAudioReplay = null;
  const token = ++activeSpeakToken;

  const playRemaining = idx => {
    if (token !== activeSpeakToken) return;
    if (idx >= replay.chunks.length) {
      activePlayback = null;
      if (replay.streamCompleted) {
        engineState.status = modelReady ? 'ready' : 'idle';
        engineState.stage = modelReady ? 'ready' : 'idle';
        engineState.statusText = 'Kokoro alien voice engine ready (WASM q8).';
        engineState.subtitle.active = false;
        notifyVoiceState();
        replay.resolveCompletion?.({ ok: true, completed: true });
      }
      return;
    }
    const item = replay.chunks[idx];
    startChunkPlayback(ctx, item, replay.profile, {
      speakerName: replay.speakerName,
      raceId: replay.raceId,
      spokenText: replay.spokenText,
      chunkIndex: idx,
      chunkTotal: replay.totalChunks || replay.chunks.length,
      onEnded: () => {
        if (token !== activeSpeakToken) return;
        activePlayback = null;
        playRemaining(idx + 1);
      }
    });
  };

  playRemaining(0);
  return { ok: true };
}

export function stopSpeaking({ clearSubtitle = false, _sequenceId = null } = {}) {
  activeSpeakToken += 1;
  if (_sequenceId === null || _sequenceId !== activeSequenceId) {
    activeSequenceId += 1;
  }
  if (pendingAudioReplay?.resolveCompletion) {
    pendingAudioReplay.resolveCompletion({ ok: false, cancelled: true });
  }
  pendingAudioReplay = null;
  engineState.needsAudioUnlock = false;
  engineState.sentenceIndex = 0;
  engineState.sentenceTotal = 0;
  engineState.startedAt = 0;
  engineState.elapsedSec = 0;

  if (activeWorkerJobId) {
    const w = worker;
    if (w) {
      try { w.postMessage({ type: 'cancel', id: activeWorkerJobId }); } catch { /* ignore */ }
    }
    const pending = pendingJobs.get(activeWorkerJobId);
    if (pending) {
      pendingJobs.delete(activeWorkerJobId);
      pending.reject(new Error('Speech interrupted'));
    }
    activeWorkerJobId = null;
  }

  if (activePlayback) {
    try { activePlayback.stop(); } catch { /* ignore */ }
    activePlayback = null;
  }

  if (
    engineState.status === 'speaking'
    || engineState.status === 'generating'
    || engineState.status === 'blocked'
  ) {
    engineState.status = modelReady ? 'ready' : 'idle';
    engineState.stage = modelReady ? 'ready' : 'idle';
    engineState.statusText = modelReady
      ? 'Kokoro alien voice engine ready (WASM q8).'
      : 'Kokoro alien voice engine idle.';
  }
  engineState.subtitle.active = false;
  if (clearSubtitle) {
    engineState.subtitle = {
      visible: false,
      active: false,
      speaker: '',
      raceId: null,
      text: ''
    };
  }
  notifyVoiceState();
}

export const stop = stopSpeaking;

export async function preloadKokoroModel() {
  unlockVoiceAudio();
  const w = getWorker();
  if (!w) return { ok: false, reason: engineState.error || 'Web Worker unavailable.' };
  if (!modelReady && !modelLoading) {
    modelLoading = true;
    engineState.status = 'loading';
    engineState.stage = 'importing-runtime';
    engineState.error = null;
    engineState.progress = 1;
    engineState.bytesLoaded = 0;
    engineState.bytesTotal = 0;
    engineState.startedAt = Date.now();
    engineState.elapsedSec = 0;
    engineState.statusText = 'Loading Kokoro alien voice model (~88 MB first time)...';
    notifyVoiceState();
    w.postMessage({ type: 'load' });
  }
  return { ok: true };
}

export async function retryKokoroModel() {
  stopSpeaking();
  for (const [, pending] of pendingJobs.entries()) {
    pending.reject(new Error('Retrying Kokoro engine'));
  }
  pendingJobs.clear();
  activeWorkerJobId = null;
  terminateWorker();
  workerUnavailable = false;
  engineState.error = null;
  engineState.progress = 0;
  engineState.bytesLoaded = 0;
  engineState.bytesTotal = 0;
  return preloadKokoroModel();
}

export async function runAudioSelfTest() {
  return runStage2AudioContextTest();
}

export async function runStage2AudioContextTest() {
  const ctx = unlockVoiceAudio();
  if (!ctx) {
    engineState.error = 'Web Audio API unavailable in this browser.';
    engineState.statusText = engineState.error;
    console.error('[voice] [stage2] Web Audio API unavailable.');
    notifyVoiceState();
    return { ok: false, reason: engineState.error };
  }
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(err => console.error('[voice] [stage2] ctx.resume failed:', err));
  }
  syncAudioContextState();
  const cfg = getVoiceSettings();
  const rawGain = clamp(cfg.volume, 0, 1, 0.85) * 0.25;
  const vol = Math.max(0.08, rawGain);
  console.log('[voice] [stage2] AudioContext check:', {
    state: ctx.state,
    sampleRate: ctx.sampleRate,
    enabled: cfg.enabled,
    masterVolume: cfg.volume,
    gainApplied: vol,
    isFiniteGain: Number.isFinite(vol)
  });

  if (ctx.state !== 'running') {
    engineState.needsAudioUnlock = true;
    engineState.stageReport = `Stage 2 FAILED: AudioContext is "${ctx.state}" (expected "running").`;
    notifyVoiceState();
    return { ok: false, reason: `AudioContext state is "${ctx.state}". Click anywhere in the page and try again.` };
  }

  const now = ctx.currentTime + 0.01;
  const playTone = (freq, start, dur) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(vol, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  };
  playTone(523.25, now, 0.14);
  playTone(783.99, now + 0.15, 0.20);
  engineState.stageReport = `Stage 2 OK: AudioContext="running", masterVol=${Math.round(cfg.volume * 100)}%, chimeGain=${vol.toFixed(3)}.`;
  notifyVoiceState();
  return { ok: true, audioContextState: ctx.state, gain: vol };
}

export async function runStage1RawKokoroTest() {
  const ctx = unlockVoiceAudio();
  if (!ctx) {
    return { ok: false, reason: 'Web Audio API unavailable in this browser.' };
  }
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(err => console.error('[voice] [stage1] ctx.resume error:', err));
  }
  syncAudioContextState();
  if (ctx.state !== 'running') {
    return { ok: false, reason: `AudioContext state is "${ctx.state}" (expected "running").` };
  }

  stopSpeaking();
  const token = ++activeSpeakToken;
  const { kokoroBundleUrl, ortWasmDirUrl, localModelBaseUrl } = resolveWorkerAssets();
  installLocalKokoroFetch(window, localModelBaseUrl, 'stage1');

  engineState.status = 'loading';
  engineState.stage = 'stage1-raw';
  engineState.error = null;
  engineState.startedAt = Date.now();
  engineState.statusText = 'Stage 1: Loading raw Kokoro directly on main thread (no worker, no FX)...';
  engineState.stageReport = 'Stage 1 running: importing bundled KokoroTTS...';
  notifyVoiceState();

  try {
    console.log('[voice] [stage1] Loading raw Kokoro on main thread:', { kokoroBundleUrl, ortWasmDirUrl, localModelBaseUrl });
    if (!rawStage1TtsPromise) {
      rawStage1TtsPromise = (async () => {
        const mod = await import(/* @vite-ignore */ kokoroBundleUrl);
        if (!mod?.KokoroTTS) {
          throw new Error('kokoro.web.js did not export KokoroTTS');
        }
        if (mod.env) {
          mod.env.wasmPaths = ortWasmDirUrl;
        }
        return mod.KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
          dtype: 'q8',
          device: 'wasm'
        });
      })().catch(err => {
        rawStage1TtsPromise = null;
        throw err;
      });
    }

    const rawTts = await rawStage1TtsPromise;
    if (token !== activeSpeakToken) return { ok: false, cancelled: true };

    engineState.status = 'generating';
    engineState.statusText = 'Stage 1: Generating "Hello from Andromeda" (af_heart, raw WASM)...';
    notifyVoiceState();

    const t0 = Date.now();
    const generated = await rawTts.generate('Hello from Andromeda', { voice: 'af_heart', speed: 1.0 });
    if (token !== activeSpeakToken) return { ok: false, cancelled: true };

    const rawAudio = generated?.audio;
    const pcm = rawAudio instanceof Float32Array ? rawAudio : new Float32Array(rawAudio || []);
    const sr = Number(generated?.sampling_rate) || 24000;
    const stats = analyzePcmBuffer(pcm, sr);
    const gainVal = clamp(getVoiceSettings().volume, 0, 1, 0.85);

    console.log('[voice] [stage1] Raw Kokoro generate() result:', {
      elapsedMs: Date.now() - t0,
      audioContextState: ctx.state,
      gainVal,
      ...stats
    });

    if (!stats.sampleCount || stats.hasNaN || stats.peak <= 0.00001) {
      throw new Error(`Invalid raw PCM (samples=${stats.sampleCount}, peak=${stats.peak}, hasNaN=${stats.hasNaN})`);
    }

    const buf = ctx.createBuffer(1, pcm.length, sr);
    buf.copyToChannel(pcm, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = gainVal;
    src.connect(gain);
    gain.connect(ctx.destination);

    engineState.status = 'speaking';
    engineState.startedAt = 0;
    engineState.statusText = 'Stage 1 Speaking (Raw Kokoro, NO worker, NO effects)...';
    engineState.stageReport = `Stage 1 OK: ${stats.sampleCount} samples @ ${sr}Hz (${stats.durationSec.toFixed(2)}s), peak=${stats.peak.toFixed(4)}, gain=${gainVal.toFixed(2)}, ctx=${ctx.state}`;
    notifyVoiceState();

    activePlayback = {
      stop() {
        try { src.stop(); } catch { /* ignore */ }
        try { src.disconnect(); gain.disconnect(); } catch { /* ignore */ }
      }
    };

    src.addEventListener('ended', () => {
      if (token === activeSpeakToken) {
        activePlayback = null;
        engineState.status = modelReady ? 'ready' : 'idle';
        engineState.statusText = 'Stage 1 complete. Check if you heard "Hello from Andromeda".';
        notifyVoiceState();
      }
    }, { once: true });
    src.start();
    return { ok: true, stats, gain: gainVal };
  } catch (err) {
    console.error('[voice] [stage1] FAILED:', err);
    engineState.status = 'error';
    engineState.startedAt = 0;
    engineState.error = err?.message || String(err);
    engineState.statusText = `Stage 1 FAILED: ${engineState.error}`;
    engineState.stageReport = engineState.statusText;
    notifyVoiceState();
    return { ok: false, reason: engineState.error };
  }
}

export async function runStage3WorkerRawTest() {
  const ctx = unlockVoiceAudio();
  if (!ctx) {
    return { ok: false, reason: 'Web Audio API unavailable in this browser.' };
  }
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(err => console.error('[voice] [stage3] ctx.resume error:', err));
  }
  syncAudioContextState();
  if (ctx.state !== 'running') {
    return { ok: false, reason: `AudioContext state is "${ctx.state}" (expected "running").` };
  }

  stopSpeaking();
  const token = ++activeSpeakToken;
  engineState.status = 'generating';
  engineState.stage = 'stage3-worker-raw';
  engineState.error = null;
  engineState.startedAt = Date.now();
  engineState.statusText = 'Stage 3: Synthesizing raw line in Web Worker (no effects)...';
  engineState.stageReport = 'Stage 3 running: waiting for Web Worker Float32Array...';
  notifyVoiceState();

  try {
    let chunkReceived = null;
    await requestWorkerSynthesis({
      text: 'Hello from Andromeda, Web Worker stage check.',
      voice: 'af_heart',
      speed: 1.0,
      cacheKey: '',
      priority: 'high',
      rawSingleChunk: true,
      onChunk: chunk => {
        chunkReceived = chunk;
      }
    });

    if (token !== activeSpeakToken) return { ok: false, cancelled: true };
    if (!chunkReceived?.audio?.length) {
      throw new Error('Worker did not deliver Float32Array chunk.');
    }

    const pcm = chunkReceived.audio instanceof Float32Array
      ? chunkReceived.audio
      : new Float32Array(chunkReceived.audio);
    const sr = Number(chunkReceived.samplingRate) || 24000;
    const stats = analyzePcmBuffer(pcm, sr);
    const gainVal = clamp(getVoiceSettings().volume, 0, 1, 0.85);

    console.log('[voice] [stage3] Worker round-trip verified:', {
      audioContextState: ctx.state,
      gainVal,
      ...stats
    });

    const buf = ctx.createBuffer(1, pcm.length, sr);
    buf.copyToChannel(pcm, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = gainVal;
    src.connect(gain);
    gain.connect(ctx.destination);

    engineState.status = 'speaking';
    engineState.startedAt = 0;
    engineState.statusText = 'Stage 3 Speaking (Worker PCM, NO effects)...';
    engineState.stageReport = `Stage 3 OK: Worker Float32Array ${stats.sampleCount} samples @ ${sr}Hz (${stats.durationSec.toFixed(2)}s), peak=${stats.peak.toFixed(4)}, gain=${gainVal.toFixed(2)}`;
    notifyVoiceState();

    activePlayback = {
      stop() {
        try { src.stop(); } catch { /* ignore */ }
        try { src.disconnect(); gain.disconnect(); } catch { /* ignore */ }
      }
    };

    src.addEventListener('ended', () => {
      if (token === activeSpeakToken) {
        activePlayback = null;
        engineState.status = modelReady ? 'ready' : 'idle';
        engineState.statusText = 'Stage 3 complete. Check if you heard the worker raw audio.';
        notifyVoiceState();
      }
    }, { once: true });
    src.start();
    return { ok: true, stats, gain: gainVal };
  } catch (err) {
    console.error('[voice] [stage3] FAILED:', err);
    engineState.status = 'error';
    engineState.startedAt = 0;
    engineState.error = err?.message || String(err);
    engineState.statusText = `Stage 3 FAILED: ${engineState.error}`;
    engineState.stageReport = engineState.statusText;
    notifyVoiceState();
    return { ok: false, reason: engineState.error };
  }
}

export async function runStage4EffectsTest(effectStage = 'bypass', raceId = 'vorrak') {
  console.log(`[voice] [stage4] Testing effectStage="${effectStage}" on race="${raceId}"`);
  engineState.stageReport = `Stage 4 running: effectStage="${effectStage}", race="${raceId}"...`;
  notifyVoiceState();
  return speakSampleLine(raceId, { effectStage });
}

export function clearVoiceCache() {
  pcmCache.clear();
  notifyVoiceState();
}

export async function prefetchRaceLines(raceId, lines = []) {
  if (!raceId || !Array.isArray(lines) || !lines.length) return;
  const cfg = getVoiceSettings();
  if (!cfg.enabled || workerUnavailable) return;
  if (!modelReady && !modelLoading) return;

  try {
    const profile = await getVoiceProfile(raceId);
    if (!profile) return;
    const modelSpeed = computeModelSpeed(profile);
    const voice = profile.voice || 'af_heart';

    for (const raw of lines) {
      const clean = cleanSpokenText(raw, profile.leader);
      if (!clean) continue;
      const cacheKey = `${voice}|${modelSpeed.toFixed(4)}|${clean}`;
      if (pcmCache.has(cacheKey)) continue;
      const alreadyQueued = [...pendingJobs.values()].some(j => j.cacheKey === cacheKey);
      if (alreadyQueued) continue;

      void requestWorkerSynthesis({
        text: clean,
        voice,
        speed: modelSpeed,
        cacheKey,
        priority: 'low'
      }).catch(err => {
        console.warn('[voice] Prefetch synthesis skipped:', err?.message || err);
      });
    }
  } catch (err) {
    console.warn('[voice] Prefetch setup failed:', err?.message || err);
  }
}

export const prefetch = prefetchRaceLines;

export function speakTextWithSettings(text, options = {}) {
  const {
    raceId = null,
    speaker = '',
    prefetchLines = null,
    effectStage = 'full',
    onComplete = null,
    _sequenceId = null
  } = options;

  const cfg = getVoiceSettings();
  const raceMeta = raceId ? ANDROMEDA_RACES.find(r => r.id === raceId) : null;
  const cachedProfiles = getVoiceProfilesSync();
  const syncProfile = raceId && cachedProfiles ? cachedProfiles[String(raceId).toLowerCase()] : null;
  const resolvedSpeaker = speaker || syncProfile?.leader || raceMeta?.leader || 'Subspace Transmission';
  const spokenText = cleanSpokenText(text, resolvedSpeaker);

  console.log('[voice] speakTextWithSettings called:', {
    raceId,
    speaker: resolvedSpeaker,
    effectStage,
    enabled: cfg.enabled,
    volume: cfg.volume,
    text: spokenText
  });

  // Unlock AudioContext synchronously while still inside any active user gesture.
  const ctx = unlockVoiceAudio();

  // Stop any currently active playback/synthesis before speaking the new line.
  stopSpeaking({ _sequenceId });
  const token = ++activeSpeakToken;

  const notifyDone = payload => {
    if (typeof onComplete === 'function') {
      try { onComplete(payload); } catch { /* ignore callback error */ }
    }
  };

  if (!spokenText) {
    notifyDone({ ok: false, reason: 'Empty speech text.' });
    return { ok: false, reason: 'Empty speech text.' };
  }

  engineState.subtitle = {
    visible: true,
    active: false,
    speaker: resolvedSpeaker,
    raceId,
    text: spokenText
  };

  if (!cfg.enabled) {
    engineState.statusText = 'Subspace Voice Audio is disabled in Settings (subtitles shown).';
    notifyVoiceState();
    notifyDone({ ok: false, reason: 'Subspace Voice Audio is disabled in Settings.' });
    return { ok: false, reason: 'Subspace Voice Audio is disabled in Settings.' };
  }

  if (!ctx) {
    engineState.status = 'error';
    engineState.stage = 'error';
    engineState.error = 'Web Audio API unavailable in this browser.';
    engineState.statusText = engineState.error;
    notifyVoiceState();
    notifyDone({ ok: false, reason: engineState.error });
    return { ok: false, reason: engineState.error };
  }

  if (workerUnavailable) {
    engineState.status = 'error';
    engineState.stage = 'error';
    engineState.error = engineState.error || 'Kokoro worker unavailable.';
    engineState.statusText = `Kokoro error: ${engineState.error} Click Retry Kokoro.`;
    notifyVoiceState();
    notifyDone({ ok: false, reason: engineState.error });
    return { ok: false, reason: engineState.error };
  }

  activePrefetchTargets = Array.isArray(prefetchLines) ? prefetchLines : [];
  engineState.status = modelReady ? 'generating' : 'loading';
  engineState.stage = modelReady ? 'synthesizing' : 'downloading-model';
  engineState.error = null;
  engineState.startedAt = Date.now();
  engineState.elapsedSec = 0;
  engineState.sentenceIndex = 0;
  engineState.sentenceTotal = 0;
  engineState.statusText = modelReady
    ? 'Synthesizing alien transmission (0s)...'
    : 'Loading Kokoro alien voice engine (~88 MB cached)...';
  engineState.subtitle.active = true;
  notifyVoiceState();

  const completionPromise = new Promise(resolveCompletion => {
    void (async () => {
      try {
        const profiles = await loadVoiceProfiles();
        if (token !== activeSpeakToken) {
          resolveCompletion({ ok: false, cancelled: true });
          return;
        }

        const profile = (raceId && profiles[String(raceId).toLowerCase()]) || {
          leader: resolvedSpeaker,
          voice: 'af_heart',
          pace: 1.0,
          scale: 1.0,
          pitch: 0,
          filt: 'none',
          fFreq: 2000,
          fQ: 1,
          dist: 0,
          ringHz: 0,
          ringMix: 0,
          tremHz: 0,
          tremDepth: 0,
          layerCents: 0,
          layerMix: 0,
          chorusMix: 0,
          chorusHz: 0.8,
          chorusMs: 4,
          echoTime: 0.18,
          echoFb: 0.3,
          echoMix: 0,
          revSec: 0.3,
          revMix: 0,
          gain: 1
        };

        const voice = profile.voice || 'af_heart';
        const modelSpeed = computeModelSpeed(profile);
        const cacheKey = `${voice}|${modelSpeed.toFixed(4)}|${spokenText}`;
        const speakerName = profile.leader || resolvedSpeaker;
        const synthStartMs = Date.now();

        const cachedEntry = pcmCache.get(cacheKey);
        if (cachedEntry) {
          cachePut(cacheKey, cachedEntry);

          if (ctx.state === 'suspended') {
            await Promise.race([
              ctx.resume().catch(err => console.warn('[voice] Cached playback resume warning:', err?.message || err)),
              new Promise(resolve => setTimeout(resolve, 250))
            ]);
          }
          if (token !== activeSpeakToken) {
            resolveCompletion({ ok: false, cancelled: true });
            return;
          }

          if (ctx.state !== 'running') {
            pendingAudioReplay = {
              chunks: [{ pcm: cachedEntry.pcm, samplingRate: cachedEntry.samplingRate }],
              totalChunks: 1,
              streamCompleted: true,
              profile,
              speakerName,
              raceId,
              spokenText,
              effectStage,
              resolveCompletion
            };
            engineState.status = 'blocked';
            engineState.stage = 'blocked';
            engineState.needsAudioUnlock = true;
            engineState.startedAt = 0;
            engineState.statusText = 'Browser paused audio autoplay. Click "Play Voice" to hear transmission.';
            engineState.subtitle = {
              visible: true,
              active: false,
              speaker: speakerName,
              raceId,
              text: spokenText
            };
            notifyVoiceState();
            return;
          }

          engineState.lastLatencyMs = Math.max(1, Date.now() - synthStartMs);
          startChunkPlayback(ctx, cachedEntry, profile, {
            speakerName,
            raceId,
            spokenText,
            chunkIndex: 0,
            chunkTotal: 1,
            effectStage,
            onEnded: () => {
              if (token !== activeSpeakToken) {
                resolveCompletion({ ok: false, cancelled: true });
                return;
              }
              activePlayback = null;
              engineState.status = modelReady ? 'ready' : 'idle';
              engineState.stage = modelReady ? 'ready' : 'idle';
              engineState.statusText = 'Kokoro alien voice engine ready (WASM q8).';
              engineState.subtitle.active = false;
              notifyVoiceState();
              resolveCompletion({ ok: true, completed: true, cached: true });
            }
          });

          if (raceId && activePrefetchTargets.length > 0) {
            void prefetchRaceLines(raceId, activePrefetchTargets);
          }
          return;
        }

        // Streaming synthesis path: play each sentence chunk immediately as it arrives.
        const streamQueue = [];
        const collectedChunks = [];
        let collectedRate = 24000;
        let expectedTotal = 1;
        let streamDone = false;
        let playedIndex = 0;
        let chunkChain = Promise.resolve();

        const finishIfComplete = () => {
          if (token !== activeSpeakToken) return;
          if (!streamDone || activePlayback || streamQueue.length > 0) return;

          engineState.status = modelReady ? 'ready' : 'idle';
          engineState.stage = modelReady ? 'ready' : 'idle';
          engineState.sentenceIndex = 0;
          engineState.sentenceTotal = 0;
          engineState.startedAt = 0;
          engineState.elapsedSec = 0;
          engineState.statusText = 'Kokoro alien voice engine ready (WASM q8).';
          engineState.subtitle.active = false;
          notifyVoiceState();
          resolveCompletion({ ok: true, completed: true, cached: false });
        };

        const pumpPlaybackQueue = () => {
          if (token !== activeSpeakToken) return;
          if (activePlayback) return;

          const nextChunk = streamQueue.shift();
          if (!nextChunk) {
            if (!streamDone) {
              // Waiting for the next sentence from the worker.
              engineState.status = 'generating';
              engineState.stage = 'synthesizing';
              engineState.startedAt = Date.now();
              engineState.elapsedSec = 0;
              engineState.statusText = `Synthesizing sentence ${Math.min(expectedTotal, playedIndex + 1)}/${expectedTotal}...`;
              notifyVoiceState();
            } else {
              finishIfComplete();
            }
            return;
          }

          const currentIdx = playedIndex;
          playedIndex += 1;

          startChunkPlayback(ctx, nextChunk, profile, {
            speakerName,
            raceId,
            spokenText,
            chunkIndex: currentIdx,
            chunkTotal: nextChunk.chunkTotal || expectedTotal,
            effectStage,
            onEnded: () => {
              if (token !== activeSpeakToken) {
                resolveCompletion({ ok: false, cancelled: true });
                return;
              }
              activePlayback = null;
              pumpPlaybackQueue();
            }
          });
        };

        const enqueueResolvedChunk = chunk => {
          if (token !== activeSpeakToken) return;
          const pcmCopy = chunk.audio instanceof Float32Array
            ? chunk.audio
            : new Float32Array(chunk.audio || []);
          if (!pcmCopy.length) return;

          expectedTotal = Number(chunk.chunkTotal) || expectedTotal;
          collectedRate = Number(chunk.samplingRate) || collectedRate;
          collectedChunks.push(pcmCopy);

          if (chunk.chunkIndex === 0) {
            engineState.lastLatencyMs = Math.max(1, Date.now() - synthStartMs);
          }

          const routeChunk = () => {
            if (token !== activeSpeakToken) return;
            if (ctx.state !== 'running') {
              if (!pendingAudioReplay) {
                pendingAudioReplay = {
                  chunks: [],
                  totalChunks: expectedTotal,
                  streamCompleted: false,
                  profile,
                  speakerName,
                  raceId,
                  spokenText,
                  resolveCompletion
                };
              }
              pendingAudioReplay.chunks.push({ pcm: pcmCopy, samplingRate: collectedRate });
              pendingAudioReplay.totalChunks = expectedTotal;
              engineState.status = 'blocked';
              engineState.stage = 'blocked';
              engineState.needsAudioUnlock = true;
              engineState.startedAt = 0;
              engineState.statusText = 'Browser paused audio autoplay. Click "Play Voice" to hear transmission.';
              engineState.subtitle = {
                visible: true,
                active: false,
                speaker: speakerName,
                raceId,
                text: spokenText
              };
              notifyVoiceState();
              return;
            }

            streamQueue.push({
              pcm: pcmCopy,
              samplingRate: collectedRate,
              chunkTotal: expectedTotal
            });
            pumpPlaybackQueue();
          };

          if (ctx.state === 'running') {
            routeChunk();
          } else {
            return Promise.race([
              ctx.resume().catch(err => console.warn('[voice] Stream chunk resume warning:', err?.message || err)),
              new Promise(resolve => setTimeout(resolve, 200))
            ]).then(routeChunk);
          }
        };

        await requestWorkerSynthesis({
          text: spokenText,
          voice,
          speed: modelSpeed,
          cacheKey,
          priority: 'high',
          onChunk: chunk => {
            chunkChain = chunkChain.then(() => enqueueResolvedChunk(chunk));
          }
        });

        await chunkChain;

        if (token !== activeSpeakToken) {
          resolveCompletion({ ok: false, cancelled: true });
          return;
        }

        streamDone = true;
        if (pendingAudioReplay) {
          pendingAudioReplay.streamCompleted = true;
        }
        if (collectedChunks.length > 0) {
          const fullPcm = collectedChunks.length === 1
            ? collectedChunks[0]
            : concatFloat32Arrays(collectedChunks);
          cachePut(cacheKey, {
            pcm: fullPcm,
            samplingRate: collectedRate
          });
        }

        if (raceId && activePrefetchTargets.length > 0) {
          void prefetchRaceLines(raceId, activePrefetchTargets);
        }

        finishIfComplete();
      } catch (error) {
        if (token !== activeSpeakToken) {
          resolveCompletion({ ok: false, cancelled: true });
          return;
        }
        const errMsg = error?.message || String(error);
        console.error('[voice] Kokoro synthesis error:', error);
        engineState.status = 'error';
        engineState.stage = 'error';
        engineState.startedAt = 0;
        engineState.elapsedSec = 0;
        engineState.error = errMsg;
        engineState.statusText = `Kokoro error: ${errMsg}. Click Retry Kokoro to recover.`;
        if (engineState.stageReport.startsWith('Stage 4')) {
          engineState.stageReport = `Stage 4 FAILED: ${errMsg}`;
        }
        engineState.subtitle.active = false;
        notifyVoiceState();
        resolveCompletion({ ok: false, reason: errMsg });
      }
    })();
  }).then(result => {
    notifyDone(result);
    return result;
  });

  return { ok: true, engine: 'kokoro', done: completionPromise };
}

export const speak = speakTextWithSettings;

export async function speakSampleLine(raceId, extraOptions = {}) {
  unlockVoiceAudio();
  const id = String(raceId || '').toLowerCase();
  const profile = await getVoiceProfile(id);
  if (!profile) {
    return { ok: false, reason: `Unknown voice profile "${raceId}".` };
  }
  return speakTextWithSettings(profile.sampleLine, {
    ...extraOptions,
    raceId: id,
    speaker: `${profile.leader} (${profile.name})`
  });
}

export async function playAllRaceSamples({ pauseMs = 450, onRaceStart = null } = {}) {
  unlockVoiceAudio();
  activeSequenceId += 1;
  const seqId = activeSequenceId;

  const profiles = await loadVoiceProfiles();
  const entries = Object.entries(profiles);
  if (!entries.length) {
    return { ok: false, reason: 'No voice profiles loaded from voices_acff40ec.json.' };
  }

  for (let i = 0; i < entries.length; i += 1) {
    if (seqId !== activeSequenceId) {
      return { ok: false, cancelled: true, played: i };
    }
    const [raceId, profile] = entries[i];
    if (typeof onRaceStart === 'function') {
      try { onRaceStart({ index: i + 1, total: entries.length, raceId, profile }); } catch { /* ignore */ }
    }
    const res = await speakSampleLine(raceId, { _sequenceId: seqId });
    if (!res.ok) {
      return { ok: false, reason: res.reason, raceId };
    }
    const completion = await res.done;
    if (seqId !== activeSequenceId || completion?.cancelled) {
      return { ok: false, cancelled: true, played: i };
    }
    if (i < entries.length - 1 && pauseMs > 0) {
      await new Promise(resolve => setTimeout(resolve, pauseMs));
    }
  }
  return { ok: true, played: entries.length };
}

// ---------------------------------------------------------------------------
// Hidden Debug Voice Tester State & Global Console Command
// ---------------------------------------------------------------------------

let debugUnlocked = false;
try {
  const search = typeof window !== 'undefined' ? window.location.search : '';
  const params = new URLSearchParams(search);
  debugUnlocked = params.has('voiceDebug')
    || params.has('debugVoices')
    || (typeof localStorage !== 'undefined' && localStorage.getItem(DEBUG_STORAGE_KEY) === 'true');
} catch {
  debugUnlocked = false;
}

export function isVoiceDebugEnabled() {
  return debugUnlocked;
}

export function setVoiceDebugEnabled(enabled) {
  debugUnlocked = Boolean(enabled);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DEBUG_STORAGE_KEY, String(debugUnlocked));
    }
  } catch {
    // Ignore storage issues.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('andromeda:voice-debug-changed', {
      detail: { enabled: debugUnlocked }
    }));
  }
  return debugUnlocked;
}

if (typeof window !== 'undefined') {
  window.__andromedaVoiceDebug = (raceOrFlag = true) => {
    if (typeof raceOrFlag === 'string') {
      setVoiceDebugEnabled(true);
      return speakSampleLine(raceOrFlag);
    }
    const next = Boolean(raceOrFlag);
    setVoiceDebugEnabled(next);
    if (next) {
      window.dispatchEvent(new CustomEvent('andromeda:open-management', {
        detail: { section: 'settings' }
      }));
    }
    return next;
  };

  window.__andromedaVoice = Object.freeze({
    speak: (raceId, text, options) => speakTextWithSettings(text, { ...(options || {}), raceId }),
    testRace: raceId => speakSampleLine(raceId),
    playAll: opts => playAllRaceSamples(opts),
    stop: () => stopSpeaking({ clearSubtitle: false }),
    setVolume: v => setVolume(v),
    setMuted: m => setMuted(m),
    prefetch: (raceId, lines) => prefetchRaceLines(raceId, lines),
    preload: () => preloadKokoroModel(),
    retry: () => retryKokoroModel(),
    selfTest: () => runAudioSelfTest(),
    stage1: () => runStage1RawKokoroTest(),
    stage2: () => runStage2AudioContextTest(),
    stage3: () => runStage3WorkerRawTest(),
    stage4: (effectStage = 'bypass', raceId = 'vorrak') => runStage4EffectsTest(effectStage, raceId),
    clearCache: () => clearVoiceCache(),
    status: () => getVoiceEngineState(),
    showDebug: (show = true) => window.__andromedaVoiceDebug(show),
    listRaces: () => loadVoiceProfiles()
  });
}
