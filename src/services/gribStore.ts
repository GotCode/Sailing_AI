/**
 * Offline weather from a GRIB file (G-21): a GRIB imported from the device (Saildocs, a
 * satellite e-mail service, a USB stick) or downloaded for the route before departure
 * (NOAA GFS, G-27). Kept on the device, so route planning and weather monitoring work with no
 * network at all.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GPSCoordinates, WindForecast } from '../types/sailing';
import { decodeGrib, GribField, gridBounds, sampleField } from '@sailing-ai/shared';
import { windFromUV } from '../utils/forecastSeries';
import { base64ToBytes, bytesToBase64 } from '../utils/base64';

export const GRIB_DATA_STORAGE = 'grib_dataset_v1';
export const GRIB_META_STORAGE = 'grib_dataset_meta_v1';
/** Larger files are used for this session only (web storage is limited to about 5 MB). */
export const GRIB_PERSIST_MAX_BYTES = 3 * 1024 * 1024;

export type GribOrigin = 'file' | 'noaa-gfs';

export interface GribSummary {
  name: string;
  origin: GribOrigin;
  loadedAt: string;
  referenceTime: string;
  firstTime: string;
  lastTime: string;
  steps: number;
  bounds: { south: number; north: number; west: number; east: number };
  hasGusts: boolean;
  hasWaves: boolean;
  /** false: too large to keep; it is lost when the app restarts */
  persisted: boolean;
  sizeBytes: number;
  skipped: number;
}

interface TimeStep {
  time: number;
  u: GribField;
  v: GribField;
  gust?: GribField;
  wave?: GribField;
}

interface Dataset {
  summary: GribSummary;
  steps: TimeStep[];
  waves: { time: number; field: GribField }[];
}

let dataset: Dataset | null = null;
let loadPromise: Promise<void> | null = null;

function buildDataset(bytes: Uint8Array, name: string, origin: GribOrigin, loadedAt: string, persisted: boolean): Dataset {
  const { fields, skipped } = decodeGrib(bytes);
  const byTime = new Map<number, Partial<TimeStep>>();
  const waves: { time: number; field: GribField }[] = [];
  for (const f of fields) {
    const t = f.validTime.getTime();
    if (f.parameter === 'waveHeight') {
      waves.push({ time: t, field: f });
      continue;
    }
    if (f.parameter === 'other') continue;
    const step = byTime.get(t) ?? { time: t };
    if (f.parameter === 'u10') step.u = f;
    if (f.parameter === 'v10') step.v = f;
    if (f.parameter === 'gust') step.gust = f;
    byTime.set(t, step);
  }
  const steps = [...byTime.values()]
    .filter((s): s is TimeStep => !!s.u && !!s.v)
    .sort((a, b) => a.time - b.time);
  if (steps.length === 0) {
    const why = skipped.length > 0 ? ` (${skipped.slice(0, 3).join('; ')})` : '';
    throw new Error(`The GRIB file has no 10 m wind (u/v) data that can be read${why}`);
  }
  waves.sort((a, b) => a.time - b.time);
  const bounds = gridBounds(steps[0].u.grid);
  return {
    steps,
    waves,
    summary: {
      name,
      origin,
      loadedAt,
      referenceTime: steps[0].u.referenceTime.toISOString(),
      firstTime: new Date(steps[0].time).toISOString(),
      lastTime: new Date(steps[steps.length - 1].time).toISOString(),
      steps: steps.length,
      bounds,
      hasGusts: steps.some((s) => !!s.gust),
      hasWaves: waves.length > 0,
      persisted,
      sizeBytes: bytes.length,
      skipped: skipped.length,
    },
  };
}

/**
 * Decode and keep a GRIB file as the offline weather source. Throws if it has no usable wind.
 */
export async function loadGribBytes(bytes: Uint8Array, name: string, origin: GribOrigin = 'file'): Promise<GribSummary> {
  const persisted = bytes.length <= GRIB_PERSIST_MAX_BYTES;
  const next = buildDataset(bytes, name, origin, new Date().toISOString(), persisted);
  dataset = next;
  loadPromise = Promise.resolve();
  try {
    if (persisted) {
      await AsyncStorage.setItem(GRIB_DATA_STORAGE, bytesToBase64(bytes));
      await AsyncStorage.setItem(GRIB_META_STORAGE, JSON.stringify({ name, origin, loadedAt: next.summary.loadedAt }));
    } else {
      await AsyncStorage.removeItem(GRIB_DATA_STORAGE);
      await AsyncStorage.removeItem(GRIB_META_STORAGE);
    }
  } catch (e) {
    next.summary.persisted = false;
    console.warn('GRIB could not be kept on the device:', e);
  }
  return { ...next.summary };
}

/** Load the kept GRIB file (once per app start). Never throws. */
export function ensureGribLoaded(): Promise<void> {
  if (!loadPromise) {
    loadPromise = (async () => {
      try {
        const [raw, meta] = await Promise.all([AsyncStorage.getItem(GRIB_DATA_STORAGE), AsyncStorage.getItem(GRIB_META_STORAGE)]);
        if (!raw || !meta) return;
        const m = JSON.parse(meta);
        dataset = buildDataset(base64ToBytes(raw), m.name ?? 'GRIB', m.origin ?? 'file', m.loadedAt ?? new Date().toISOString(), true);
      } catch (e) {
        console.warn('Stored GRIB could not be read:', e);
        dataset = null;
      }
    })();
  }
  return loadPromise;
}

export function getGribSummary(): GribSummary | null {
  return dataset ? { ...dataset.summary } : null;
}

export async function clearGrib(): Promise<void> {
  dataset = null;
  loadPromise = Promise.resolve();
  await AsyncStorage.removeItem(GRIB_DATA_STORAGE);
  await AsyncStorage.removeItem(GRIB_META_STORAGE);
}

/** Test hook: forget the in-memory dataset so the next ensureGribLoaded reads storage again. */
export function resetGribStoreForTests(): void {
  dataset = null;
  loadPromise = null;
}

/**
 * The GRIB forecast series at a position (one entry per time step), or undefined when no GRIB
 * is loaded or the position is outside its area. Wave height is the nearest wave step within
 * 3 hours (0 when the file has none).
 */
export function gribSeriesAt(coordinates: GPSCoordinates): WindForecast[] | undefined {
  if (!dataset) return undefined;
  const out: WindForecast[] = [];
  for (const step of dataset.steps) {
    const u = sampleField(step.u, coordinates.latitude, coordinates.longitude);
    const v = sampleField(step.v, coordinates.latitude, coordinates.longitude);
    if (u === undefined || v === undefined) continue;
    const wind = windFromUV(u, v);
    const gustMs = step.gust ? sampleField(step.gust, coordinates.latitude, coordinates.longitude) : undefined;
    let wave = 0;
    let best = Infinity;
    for (const w of dataset.waves) {
      const dt = Math.abs(w.time - step.time);
      if (dt < best && dt <= 3 * 3600000) {
        const h = sampleField(w.field, coordinates.latitude, coordinates.longitude);
        if (h !== undefined) {
          best = dt;
          wave = h;
        }
      }
    }
    const speed = Math.round(wind.speedKts * 10) / 10;
    const dir = Math.round(wind.directionDeg) % 360;
    out.push({
      timestamp: new Date(step.time),
      windSpeed: speed,
      windDirection: dir,
      direction: dir,
      gustSpeed: gustMs !== undefined ? Math.round(gustMs * 1.943844 * 10) / 10 : speed,
      waveHeight: Math.round(wave * 10) / 10,
    });
  }
  return out.length > 0 ? out : undefined;
}
