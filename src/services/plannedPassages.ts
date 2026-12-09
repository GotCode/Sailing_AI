/**
 * Passages made with "Auto Create Passage Route" (v3.1 #6, #10). The newest is shown on the
 * Passage → Passage Plan tab right after it is created; the last few are kept for
 * Compare Routes. Kept on the device (works off-grid).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Route } from '../types/sailing';

export const PLANNED_PASSAGES_STORAGE = 'planned_passages';
export const MAX_PLANNED_PASSAGES = 10;

let cache: Route[] | null = null;
const listeners = new Set<(routes: Route[]) => void>();

function emit() {
  for (const l of listeners) l(cache ?? []);
}

export async function listPlannedPassages(): Promise<Route[]> {
  if (cache) return cache;
  try {
    const raw = await AsyncStorage.getItem(PLANNED_PASSAGES_STORAGE);
    cache = raw ? (JSON.parse(raw) as Route[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

/** Newest first; a route with the same id replaces the old copy */
export async function addPlannedPassage(route: Route): Promise<Route[]> {
  const list = (await listPlannedPassages()).filter((r) => r.id !== route.id);
  cache = [route, ...list].slice(0, MAX_PLANNED_PASSAGES);
  await AsyncStorage.setItem(PLANNED_PASSAGES_STORAGE, JSON.stringify(cache));
  emit();
  return cache;
}

/** Save a changed copy of a planned passage in place (same position in the list) */
export async function updatePlannedPassage(route: Route): Promise<Route[]> {
  const list = await listPlannedPassages();
  if (!list.some((r) => r.id === route.id)) return list;
  cache = list.map((r) => (r.id === route.id ? route : r));
  await AsyncStorage.setItem(PLANNED_PASSAGES_STORAGE, JSON.stringify(cache));
  emit();
  return cache;
}

export async function latestPlannedPassage(): Promise<Route | null> {
  return (await listPlannedPassages())[0] ?? null;
}

export function subscribePlannedPassages(listener: (routes: Route[]) => void): () => void {
  listeners.add(listener);
  listPlannedPassages().then(() => listener(cache ?? []));
  return () => {
    listeners.delete(listener);
  };
}

/** For tests */
export function resetPlannedPassagesForTests(): void {
  cache = null;
  listeners.clear();
}
