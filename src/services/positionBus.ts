/**
 * The boat's latest position as the app already knows it (v3.1.3): the Sailing tab publishes
 * each Realtime GPS Tracking fix (and, in the demo, the simulated boat). Passage Auto Logging
 * uses it when it cannot read the GPS itself, e.g. location access was refused for a timed
 * entry or the GPS did not answer in time; Route Review & Edit's wind rose shows it live
 * (v3.1.4, with the simulated wind). Kept in memory only.
 */
import { GPSCoordinates } from '../types/sailing';

export type PositionSource = 'gps' | 'simulation';

export interface KnownPosition {
  position: GPSCoordinates;
  sogKts: number | null;
  headingDeg: number | null;
  source: PositionSource;
  /** When the fix was taken */
  at: Date;
  /** Course over ground (simulation) */
  cogDeg?: number | null;
  /** True wind at the boat (simulation) */
  wind?: { speedKts: number; directionDeg: number } | null;
  waveHeight?: number | null;
}

let latest: KnownPosition | null = null;
const listeners = new Set<(p: KnownPosition) => void>();

/** Called with every new position; returns the unsubscribe function */
export function subscribePosition(listener: (p: KnownPosition) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function publishPosition(p: KnownPosition): void {
  if (!Number.isFinite(p.position.latitude) || !Number.isFinite(p.position.longitude)) return;
  if (p.position.latitude === 0 && p.position.longitude === 0) return; // "no fix yet"
  latest = p;
  listeners.forEach((l) => l(p));
}

/** The latest known position, if it is not older than maxAgeMs */
export function latestPosition(now: Date, maxAgeMs: number): KnownPosition | null {
  if (!latest) return null;
  const age = now.getTime() - latest.at.getTime();
  return age >= 0 && age <= maxAgeMs ? latest : null;
}

/** For tests */
export function resetPositionBusForTests(): void {
  latest = null;
  listeners.clear();
}
