export const TUNE_KEY = 'andromeda.engineering.tuning.v1';

export const CORE_DEFAULTS = Object.freeze({
  warp: Object.freeze({ speed: 1.0, size: 125, round: 0.34, blur: 1, layers: 10, opacity: 0.88, boost: 1.0 }),
  qtd: Object.freeze({ speed: 1.0, size: 140, round: 0.35, blur: 1, layers: 10, opacity: 0.88, boost: 1.0 }),
  impulse: Object.freeze({ speed: 1.0, size: 130, round: 0.18, blur: 1, layers: 8, opacity: 0.88, boost: 1.0 })
});

const clamp = (v, lo, hi, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
};

function sanitizeDriveEntry(id, raw) {
  const def = CORE_DEFAULTS[id];
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    speed: clamp(src.speed, 0.1, 3.0, def.speed),
    size: clamp(src.size, 40, 220, def.size),
    round: clamp(src.round, 0.1, 1.0, def.round),
    blur: clamp(src.blur, 0, 20, def.blur),
    layers: Math.round(clamp(src.layers, 4, 20, def.layers)),
    opacity: clamp(src.opacity, 0.15, 1.0, def.opacity),
    boost: clamp(src.boost, 0.5, 1.5, def.boost)
  };
}

let cachedTune = null;

export function loadDriveTuning() {
  let saved = null;
  try {
    if (typeof localStorage !== 'undefined') {
      saved = JSON.parse(localStorage.getItem(TUNE_KEY) || 'null');
    }
  } catch {
    saved = null;
  }
  const next = {
    warp: sanitizeDriveEntry('warp', saved?.warp),
    qtd: sanitizeDriveEntry('qtd', saved?.qtd),
    impulse: sanitizeDriveEntry('impulse', saved?.impulse)
  };
  cachedTune = next;
  return next;
}

cachedTune = loadDriveTuning();

export function getDriveTuning() {
  return cachedTune || loadDriveTuning();
}

export function saveDriveTuning(tune) {
  const sanitized = {
    warp: sanitizeDriveEntry('warp', tune?.warp),
    qtd: sanitizeDriveEntry('qtd', tune?.qtd),
    impulse: sanitizeDriveEntry('impulse', tune?.impulse)
  };
  cachedTune = sanitized;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TUNE_KEY, JSON.stringify(sanitized));
    }
  } catch {
    // Ignore storage restriction issues.
  }
  return cachedTune;
}

export function getDriveBoost(id) {
  return cachedTune[id]?.boost ?? 1.0;
}

export function getEffectiveDriveThrustMultipliers(shipSystems) {
  const installed = shipSystems?.installed;
  if (!installed) {
    return { warpBoostMult: 1.0, impulseBoostMult: 1.0 };
  }

  const warpEntry = installed['emergency-warp-drive'];
  const nacelleEntry = installed['nacelle-field-generators'];
  const warpOnline = (warpEntry?.mode === 'active' || nacelleEntry?.mode === 'active')
    && (warpEntry?.condition ?? 0) > 0;
  const warpPowerOK = (warpEntry?.deliveredPower ?? 0) > 0 || (shipSystems?.energy?.reserve ?? 0) > 0;
  const warpHealthScale = warpOnline ? Math.max(0.5, (warpEntry?.condition ?? 100) / 100) : 1.0;
  const warpBoostMult = warpOnline && warpPowerOK
    ? getDriveBoost('warp') * warpHealthScale
    : 1.0;

  const impEntry = installed.impulse;
  const impOnline = impEntry?.mode === 'active' && (impEntry?.condition ?? 0) > 0;
  const impPowerOK = (impEntry?.deliveredPower ?? 0) > 0 || (shipSystems?.energy?.reserve ?? 0) > 0;
  const impHealthScale = impOnline ? Math.max(0.5, (impEntry?.condition ?? 100) / 100) : 1.0;
  const impulseBoostMult = impOnline && impPowerOK
    ? getDriveBoost('impulse') * impHealthScale
    : 1.0;

  return { warpBoostMult, impulseBoostMult };
}
