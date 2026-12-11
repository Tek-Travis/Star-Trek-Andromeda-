/**
 * Dedicated static ES Web Worker running Kokoro-82M (`onnx-community/Kokoro-82M-v1.0-ONNX`).
 *
 * - Served cleanly from `<base>kokoro/kokoroWorker.js` without Vite dev HMR injection.
 * - Routes ALL Kokoro model, tokenizer, and voice `.bin` fetches to locally packaged
 *   files in `<base>models/onnx-community/Kokoro-82M-v1.0-ONNX/` (zero Hugging Face
 *   runtime downloads needed).
 * - Prints explicit `[voice] [worker]` logs for load, generate, sample count, sample rate,
 *   duration, peak amplitude, and any failure.
 */

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const MODEL_PATH_RE = /\/?onnx-community\/Kokoro-82M-v1\.0-ONNX\/(?:resolve\/main\/)?([^?#]+)/i;
const CHUNK_TIMEOUT_MS = 90000;

const defaultOriginHref = self.location?.href || 'http://localhost/kokoro/kokoroWorker.js';
let kokoroBundleUrl = new URL('./kokoro.web.js', defaultOriginHref).href;
let ortWasmDirUrl = new URL('../ort/', defaultOriginHref).href;
let localModelBaseUrl = new URL('../models/onnx-community/Kokoro-82M-v1.0-ONNX/', defaultOriginHref).href;
let warmupVoiceIds = [];

let kokoroModulePromise = null;
let tts = null;
let activeDevice = null;
let loadPromise = null;
let voiceWarmupPromise = null;
let fetchPatched = false;

const fileProgress = new Map();
const highQueue = [];
const lowQueue = [];
const cancelledIds = new Set();
let isRunningQueue = false;

console.log(`[voice] [worker] Booted at ${defaultOriginHref}`);

function normalizeDirUrl(url, fallback) {
  const s = String(url || '').trim();
  if (!s) return fallback;
  return s.endsWith('/') ? s : `${s}/`;
}

function installWorkerLocalFetch() {
  if (fetchPatched || typeof self.fetch !== 'function') return;
  const nativeFetch = self.fetch.bind(self);
  self.fetch = async (input, init) => {
    const rawUrl = typeof input === 'string'
      ? input
      : (input && typeof input.url === 'string' ? input.url : '');
    const match = rawUrl.match(MODEL_PATH_RE);
    if (!match) {
      return nativeFetch(input, init);
    }

    const relPath = match[1].replace(/^\/+/, '');
    const localUrl = new URL(relPath, localModelBaseUrl).href;
    if (rawUrl !== localUrl) {
      console.log(`[voice] [worker] Local bundled asset -> ${relPath} (${localUrl})`);
    } else {
      console.log(`[voice] [worker] Fetching bundled asset -> ${localUrl}`);
    }

    const res = await nativeFetch(localUrl, init);
    if (!res.ok) {
      const errMsg = `Bundled Kokoro asset error (${res.status} ${res.statusText}): ${localUrl}`;
      console.error(`[voice] [worker] ${errMsg}`);
      throw new Error(errMsg);
    }
    return res;
  };
  fetchPatched = true;
}

installWorkerLocalFetch();

function analyzePcm(pcm, samplingRate) {
  const sampleCount = pcm?.length || 0;
  const sr = Number(samplingRate) || 24000;
  let peak = 0;
  let hasNaN = false;
  for (let i = 0; i < sampleCount; i += 1) {
    const s = pcm[i];
    if (!Number.isFinite(s)) {
      hasNaN = true;
      continue;
    }
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
  }
  return {
    sampleCount,
    samplingRate: sr,
    durationSec: sr > 0 ? sampleCount / sr : 0,
    peak,
    hasNaN
  };
}

async function getKokoroModule() {
  if (!kokoroModulePromise) {
    console.log(`[voice] [worker] Importing Kokoro bundle: ${kokoroBundleUrl}`);
    kokoroModulePromise = import(kokoroBundleUrl)
      .then(mod => {
        if (!mod?.KokoroTTS) {
          throw new Error('Kokoro browser module did not export KokoroTTS.');
        }
        if (mod.env && ortWasmDirUrl) {
          mod.env.wasmPaths = ortWasmDirUrl;
          console.log(`[voice] [worker] Configured ORT wasmPaths -> ${ortWasmDirUrl}`);
        }
        return mod;
      })
      .catch(error => {
        kokoroModulePromise = null;
        console.error('[voice] [worker] Failed importing Kokoro module:', error);
        throw error;
      });
  }
  return kokoroModulePromise;
}

function computeAggregateProgress(info) {
  if (!info || typeof info !== 'object') {
    return { percent: null, bytesLoaded: 0, bytesTotal: 0, file: '' };
  }
  const file = info.file || 'model';
  if (info.status === 'initiate' || info.status === 'download') {
    if (!fileProgress.has(file)) {
      fileProgress.set(file, { loaded: 0, total: Number(info.total) || 0 });
    }
  } else if (info.status === 'progress') {
    const prev = fileProgress.get(file);
    const loaded = Number(info.loaded) || 0;
    const total = Number(info.total) || prev?.total || 0;
    fileProgress.set(file, { loaded, total });
  } else if (info.status === 'done') {
    const prev = fileProgress.get(file);
    const total = prev?.total || Number(info.total) || prev?.loaded || 1;
    fileProgress.set(file, { loaded: Math.max(prev?.loaded || 0, total), total });
  }

  let bytesLoaded = 0;
  let bytesTotal = 0;
  for (const item of fileProgress.values()) {
    const l = Math.max(0, Number(item.loaded) || 0);
    const t = Math.max(0, Number(item.total) || 0);
    if (t > 0) {
      bytesLoaded += Math.min(l, t);
      bytesTotal += t;
    } else {
      bytesLoaded += l;
    }
  }

  let percent = null;
  if (bytesTotal > 0) {
    percent = Math.max(0, Math.min(100, Math.floor((bytesLoaded / bytesTotal) * 100)));
  } else if (Number.isFinite(info.progress)) {
    percent = Math.max(0, Math.min(100, Math.floor(info.progress)));
  }

  return { percent, bytesLoaded, bytesTotal, file };
}

function formatMb(bytes) {
  return (bytes / (1024 * 1024)).toFixed(1);
}

async function warmVoiceBins(voiceIds) {
  if (!Array.isArray(voiceIds) || !voiceIds.length) return;
  if (typeof caches === 'undefined' || typeof self.fetch !== 'function') return;

  const unique = [...new Set(voiceIds.map(v => String(v || '').trim()).filter(Boolean))];
  if (!unique.length) return;

  let cache = null;
  try {
    cache = await caches.open('kokoro-voices');
  } catch (err) {
    console.warn('[voice] [worker] Cache API unavailable while warming voice bins:', err);
    return;
  }

  let warmed = 0;
  for (const voiceId of unique) {
    while (highQueue.length > 0) {
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    const cacheKeyUrl = `https://huggingface.co/${MODEL_ID}/resolve/main/voices/${encodeURIComponent(voiceId)}.bin`;
    try {
      const existing = await cache.match(cacheKeyUrl);
      if (existing) {
        warmed += 1;
        continue;
      }
      const response = await self.fetch(cacheKeyUrl);
      if (response.ok) {
        await cache.put(cacheKeyUrl, response);
        warmed += 1;
      }
    } catch (err) {
      console.warn(`[voice] [worker] Failed warming local voice bin "${voiceId}":`, err);
    }
  }

  console.log(`[voice] [worker] Warmed ${warmed}/${unique.length} local voice profiles.`);
  self.postMessage({
    type: 'voices-warmed',
    warmed,
    total: unique.length
  });
}

function triggerVoiceWarmup(voiceIds) {
  if (!tts || !Array.isArray(voiceIds) || !voiceIds.length) return;
  if (voiceWarmupPromise) return;
  voiceWarmupPromise = warmVoiceBins(voiceIds).finally(() => {
    voiceWarmupPromise = null;
  });
}

async function ensureModelLoaded() {
  if (tts) return { tts, device: activeDevice };
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const loadStart = Date.now();
    fileProgress.clear();
    console.log(`[voice] [worker] Starting model load (dtype=q8, device=wasm, localBase=${localModelBaseUrl})`);
    self.postMessage({
      type: 'status',
      status: 'loading',
      stage: 'importing-runtime',
      percent: 1,
      bytesLoaded: 0,
      bytesTotal: 0,
      message: 'Initializing bundled Kokoro voice runtime...'
    });

    const { KokoroTTS } = await getKokoroModule();

    self.postMessage({
      type: 'status',
      status: 'loading',
      stage: 'loading-local-model',
      percent: 2,
      bytesLoaded: 0,
      bytesTotal: 0,
      message: 'Loading packaged Kokoro-82M q8 WASM voice model...'
    });

    let lastProgressPercent = -1;
    let lastProgressAt = 0;

    const onProgress = info => {
      const agg = computeAggregateProgress(info);
      const pct = agg.percent !== null ? agg.percent : 2;
      const now = Date.now();
      if (now - lastProgressAt < 180 && (pct === lastProgressPercent || pct - lastProgressPercent < 2)) {
        return;
      }
      lastProgressPercent = pct;
      lastProgressAt = now;

      let msg = `Loading packaged Kokoro model (${pct}%)...`;
      if (agg.bytesTotal > 0) {
        msg = `Loading packaged Kokoro model (${pct}% · ${formatMb(agg.bytesLoaded)} / ${formatMb(agg.bytesTotal)} MB)...`;
      } else if (agg.bytesLoaded > 0) {
        msg = `Loading packaged Kokoro model (${formatMb(agg.bytesLoaded)} MB)...`;
      }
      if (pct === 100 || pct % 25 === 0) {
        console.log(`[voice] [worker] Load progress: ${msg} (file=${agg.file})`);
      }
      self.postMessage({
        type: 'progress',
        stage: 'loading-local-model',
        percent: pct,
        bytesLoaded: agg.bytesLoaded,
        bytesTotal: agg.bytesTotal,
        file: agg.file,
        message: msg
      });
    };

    tts = await KokoroTTS.from_pretrained(MODEL_ID, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: onProgress
    });
    activeDevice = 'wasm';

    const elapsedMs = Date.now() - loadStart;
    console.log(`[voice] [worker] Kokoro model ready (device=${activeDevice}, loadMs=${elapsedMs})`);

    self.postMessage({
      type: 'ready',
      stage: 'ready',
      device: activeDevice,
      percent: 100,
      loadMs: elapsedMs,
      message: `Kokoro voice engine ready (bundled WASM q8 · ${(elapsedMs / 1000).toFixed(1)}s).`
    });

    if (warmupVoiceIds.length > 0) {
      triggerVoiceWarmup(warmupVoiceIds);
    }

    return { tts, device: activeDevice };
  })();

  try {
    return await loadPromise;
  } catch (error) {
    loadPromise = null;
    tts = null;
    activeDevice = null;
    console.error('[voice] [worker] Model load FAILED:', error);
    throw error;
  }
}

