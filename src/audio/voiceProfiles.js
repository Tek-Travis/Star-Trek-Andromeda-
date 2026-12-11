/**
 * Runtime loader for tuned Andromeda race voice profiles (`voices_acff40ec.json`)
 * and matched 10-race alien leader portrait assets.
 *
 * `voices_acff40ec.json` is treated as the single source of truth for all race
 * speech and Web Audio effect parameters—no race audio parameters are hardcoded.
 */

const BASE_URL = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
const assetUrl = file => `${BASE_URL.replace(/\/?$/, '/')}assets/aistudio/${file}`;

export const VOICES_JSON_URL = assetUrl('voices_acff40ec.json');

export const RACE_PORTRAIT_FILES = Object.freeze({
  vorrak: 'VORRAK_DOMINION_e6e2597f.png',
  silth: 'SILTH_ENCLAVE_d22f554b.png',
  tessarii: 'TESSARII_EXCHANGE_c4724a86.png',
  elythri: 'ELYTHRI_ACCORD_f0792997.png',
  halcyon: 'HALCYON_COMBINE_c32e6c84.png',
  brindle: 'BRINDLE_TRADERS_fda8cc2f.png',
  ondrin: 'ONDRIN_COLLECTIVE_41db1933.png',
  verdane: 'VERDANE_GROWERS_62fdb59e.png',
  grasp: 'GRASP_SYNDICATE_b465d415.png',
  scrap: 'SCRAP_CLANS_8ed90f59.png'
});

let cachedProfiles = null;
let loadPromise = null;

export function getRacePortraitUrl(raceId) {
  if (!raceId) return null;
  const file = RACE_PORTRAIT_FILES[String(raceId).toLowerCase()];
  return file ? assetUrl(file) : null;
}

export function getAllRacePortraitUrls() {
  const out = {};
  for (const [raceId, file] of Object.entries(RACE_PORTRAIT_FILES)) {
    out[raceId] = assetUrl(file);
  }
  return out;
}

export function computeModelSpeed(profile) {
  const pace = Number(profile?.pace);
  const scale = Number(profile?.scale);
  const safePace = Number.isFinite(pace) && pace > 0 ? pace : 1;
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const raw = safePace / safeScale;
  return Math.max(0.5, Math.min(2.0, raw));
}

export async function loadVoiceProfiles() {
  if (cachedProfiles) return cachedProfiles;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const response = await fetch(VOICES_JSON_URL, { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`Unable to load voice profiles (${response.status} ${response.statusText})`);
    }
    const data = await response.json();
    if (!data || typeof data !== 'object') {
      throw new Error('Voice profiles JSON is invalid.');
    }
    cachedProfiles = data;
    return cachedProfiles;
  })();

  try {
    return await loadPromise;
  } catch (error) {
    loadPromise = null;
    throw error;
  }
}

export function getVoiceProfilesSync() {
  return cachedProfiles;
}

export async function getVoiceProfile(raceId) {
  const profiles = await loadVoiceProfiles();
  if (!raceId) return null;
  return profiles[String(raceId).toLowerCase()] || null;
}

export function clearVoiceProfileCache() {
  cachedProfiles = null;
  loadPromise = null;
}
