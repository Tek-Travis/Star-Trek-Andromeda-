/**
 * Routes Kokoro-82M model, tokenizer, and voice `.bin` fetch requests to the
 * locally packaged assets in `<base>models/onnx-community/Kokoro-82M-v1.0-ONNX/`
 * so the game never downloads Kokoro weights from Hugging Face at runtime.
 */

const MODEL_PATH_RE = /\/?onnx-community\/Kokoro-82M-v1\.0-ONNX\/(?:resolve\/main\/)?([^?#]+)/i;
const installedOrigins = new WeakMap();

export function installLocalKokoroFetch(scope, localModelBaseUrl, label = 'main') {
  if (!scope || typeof scope.fetch !== 'function' || !localModelBaseUrl) {
    return () => {};
  }
  const normalizedBase = localModelBaseUrl.endsWith('/')
    ? localModelBaseUrl
    : `${localModelBaseUrl}/`;

  if (installedOrigins.has(scope)) {
    return installedOrigins.get(scope);
  }

  const nativeFetch = scope.fetch.bind(scope);
  const wrappedFetch = async (input, init) => {
    const rawUrl = typeof input === 'string'
      ? input
      : (input && typeof input.url === 'string' ? input.url : '');
    const match = rawUrl.match(MODEL_PATH_RE);

    if (!match) {
      return nativeFetch(input, init);
    }

    const relPath = match[1].replace(/^\/+/, '');
    const localUrl = new URL(relPath, normalizedBase).href;

    if (rawUrl !== localUrl) {
      console.log(`[voice] [${label}] Routing Kokoro asset to local package: ${relPath} -> ${localUrl}`);
    } else {
      console.log(`[voice] [${label}] Fetching local Kokoro asset: ${relPath}`);
    }

    const response = await nativeFetch(localUrl, init);
    if (!response.ok) {
      const errMsg = `Bundled Kokoro asset missing or unreadable (${response.status} ${response.statusText}): ${localUrl}`;
      console.error(`[voice] [${label}] ${errMsg}`);
      throw new Error(errMsg);
    }
    return response;
  };

  scope.fetch = wrappedFetch;
  const restore = () => {
    scope.fetch = nativeFetch;
    installedOrigins.delete(scope);
  };
  installedOrigins.set(scope, restore);
  return restore;
}

export function analyzePcmBuffer(pcm, samplingRate = 24000) {
  const sampleCount = pcm?.length || 0;
  const sr = Number(samplingRate) || 24000;
  let peak = 0;
  let rmsSum = 0;
  let hasNaN = false;
  for (let i = 0; i < sampleCount; i += 1) {
    const s = pcm[i];
    if (!Number.isFinite(s)) {
      hasNaN = true;
      continue;
    }
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
    rmsSum += s * s;
  }
  const rms = sampleCount > 0 ? Math.sqrt(rmsSum / sampleCount) : 0;
  const durationSec = sr > 0 ? sampleCount / sr : 0;
  return {
    sampleCount,
    samplingRate: sr,
    durationSec,
    peak,
    rms,
    hasNaN
  };
}