const ABBREV_END_RE = /\b(?:U\.S\.S|I\.K\.S|Mr|Mrs|Ms|Dr|Prof|Capt|Cmdr|Lt|Adm|Gen|St|No|vs|v|e\.g|i\.e)\.$/i;

export function splitSentences(rawText) {
  const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const parts = [];
  let start = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;

    let endPunct = i;
    while (endPunct + 1 < clean.length && '.!?'.includes(clean[endPunct + 1])) {
      endPunct += 1;
    }

    const afterIdx = endPunct + 1;
    const nextChar = clean[afterIdx];
    const following = clean.slice(afterIdx).trimStart();
    const isWhitespaceBoundary = !nextChar || /\s/.test(nextChar);

    if (isWhitespaceBoundary && following.length > 0) {
      const candidate = clean.slice(start, endPunct + 1).trim();
      if (!ABBREV_END_RE.test(candidate)) {
        parts.push(candidate);
        start = afterIdx;
        while (start < clean.length && /\s/.test(clean[start])) start += 1;
        i = start - 1;
        continue;
      }
    }
    i = endPunct;
  }

  const tail = clean.slice(start).trim();
  if (tail) parts.push(tail);
  return parts.length ? parts : [clean];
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

function withTimeout(promise, ms, timeoutMessage) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function synthesizeSentence(loaded, text, voice, speed, label) {
  const t0 = Date.now();
  const safeVoice = voice || 'af_heart';
  const safeSpeed = Number.isFinite(speed) ? speed : 1.0;

  console.log(`[voice] [worker] Synthesizing ${label}: voice=${safeVoice}, speed=${safeSpeed.toFixed(3)}, text="${text}"`);

  const generated = await withTimeout(
    loaded.tts.generate(text, {
      voice: safeVoice,
      speed: safeSpeed
    }),
    CHUNK_TIMEOUT_MS,
    `Kokoro synthesis timed out after ${Math.round(CHUNK_TIMEOUT_MS / 1000)}s.`
  );

  const rawAudio = generated?.audio;
  const pcm = rawAudio instanceof Float32Array
    ? new Float32Array(rawAudio)
    : new Float32Array(rawAudio || []);
  const samplingRate = Number(generated?.sampling_rate) || 24000;
  const stats = analyzePcm(pcm, samplingRate);

  console.log(
    `[voice] [worker] Result ${label} (${Date.now() - t0}ms): samples=${stats.sampleCount}, sr=${stats.samplingRate}, dur=${stats.durationSec.toFixed(2)}s, peak=${stats.peak.toFixed(4)}, hasNaN=${stats.hasNaN}`
  );

  if (!stats.sampleCount) {
    throw new Error('Kokoro returned an empty audio waveform (0 samples).');
  }
  if (stats.hasNaN) {
    throw new Error('Kokoro returned NaN samples in audio waveform.');
  }
  if (stats.peak <= 0.00001) {
    throw new Error(`Kokoro returned silent waveform (peak=${stats.peak}).`);
  }
  return { pcm, samplingRate, stats };
}

