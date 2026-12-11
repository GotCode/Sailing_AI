/**
 * Magnetic variation (Settings → Passage → "Magnetic variation", v3.1.2; range 0.0 to 180.0
 * degrees since v3.1.4, for high latitudes), East or West. Used to
 *  - turn the device compass (magnetic) into a true heading, and
 *  - show bearings in the wind rose as magnetic (°M) or true (°T).
 * Kept on the device; until it is saved the app works in true bearings only.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { clampStep } from '../utils/numberStep';

export const MAGNETIC_VARIATION_STORAGE = 'magnetic_variation';
export const VARIATION_MIN = 0;
export const VARIATION_MAX = 180;
export const VARIATION_STEP = 0.1;

export interface MagneticVariation {
  /** 0.0 - 180.0 degrees */
  degrees: number;
  direction: 'E' | 'W';
}

export function normalizeVariation(v: Partial<MagneticVariation> | null | undefined): MagneticVariation {
  const n = typeof v?.degrees === 'string' ? parseFloat(v.degrees) : (v?.degrees as number);
  return {
    degrees: clampStep(n, VARIATION_MIN, VARIATION_MAX, VARIATION_STEP, 0),
    direction: v?.direction === 'E' ? 'E' : 'W',
  };
}

/** Signed variation: East positive, West negative (true = magnetic + variation) */
export function signedVariation(v: MagneticVariation): number {
  return Number((v.direction === 'E' ? v.degrees : -v.degrees).toFixed(1));
}

const listeners = new Set<(v: MagneticVariation | null) => void>();

/** The saved variation, or null when none has been saved */
export async function loadMagneticVariation(): Promise<MagneticVariation | null> {
  try {
    const raw = await AsyncStorage.getItem(MAGNETIC_VARIATION_STORAGE);
    return raw ? normalizeVariation(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export async function saveMagneticVariation(v: Partial<MagneticVariation>): Promise<MagneticVariation> {
  const value = normalizeVariation(v);
  await AsyncStorage.setItem(MAGNETIC_VARIATION_STORAGE, JSON.stringify(value));
  listeners.forEach((l) => l(value));
  return value;
}

export async function clearMagneticVariation(): Promise<void> {
  await AsyncStorage.removeItem(MAGNETIC_VARIATION_STORAGE);
  listeners.forEach((l) => l(null));
}

export function onMagneticVariationChanged(listener: (v: MagneticVariation | null) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Signed variation (E +, W -) from Settings, kept up to date; undefined when not set */
export function useMagneticVariation(): number | undefined {
  const [value, setValue] = useState<number | undefined>(undefined);
  useEffect(() => {
    let live = true;
    loadMagneticVariation().then((v) => live && setValue(v ? signedVariation(v) : undefined));
    const off = onMagneticVariationChanged((v) => setValue(v ? signedVariation(v) : undefined));
    return () => {
      live = false;
      off();
    };
  }, []);
  return value;
}
