// Geographic helpers (nautical miles, great-circle paths).

import { LatLon } from './types';

const EARTH_RADIUS_NM = 3440.065;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Great-circle (haversine) distance in nautical miles. */
export function distanceNm(a: LatLon, b: LatLon): number {
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_NM * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Point a given fraction (0..1) of the way along the great circle from a to b. */
export function intermediatePoint(a: LatLon, b: LatLon, fraction: number): LatLon {
  const lat1 = toRad(a.latitude);
  const lon1 = toRad(a.longitude);
  const lat2 = toRad(b.latitude);
  const lon2 = toRad(b.longitude);
  const delta = distanceNm(a, b) / EARTH_RADIUS_NM;
  if (delta < 1e-9) return { latitude: a.latitude, longitude: a.longitude };

  const A = Math.sin((1 - fraction) * delta) / Math.sin(delta);
  const B = Math.sin(fraction * delta) / Math.sin(delta);
  const x = A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2);
  const y = A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2);
  const z = A * Math.sin(lat1) + B * Math.sin(lat2);
  const lat = Math.atan2(z, Math.sqrt(x * x + y * y));
  const lon = Math.atan2(y, x);
  return { latitude: toDeg(lat), longitude: ((toDeg(lon) + 540) % 360) - 180 };
}

/** Degrees and decimal minutes, e.g. (32° 17.400'N, 64° 46.800'W). Matches the app's display format. */
export function formatCoordsDM(location: LatLon): string {
  const part = (value: number, pos: string, neg: string) => {
    const deg = Math.floor(Math.abs(value));
    const min = (Math.abs(value) - deg) * 60;
    return `${deg}° ${min.toFixed(3)}'${value >= 0 ? pos : neg}`;
  };
  return `(${part(location.latitude, 'N', 'S')}, ${part(location.longitude, 'E', 'W')})`;
}

export function isValidLatLon(value: unknown): value is LatLon {
  if (!value || typeof value !== 'object') return false;
  const { latitude, longitude } = value as Record<string, unknown>;
  return (
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}