async function drainQueue() {
  if (isRunningQueue) return;
  isRunningQueue = true;

  try {
    while (highQueue.length > 0 || lowQueue.length > 0) {
      const job = highQueue.length > 0 ? highQueue.shift() : lowQueue.shift();
      if (!job) continue;
      if (cancelledIds.has(job.id)) {
        cancelledIds.delete(job.id);
        continue;
      }

      try {
        const loaded = await ensureModelLoaded();
        if (cancelledIds.has(job.id)) {
          cancelledIds.delete(job.id);
          continue;
        }

        const chunks = job.rawSingleChunk ? [job.text.trim()] : splitSentences(job.text);
        if (!chunks.length || !chunks[0]) {
          throw new Error('Cannot synthesize empty text.');
        }

        const voice = job.voice || 'af_heart';
        const speed = Number.isFinite(job.speed) ? job.speed : 1.0;

        if (job.priority === 'high') {
          for (let i = 0; i < chunks.length; i += 1) {
            if (cancelledIds.has(job.id)) break;

            const t0 = Date.now();
            self.postMessage({
              type: 'generating',
              id: job.id,
              stage: 'synthesizing',
              sentenceIndex: i + 1,
              sentenceTotal: chunks.length,
              device: loaded.device
            });

            const { pcm, samplingRate, stats } = await synthesizeSentence(
              loaded,
              chunks[i],
              voice,
              speed,
              `${job.id} [${i + 1}/${chunks.length}]`
            );
            if (cancelledIds.has(job.id)) break;

            self.postMessage(
              {
                type: 'chunk',
                id: job.id,
                priority: job.priority,
                cacheKey: job.cacheKey,
                chunkIndex: i,
                chunkTotal: chunks.length,
                sentenceText: chunks[i],
                audio: pcm,
                samplingRate,
                stats,
                device: loaded.device,
                durationMs: Date.now() - t0
              },
              [pcm.buffer]
            );
          }

          if (cancelledIds.has(job.id)) {
            cancelledIds.delete(job.id);
            continue;
          }

          self.postMessage({
            type: 'chunk-done',
            id: job.id,
            priority: job.priority,
            cacheKey: job.cacheKey,
            chunkTotal: chunks.length,
            device: loaded.device
          });
        } else {
          const pcms = [];
          let rate = 24000;
          let preempted = false;
          for (let i = 0; i < chunks.length; i += 1) {
            if (cancelledIds.has(job.id)) {
              preempted = true;
              break;
            }
            if (highQueue.length > 0) {
              lowQueue.push(job);
              preempted = true;
              break;
            }
            const res = await synthesizeSentence(
              loaded,
              chunks[i],
              voice,
              speed,
              `prefetch:${job.id} [${i + 1}/${chunks.length}]`
            );
            pcms.push(res.pcm);
            rate = res.samplingRate;
          }

          if (cancelledIds.has(job.id)) {
            cancelledIds.delete(job.id);
            continue;
          }
          if (preempted) continue;

          const joined = concatFloat32Arrays(pcms);
          self.postMessage(
            {
              type: 'result',
              id: job.id,
              priority: job.priority,
              cacheKey: job.cacheKey,
              audio: joined,
              samplingRate: rate,
              device: loaded.device
            },
            [joined.buffer]
          );
        }
      } catch (error) {
        cancelledIds.delete(job.id);
        console.error(`[voice] [worker] Job ${job.id} FAILED:`, error);
        self.postMessage({
          type: 'error',
          id: job.id,
          priority: job.priority,
          error: error?.message || String(error)
        });
      }
    }
  } finally {
    isRunningQueue = false;
  }
}

