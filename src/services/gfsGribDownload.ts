/**
 * Download a NOAA GFS GRIB for the route area through the backend (G-27) and keep it on the
 * device as the offline weather source (gribStore). Do this before leaving coverage.
 */
import { API_URL } from '../config/api';
import { GPSCoordinates } from '../types/sailing';
import { getSession, isCloudEnabled } from './session';
import { GribSummary, loadGribBytes } from './gribStore';
import { GribDownloadError } from '../utils/gribDownloadErrors';
import { Platform } from 'react-native';
import {
  GFS_MAX_FORECAST_HOURS,
  GfsResolution,
  GribVariableId,
  latestGfsCycle,
  NoaaGribPlan,
  planNoaaGrib,
  RESOLUTION_LABELS,
} from '../utils/noaaGribFilter';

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
  /** The NOAA GRIB filter plan that was used (v3.1 #9) */
  plan: NoaaGribPlan;
  via: 'server' | 'direct';
}

export interface GribDownloadOptions {
  hours?: number;
  fetchImpl?: BinaryFetch;
  /** NOAA GRIB filter: variables, resolution ('auto' = finest within maxBytes) */
  variables?: GribVariableId[];
  resolution?: GfsResolution | 'auto';
  maxBytes?: number;
  /** server (default): through the Sailing AI server; direct: from NOAA by this device (not on the web) */
  via?: 'server' | 'direct';
  now?: Date;
  /** Override of Platform.OS, for tests */
  platform?: string;
}

/**
 * Fetch the GFS GRIB for the area (wind, gusts, pressure, waves... `hours` ahead, from the NOAA
 * GRIB filter) and load it as the offline weather source.
 *  - through the server: needs a signed-in account and a network connection (works on the web);
 *  - direct: the phone app asks NOAA itself (no account needed; browsers are blocked by NOAA).
 */
export async function downloadRouteGrib(points: GPSCoordinates[], options: GribDownloadOptions = {}): Promise<GfsDownloadResult> {
  const hours = Math.min(GFS_MAX_FORECAST_HOURS, Math.max(24, Math.round(options.hours ?? 120)));
  const via = options.via ?? 'server';
  const now = options.now ?? new Date();
  let area: GribArea | undefined;
  try {
    area = routeGribArea(points);
  } catch (e) {
    throw new GribDownloadError({ kind: 'no-route', cause: e, hours });
  }
  const plan = planNoaaGrib(area, hours, now, { variables: options.variables, resolution: options.resolution, maxBytes: options.maxBytes });
  const ctx = {
    apiUrl: via === 'server' ? API_URL : undefined,
    area,
    hours,
    resolution: plan.resolution,
    variables: plan.variables,
    via,
    filterUrl: plan.urls[0],
  };
  const doFetch: BinaryFetch = options.fetchImpl ?? ((url, init) => fetch(url, init) as any);

  if (via === 'direct') {
    if ((options.platform ?? Platform.OS) === 'web') throw new GribDownloadError({ ...ctx, kind: 'direct-on-web' });
    return downloadDirect(plan, ctx, doFetch, now);
  }

  const session = getSession();
  if (!session || !isCloudEnabled()) {
    throw new GribDownloadError({ ...ctx, kind: 'not-signed-in' });
  }
  const query =
    `south=${area.south}&north=${area.north}&west=${area.west}&east=${area.east}&hours=${hours}` +
    `&res=${plan.resolution}&vars=${plan.variables.join(',')}`;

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
    const summary = await loadGribBytes(bytes, `NOAA GFS ${RESOLUTION_LABELS[plan.resolution]} ${cycle ?? ''}`.trim(), 'noaa-gfs');
    return { summary, cycle, plan, via };
  } catch (e) {
    throw new GribDownloadError({ ...ctx, kind: 'invalid-grib', status: res.status, cause: e });
  }
}

const isGribBytes = (b: Uint8Array) => b.length > 16 && b[0] === 0x47 && b[1] === 0x52 && b[2] === 0x49 && b[3] === 0x42; // "GRIB"

/** The phone app fetches every filter URL from NOAA itself, newest published run first */
async function downloadDirect(plan: NoaaGribPlan, ctx: any, doFetch: BinaryFetch, now: Date): Promise<GfsDownloadResult> {
  const get = async (url: string): Promise<Uint8Array | null> => {
    try {
      const r = await doFetch(url);
      if (!r.ok) return null;
      const b = new Uint8Array(await r.arrayBuffer());
      return isGribBytes(b) ? b : null; // NOMADS answers some errors with an HTML page
    } catch {
      return null;
    }
  };
  for (let back = 0; back < 4; back++) {
    const cycle = latestGfsCycle(now, back);
    const p = planNoaaGrib(plan.area, plan.hours, new Date(now.getTime() - back * 6 * 3600000), {
      variables: plan.variables,
      resolution: plan.resolution,
    });
    const first = await get(p.urls[0]);
    if (!first) continue; // this run isn't published yet: try the one before
    const parts: Uint8Array[] = [first];
    // A few at a time: NOAA asks users to keep request rates low
    for (let i = 1; i < p.urls.length; i += 3) {
      const got = await Promise.all(p.urls.slice(i, i + 3).map(get));
      for (const g of got) if (g) parts.push(g);
    }
    const total = parts.reduce((n, x) => n + x.length, 0);
    const bytes = new Uint8Array(total);
    let o = 0;
    for (const x of parts) {
      bytes.set(x, o);
      o += x.length;
    }
    const cycleText = `${cycle.ymd.slice(0, 4)}-${cycle.ymd.slice(4, 6)}-${cycle.ymd.slice(6)}T${cycle.hh}Z`;
    try {
      const summary = await loadGribBytes(bytes, `NOAA GFS ${RESOLUTION_LABELS[p.resolution]} ${cycleText}`, 'noaa-gfs');
      return { summary, cycle: cycleText, plan: p, via: 'direct' };
    } catch (e) {
      throw new GribDownloadError({ ...ctx, kind: 'invalid-grib', cause: e });
    }
  }
  throw new GribDownloadError({ ...ctx, kind: 'noaa-unavailable' });
}
