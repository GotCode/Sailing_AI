/**
 * Passage settings (Settings tab → "Passage settings", v3.0 #5): buffer time added to the
 * passage time, the speed and morning arrival hour used to recommend the Arrive by time, and
 * the wind speed below which the planner uses the engine (moved from the Polar tab).
 * Kept on the device.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_ARRIVAL_HOUR_UTC, DEFAULT_BUFFER_PCT, DEFAULT_PLANNING_SPEED_KTS } from '../utils/arrivalRecommendation';

export const PASSAGE_SETTINGS_STORAGE = 'passage_settings';
/** Where the engine threshold was kept before v3.0 (Polar tab); still written for compatibility */
export const LEGACY_ENGINE_THRESHOLD_STORAGE = 'engineWindThreshold';
export const DEFAULT_ENGINE_THRESHOLD_KTS = 3;

export interface PassageSettings {
  /** Buffer time, % of the passage time */
  bufferPct: number;
  /** Average speed used to work out the longest the passage can take (knots) */
  planningSpeedKts: number;
  /** Recommended arrival hour at the destination (UTC) */
  arrivalHourUtc: number;
  /** Use the engine when the wind is below this speed (knots) */
  engineThresholdKts: number;
}

export const DEFAULT_PASSAGE_SETTINGS: PassageSettings = {
  bufferPct: DEFAULT_BUFFER_PCT,
  planningSpeedKts: DEFAULT_PLANNING_SPEED_KTS,
  arrivalHourUtc: DEFAULT_ARRIVAL_HOUR_UTC,
  engineThresholdKts: DEFAULT_ENGINE_THRESHOLD_KTS,
};

/** Clamp to sensible values; anything invalid falls back to the default */
export function normalizePassageSettings(s: Partial<PassageSettings> | null | undefined): PassageSettings {
  const pick = (v: unknown, def: number, lo: number, hi: number) => {
    const n = typeof v === 'string' ? parseFloat(v) : (v as number);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
  };
  return {
    bufferPct: Math.round(pick(s?.bufferPct, DEFAULT_PASSAGE_SETTINGS.bufferPct, 0, 100)),
    planningSpeedKts: pick(s?.planningSpeedKts, DEFAULT_PASSAGE_SETTINGS.planningSpeedKts, 1, 15),
    arrivalHourUtc: Math.round(pick(s?.arrivalHourUtc, DEFAULT_PASSAGE_SETTINGS.arrivalHourUtc, 0, 23)),
    engineThresholdKts: pick(s?.engineThresholdKts, DEFAULT_PASSAGE_SETTINGS.engineThresholdKts, 0, 20),
  };
}

export async function loadPassageSettings(): Promise<PassageSettings> {
  try {
    const raw = await AsyncStorage.getItem(PASSAGE_SETTINGS_STORAGE);
    const saved = raw ? JSON.parse(raw) : {};
    if (saved.engineThresholdKts === undefined) {
      // Keep a threshold saved on the Polar tab before v3.0
      const legacy = await AsyncStorage.getItem(LEGACY_ENGINE_THRESHOLD_STORAGE);
      if (legacy !== null) saved.engineThresholdKts = parseFloat(legacy);
    }
    return normalizePassageSettings(saved);
  } catch {
    return { ...DEFAULT_PASSAGE_SETTINGS };
  }
}

export async function savePassageSettings(s: Partial<PassageSettings>): Promise<PassageSettings> {
  const value = normalizePassageSettings(s);
  await AsyncStorage.setItem(PASSAGE_SETTINGS_STORAGE, JSON.stringify(value));
  await AsyncStorage.setItem(LEGACY_ENGINE_THRESHOLD_STORAGE, String(value.engineThresholdKts));
  return value;
}
