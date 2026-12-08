/**
 * Local settings store for Procedural Solar System Visuals (graphics beauty pass).
 *
 * Initial defaults:
 *   enabled: true
 *   quality: 'high'   ('low' | 'medium' | 'high')
 *   bloom: true
 *   lensFlare: true
 */

export const VISUAL_SETTINGS_KEY = 'andromeda.proceduralVisuals.v1';

export const QUALITY_PRESETS = Object.freeze({
  low: Object.freeze({
    id: 'low',
    label: 'Low',
    planetSegW: 32,
    planetSegH: 16,
    moonSegW: 16,
    moonSegH: 10,
    starSegW: 32,
    starSegH: 16,
    ringSeg: 72,
    octaves: 3,
    useBump: false,
    useClouds: false,
    useAtmoScattering: false,
    rockDensityScale: 0.4,
    rockSegW: 10,
    rockSegH: 7,
    bloomScale: 0.35
  }),
  medium: Object.freeze({
    id: 'medium',
    label: 'Medium',
    planetSegW: 48,
    planetSegH: 24,
    moonSegW: 24,
    moonSegH: 14,
    starSegW: 48,
    starSegH: 24,
    ringSeg: 112,
    octaves: 5,
    useBump: true,
    useClouds: true,
    useAtmoScattering: true,
    rockDensityScale: 0.7,
    rockSegW: 14,
    rockSegH: 10,
    bloomScale: 0.55
  }),
  high: Object.freeze({
    id: 'high',
    label: 'High',
    planetSegW: 72,
    planetSegH: 36,
    moonSegW: 32,
    moonSegH: 18,
    starSegW: 64,
    starSegH: 32,
    ringSeg: 144,
    octaves: 6,
    useBump: true,
    useClouds: true,
    useAtmoScattering: true,
    rockDensityScale: 1.0,
    rockSegW: 20,
    rockSegH: 14,
    bloomScale: 1.0
  })
});

const DEFAULT_VISUAL_SETTINGS = Object.freeze({
  enabled: true,
  quality: 'high',
  bloom: true,
  lensFlare: true
});

function sanitizeVisualSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const quality = Object.prototype.hasOwnProperty.call(QUALITY_PRESETS, src.quality)
    ? src.quality
    : DEFAULT_VISUAL_SETTINGS.quality;

  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_VISUAL_SETTINGS.enabled,
    quality,
    bloom: typeof src.bloom === 'boolean' ? src.bloom : DEFAULT_VISUAL_SETTINGS.bloom,
    lensFlare: typeof src.lensFlare === 'boolean' ? src.lensFlare : DEFAULT_VISUAL_SETTINGS.lensFlare
  };
}

let cached = null;

export function loadProceduralVisualSettings() {
  let raw = null;
  try {
    if (typeof localStorage !== 'undefined') {
      raw = JSON.parse(localStorage.getItem(VISUAL_SETTINGS_KEY) || 'null');
    }
  } catch {
    raw = null;
  }
  cached = sanitizeVisualSettings(raw);
  return { ...cached };
}

cached = loadProceduralVisualSettings();

export function getProceduralVisualSettings() {
  if (!cached) cached = loadProceduralVisualSettings();
  return { ...cached };
}

export function getQualityPresetConfig(quality) {
  return QUALITY_PRESETS[quality] || QUALITY_PRESETS.high;
}

function persistVisualSettings(next) {
  cached = sanitizeVisualSettings(next);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(VISUAL_SETTINGS_KEY, JSON.stringify(cached));
    }
  } catch {
    // Ignore storage restrictions.
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('andromeda:visual-settings-changed', {
      detail: { ...cached }
    }));
  }
  return { ...cached };
}

export function saveProceduralVisualSettings(patch) {
  const cur = getProceduralVisualSettings();
  return persistVisualSettings({
    ...cur,
    ...(patch && typeof patch === 'object' ? patch : {})
  });
}

export function resetProceduralVisualSettings() {
  return persistVisualSettings({ ...DEFAULT_VISUAL_SETTINGS });
}

export function onProceduralVisualSettingsChanged(callback) {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function' || typeof callback !== 'function') {
    return () => {};
  }
  const handler = event => callback(event.detail || getProceduralVisualSettings());
  window.addEventListener('andromeda:visual-settings-changed', handler);
  return () => window.removeEventListener('andromeda:visual-settings-changed', handler);
}
