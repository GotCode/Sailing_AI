/**
 * Passage settings (Settings tab → "Passage settings", v3.0 #5): buffer time added to the
 * passage time, and the speed and morning arrival hour used to recommend the Arrive by time.
 * Kept on the device.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_ARRIVAL_HOUR_UTC, DEFAULT_BUFFER_PCT, DEFAULT_PLANNING_SPEED_KTS } from '../utils/arrivalRecommendation';

export const PASSAGE_SETTINGS_STORAGE = 'passage_settings';

export interface PassageSettings {
  /** Buffer time, % of the passage time */
  bufferPct: number;
  /** Average speed used to work out the longest the passage can take (knots) */
  planningSpeedKts: number;
  /** Recommended arrival hour at the destination (UTC) */
  arrivalHourUtc: number;
}

export const DEFAULT_PASSAGE_SETTINGS: PassageSettings = {
  bufferPct: DEFAULT_BUFFER_PCT,
  planningSpeedKts: DEFAULT_PLANNING_SPEED_KTS,
  arrivalHourUtc: DEFAULT_ARRIVAL_HOUR_UTC,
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
  };
}

export async function loadPassageSettings(): Promise<PassageSettings> {
  try {
    const raw = await AsyncStorage.getItem(PASSAGE_SETTINGS_STORAGE);
    return normalizePassageSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_PASSAGE_SETTINGS };
  }
}

export async function savePassageSettings(s: Partial<PassageSettings>): Promise<PassageSettings> {
  const value = normalizePassageSettings(s);
  await AsyncStorage.setItem(PASSAGE_SETTINGS_STORAGE, JSON.stringify(value));
  return value;
}
