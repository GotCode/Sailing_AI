/**
 * Download a NOAA GFS GRIB for the route area through the backend (G-27) and keep it on the
 * device as the offline weather source (gribStore). Do this before leaving coverage.
 */
import { API_URL } from '../config/api';
import { GPSCoordinates } from '../types/sailing';
import { getSession, isCloudEnabled } from './session';
import { GribSummary, loadGribBytes } from './gribStore';
import { GribDownloadError } from '../utils/gribDownloadErrors';

export { GribDownloadError };

/** Margin around the route for the GRIB area: 200 nm, as in a typical passage-planning GRIB request. */
export const GRIB_MARGIN_NM = 200;
const MAX_LAT_SPAN = 40;
const MAX_LON_SPAN = 60;

export interface GribArea {
  south: number;
  north: number;
  west: number;
  east: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * Bounding box of the points plus a margin in nautical miles, limited to what the server accepts
 * (routes crossing the antimeridian are not supported).
 */
export function routeGribArea(points: GPSCoordinates[], marginNm: number = GRIB_MARGIN_NM): GribArea {
  if (points.length === 0) throw new Error('No positions to download a GRIB for');
  const lats = points.map((p) => p.latitude);
  const lons = points.map((p) => p.longitude);
  const latMargin = marginNm / 60;
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const lonMargin = latMargin / Math.max(0.2, Math.cos((midLat * Math.PI) / 180));
  let south = clamp(Math.min(...lats) - latMargin, -90, 90);
  let north = clamp(Math.max(...lats) + latMargin, -90, 90);
  let west = clamp(Math.min(...lons) - lonMargin, -180, 180);
  let east = clamp(Math.max(...lons) + lonMargin, -180, 180);
  if (north - south > MAX_LAT_SPAN) {
    const c = (north + south) / 2;
    south = c - MAX_LAT_SPAN / 2;
    north = c + MAX_LAT_SPAN / 2;
  }
  if (east - west > MAX_LON_SPAN) {
    const c = (east + west) / 2;
    west = c - MAX_LON_SPAN / 2;
    east = c + MAX_LON_SPAN / 2;
  }
  const r = (x: number) => Math.round(x * 100) / 100;
  return { south: r(south), north: r(north), west: r(west), east: r(east) };
}

type BinaryFetch = (url: string, init?: any) => Promise<{
  ok: boolean;
  status: number;
  arrayBuffer(): Promise<ArrayBuffer>;
  json(): Promise<any>;
  headers?: { get(name: string): string | null };
}>;

export interface GfsDownloadResult {
  summary: GribSummary;
  cycle?: string;
}

/**
 * Fetch the GFS GRIB for the area (wind, gusts, waves, `hours` ahead) and load it as the
 * offline weather source. Needs a signed-in account and a network connection.
 */
export async function downloadRouteGrib(
  points: GPSCoordinates[],
  options: { hours?: number; fetchImpl?: BinaryFetch } = {}
): Promise<GfsDownloadResult> {
  const hours = Math.min(168, Math.max(24, Math.round(options.hours ?? 120)));
  let area: GribArea | undefined;
  try {
    area = routeGribArea(points);
  } catch (e) {
    throw new GribDownloadError({ kind: 'no-route', cause: e, hours });
  }
  const ctx = { apiUrl: API_URL, area, hours };

  const session = getSession();
  if (!session || !isCloudEnabled()) {
    throw new GribDownloadError({ ...ctx, kind: 'not-signed-in' });
  }
  const query = `south=${area.south}&north=${area.north}&west=${area.west}&east=${area.east}&hours=${hours}`;
  const doFetch: BinaryFetch = options.fetchImpl ?? ((url, init) => fetch(url, init) as any);

  let res: Awaited<ReturnType<BinaryFetch>>;
  try {
    res = await doFetch(`${API_URL}/weather/gfs-grib?${query}`, {
      headers: { Authorization: `Bearer ${session.token}` },
    });
  } catch (e) {
    throw new GribDownloadError({ ...ctx, kind: 'network', cause: e });
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new GribDownloadError({ ...ctx, status: res.status, serverMessage: data?.error || data?.message });
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    throw new GribDownloadError({ ...ctx, kind: 'network', status: res.status, cause: e });
  }
  if (bytes.length === 0) throw new GribDownloadError({ ...ctx, kind: 'empty', status: res.status });

  const cycle = res.headers?.get('X-GFS-Cycle') ?? undefined;
  try {
    const summary = await loadGribBytes(bytes, `NOAA GFS ${cycle ?? ''}`.trim(), 'noaa-gfs');
    return { summary, cycle };
  } catch (e) {
    throw new GribDownloadError({ ...ctx, kind: 'invalid-grib', status: res.status, cause: e });
  }
}
