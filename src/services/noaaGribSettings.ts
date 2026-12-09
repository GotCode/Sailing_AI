/**
 * Settings → NOAA GRIB (v3.1 #9): how "Download GRIB for route" builds its NOAA GRIB filter.
 * Kept on the device; also sent to the server so its passage agent fetches the same GRIB.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_GRIB_MAX_BYTES,
  DEFAULT_GRIB_VARIABLES,
  GfsResolution,
  GRIB_VARIABLES,
  GribVariableId,
} from '../utils/noaaGribFilter';

export const NOAA_GRIB_SETTINGS_STORAGE = 'noaa_grib_settings';

export type GribDownloadVia = 'server' | 'direct';

export interface NoaaGribSettings {
  /** server: the Sailing AI server fetches it from NOAA (works on the web);
   *  direct: the phone app fetches it from NOAA itself (no account needed; not on the web) */
  via: GribDownloadVia;
  variables: GribVariableId[];
  resolution: GfsResolution | 'auto';
  /** Size budget for 'auto', in MB */
  maxMb: number;
  /** Days of forecast past the end of the passage (default 1) */
  extraDays: number;
  /** Let the server fetch a new GRIB every 24 h during the passage and say when the plan changes */
  serverRefresh: boolean;
}

export const DEFAULT_NOAA_GRIB_SETTINGS: NoaaGribSettings = {
  via: 'server',
  variables: DEFAULT_GRIB_VARIABLES,
  resolution: 'auto',
  maxMb: DEFAULT_GRIB_MAX_BYTES / 1024 / 1024,
  extraDays: 1,
  serverRefresh: true,
};

const RESOLUTIONS = ['auto', '0p25', '0p50', '1p00'];

export function normalizeNoaaGribSettings(s: Partial<NoaaGribSettings> | null | undefined): NoaaGribSettings {
  const d = DEFAULT_NOAA_GRIB_SETTINGS;
  const known = new Set(GRIB_VARIABLES.map((v) => v.id));
  const vars = Array.isArray(s?.variables) ? s!.variables.filter((v) => known.has(v)) : d.variables;
  const num = (v: unknown, def: number, lo: number, hi: number) => {
    const n = typeof v === 'string' ? parseFloat(v) : (v as number);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
  };
  return {
    via: s?.via === 'direct' ? 'direct' : 'server',
    // Wind is always needed for routing
    variables: vars.includes('wind') ? vars : ['wind', ...vars],
    resolution: RESOLUTIONS.includes(s?.resolution as string) ? (s!.resolution as NoaaGribSettings['resolution']) : d.resolution,
    maxMb: num(s?.maxMb, d.maxMb, 0.5, 50),
    extraDays: Math.round(num(s?.extraDays, d.extraDays, 0, 7)),
    serverRefresh: s?.serverRefresh === undefined ? d.serverRefresh : !!s.serverRefresh,
  };
}

export async function loadNoaaGribSettings(): Promise<NoaaGribSettings> {
  try {
    const raw = await AsyncStorage.getItem(NOAA_GRIB_SETTINGS_STORAGE);
    return normalizeNoaaGribSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_NOAA_GRIB_SETTINGS };
  }
}

export async function saveNoaaGribSettings(s: Partial<NoaaGribSettings>): Promise<NoaaGribSettings> {
  const value = normalizeNoaaGribSettings(s);
  await AsyncStorage.setItem(NOAA_GRIB_SETTINGS_STORAGE, JSON.stringify(value));
  return value;
}
