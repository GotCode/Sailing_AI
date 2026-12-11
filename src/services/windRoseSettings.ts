/**
 * Wind rose settings (Settings → Passage → "Wind Rose Boat Shape", v3.1.2): the boat drawn at
 * the centre of the wind rose, a monohull (default) or a catamaran. Kept on the device.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

export const WIND_ROSE_BOAT_SHAPE_STORAGE = 'wind_rose_boat_shape';
export type BoatShape = 'monohull' | 'catamaran';
export const DEFAULT_BOAT_SHAPE: BoatShape = 'monohull';
export const BOAT_SHAPE_LABELS: Record<BoatShape, string> = { monohull: 'Monohull', catamaran: 'Catamaran' };

export const normalizeBoatShape = (v: unknown): BoatShape => (v === 'catamaran' ? 'catamaran' : DEFAULT_BOAT_SHAPE);

const listeners = new Set<(s: BoatShape) => void>();

export async function loadBoatShape(): Promise<BoatShape> {
  try {
    return normalizeBoatShape(await AsyncStorage.getItem(WIND_ROSE_BOAT_SHAPE_STORAGE));
  } catch {
    return DEFAULT_BOAT_SHAPE;
  }
}

export async function saveBoatShape(shape: BoatShape): Promise<BoatShape> {
  const value = normalizeBoatShape(shape);
  await AsyncStorage.setItem(WIND_ROSE_BOAT_SHAPE_STORAGE, value);
  listeners.forEach((l) => l(value));
  return value;
}

export function onBoatShapeChanged(listener: (s: BoatShape) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The boat shape from Settings, kept up to date */
export function useBoatShape(): BoatShape {
  const [shape, setShape] = useState<BoatShape>(DEFAULT_BOAT_SHAPE);
  useEffect(() => {
    let live = true;
    loadBoatShape().then((s) => live && setShape(s));
    const off = onBoatShapeChanged(setShape);
    return () => {
      live = false;
      off();
    };
  }, []);
  return shape;
}

/**
 * Wind rose laylines (Settings → Passage → "Wind Rose Laylines", v3.1.4), as on B&G SailSteer:
 *  - target TWA from the polar (best VMG for the wind speed) or a fixed manual angle;
 *  - the wind history window: the shaded layline sectors span the laylines at the biggest
 *    header and the biggest lift within this many minutes;
 *  - tide correction: the laylines are courses over ground with the tide (the forecast tide,
 *    or the live COG/SOG against heading and boat speed) rather than headings.
 */
export const WIND_ROSE_LAYLINES_STORAGE = 'wind_rose_layline_settings';
export type TargetSource = 'polar' | 'manual';
export interface LaylineSettings {
  targetSource: TargetSource;
  /** Manual target TWA upwind and downwind (degrees) */
  manualUpwind: number;
  manualDownwind: number;
  /** Wind history window (minutes) for the wind shift sectors */
  historyMinutes: number;
  tideCorrection: boolean;
}
export const HISTORY_MINUTE_OPTIONS = [2, 5, 10, 20, 30, 60];
export const DEFAULT_LAYLINE_SETTINGS: LaylineSettings = {
  targetSource: 'polar',
  manualUpwind: 45,
  manualDownwind: 150,
  historyMinutes: 10,
  tideCorrection: true,
};

const clampInt = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

export function normalizeLaylineSettings(v: unknown): LaylineSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<LaylineSettings>;
  const d = DEFAULT_LAYLINE_SETTINGS;
  return {
    targetSource: o.targetSource === 'manual' ? 'manual' : 'polar',
    manualUpwind: clampInt(o.manualUpwind, 25, 80, d.manualUpwind),
    manualDownwind: clampInt(o.manualDownwind, 100, 180, d.manualDownwind),
    historyMinutes: HISTORY_MINUTE_OPTIONS.includes(Number(o.historyMinutes)) ? Number(o.historyMinutes) : d.historyMinutes,
    tideCorrection: typeof o.tideCorrection === 'boolean' ? o.tideCorrection : d.tideCorrection,
  };
}

const layListeners = new Set<(s: LaylineSettings) => void>();

export async function loadLaylineSettings(): Promise<LaylineSettings> {
  try {
    const raw = await AsyncStorage.getItem(WIND_ROSE_LAYLINES_STORAGE);
    return normalizeLaylineSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return DEFAULT_LAYLINE_SETTINGS;
  }
}

export async function saveLaylineSettings(s: Partial<LaylineSettings>): Promise<LaylineSettings> {
  const value = normalizeLaylineSettings({ ...(await loadLaylineSettings()), ...s });
  await AsyncStorage.setItem(WIND_ROSE_LAYLINES_STORAGE, JSON.stringify(value));
  layListeners.forEach((l) => l(value));
  return value;
}

/** The layline settings, kept up to date */
export function useLaylineSettings(): LaylineSettings {
  const [s, setS] = useState<LaylineSettings>(DEFAULT_LAYLINE_SETTINGS);
  useEffect(() => {
    let live = true;
    loadLaylineSettings().then((v) => live && setS(v));
    layListeners.add(setS);
    return () => {
      live = false;
      layListeners.delete(setS);
    };
  }, []);
  return s;
}