self.onmessage = async event => {
  const msg = event.data || {};

  if (msg.type === 'init') {
    if (msg.kokoroBundleUrl) {
      kokoroBundleUrl = String(msg.kokoroBundleUrl);
    }
    if (msg.ortWasmDirUrl) {
      ortWasmDirUrl = normalizeDirUrl(msg.ortWasmDirUrl, ortWasmDirUrl);
    }
    if (msg.localModelBaseUrl) {
      localModelBaseUrl = normalizeDirUrl(msg.localModelBaseUrl, localModelBaseUrl);
    }
    if (Array.isArray(msg.voiceIds)) {
      warmupVoiceIds = msg.voiceIds.map(v => String(v || '').trim()).filter(Boolean);
      if (tts && warmupVoiceIds.length > 0) {
        triggerVoiceWarmup(warmupVoiceIds);
      }
    }
    console.log('[voice] [worker] Init configured:', { kokoroBundleUrl, ortWasmDirUrl, localModelBaseUrl });
    self.postMessage({ type: 'worker-initialized' });
    if (msg.autoLoad) {
      try {
        await ensureModelLoaded();
      } catch (error) {
        self.postMessage({
          type: 'load-error',
          error: error?.message || String(error)
        });
      }
    }
    return;
  }

  if (msg.type === 'warm-voices' && Array.isArray(msg.voiceIds)) {
    warmupVoiceIds = msg.voiceIds.map(v => String(v || '').trim()).filter(Boolean);
    if (tts && warmupVoiceIds.length > 0) {
      triggerVoiceWarmup(warmupVoiceIds);
    }
    return;
  }

  if (msg.type === 'load') {
    try {
      await ensureModelLoaded();
    } catch (error) {
      self.postMessage({
        type: 'load-error',
        error: error?.message || String(error)
      });
    }
    return;
  }

  if (msg.type === 'cancel' && msg.id) {
    cancelledIds.add(msg.id);
    return;
  }

  if (msg.type === 'generate') {
    const job = {
      id: msg.id,
      text: String(msg.text || ''),
      voice: msg.voice || 'af_heart',
      speed: Number(msg.speed) || 1.0,
      cacheKey: msg.cacheKey || '',
      rawSingleChunk: Boolean(msg.rawSingleChunk),
      priority: msg.priority === 'low' ? 'low' : 'high'
    };
    if (job.priority === 'high') {
      highQueue.push(job);
    } else {
      lowQueue.push(job);
    }
    void drainQueue();
  }
};
