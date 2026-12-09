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
