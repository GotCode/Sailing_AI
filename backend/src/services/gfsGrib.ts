/**
 * NOAA GFS GRIB download for a route area (G-27).
 *
 * The app can't call NOAA NOMADS from a browser (no CORS), so the API fetches the 10 m wind,
 * surface gusts (GFS 1°) and significant wave height (GFS-Wave 0.25°) for the route's bounding
 * box plus a margin, for each forecast step, and returns them as one GRIB2 file. The app keeps
 * that file on the device and uses it offline (src/services/gribStore.ts).
 *
 * NOAA asks users of NOMADS to keep request rates low, so steps are fetched a few at a time
 * and results are cached for an hour.
 */

import {
  GFS_MAX_FORECAST_HOURS,
  GfsResolution,
  gfsFilterUrl,
  gfsForecastSteps,
  GRIB_VARIABLES,
  GribVariableId,
} from '../shared/noaaGribFilter';

export const NOMADS_BASE_URL = 'https://nomads.ncep.noaa.gov/cgi-bin';
/** Without `res` (apps before 3.1): GFS 1°, wind and gusts, up to 168 h */
export const GFS_MAX_HOURS = 168;
/** With `res` (v3.1 NOAA GRIB filter): up to the 384 h of the GFS run */
export const GFS_FILTER_MAX_HOURS = GFS_MAX_FORECAST_HOURS;
const RESOLUTIONS: GfsResolution[] = ['0p25', '0p50', '1p00'];
export const GFS_MAX_LAT_SPAN = 40;
export const GFS_MAX_LON_SPAN = 60;
/** NOMADS publishes a cycle about 3.5-5 hours after its nominal time. */
const CYCLE_AVAILABILITY_HOURS = 5;
const CONCURRENCY = 3;
const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 20;

export type GribFetch = (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

export interface GfsRequest {
  south: number;
  north: number;
  west: number;
  east: number;
  hours: number;
  waves: boolean;
  /** v3.1: NOAA GRIB filter resolution and variables (see shared/noaaGribFilter.ts) */
  resolution?: GfsResolution;
  variables?: GribVariableId[];
}

export interface GfsResult {
  data: Buffer;
  cycle: string; // e.g. "2026-12-06T12Z"
  steps: number; // forecast steps with wind
  waveSteps: number;
  missingSteps: number[];
}

export class GfsUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GfsUnavailableError';
  }
}

/** Forecast hours: every 3 h for the first 48 h, then every 6 h. */
export function forecastSteps(hours: number): number[] {
  const steps: number[] = [];
  for (let h = 0; h <= Math.min(hours, 48); h += 3) steps.push(h);
  for (let h = 54; h <= hours; h += 6) steps.push(h);
  return steps;
}

/** The latest cycles that may be published, newest first. */
export function candidateCycles(now: Date, count = 4): Date[] {
  const t = new Date(now.getTime() - CYCLE_AVAILABILITY_HOURS * 3600000);
  const base = Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), Math.floor(t.getUTCHours() / 6) * 6);
  return Array.from({ length: count }, (_, k) => new Date(base - k * 6 * 3600000));
}

function cycleParts(cycle: Date) {
  const ymd = `${cycle.getUTCFullYear()}${String(cycle.getUTCMonth() + 1).padStart(2, '0')}${String(cycle.getUTCDate()).padStart(2, '0')}`;
  const hh = String(cycle.getUTCHours()).padStart(2, '0');
  return { ymd, hh };
}

function area(req: GfsRequest): string {
  const f = (x: number) => x.toFixed(2);
  return `subregion=&toplat=${f(req.north)}&bottomlat=${f(req.south)}&leftlon=${f(req.west)}&rightlon=${f(req.east)}`;
}

export function windUrl(cycle: Date, step: number, req: GfsRequest): string {
  const { ymd, hh } = cycleParts(cycle);
  if (req.resolution) {
    const url = gfsFilterUrl({ ymd, hh }, step, req, req.resolution, req.variables ?? ['wind', 'gust']);
    if (url) return url;
  }
  const fff = String(step).padStart(3, '0');
  return (
    `${NOMADS_BASE_URL}/filter_gfs_1p00.pl?dir=%2Fgfs.${ymd}%2F${hh}%2Fatmos&file=gfs.t${hh}z.pgrb2.1p00.f${fff}` +
    `&var_UGRD=on&var_VGRD=on&var_GUST=on&lev_10_m_above_ground=on&lev_surface=on&${area(req)}`
  );
}

export function waveUrl(cycle: Date, step: number, req: GfsRequest): string {
  const { ymd, hh } = cycleParts(cycle);
  const fff = String(step).padStart(3, '0');
  return (
    `${NOMADS_BASE_URL}/filter_gfswave.pl?dir=%2Fgfs.${ymd}%2F${hh}%2Fwave%2Fgridded&file=gfswave.t${hh}z.global.0p25.f${fff}.grib2` +
    `&var_HTSGW=on&lev_surface=on&${area(req)}`
  );
}

function isGrib(buf: Buffer): boolean {
  return buf.length > 16 && buf.subarray(0, 4).toString('latin1') === 'GRIB';
}

async function fetchGrib(fetcher: GribFetch, url: string): Promise<Buffer | null> {
  try {
    const res = await fetcher(url);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    // NOMADS answers some errors with an HTML page and status 200
    return isGrib(buf) ? buf : null;
  } catch {
    return null;
  }
}

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

/** Validates and normalises a request; returns an error message or the request. */
export function validateGfsRequest(q: Record<string, unknown>): GfsRequest | string {
  const num = (k: string) => (q[k] === undefined || q[k] === '' ? NaN : Number(q[k]));
  const south = num('south');
  const north = num('north');
  const west = num('west');
  const east = num('east');
  const hours = q.hours === undefined ? 120 : num('hours');
  const res = q.res === undefined || q.res === '' ? undefined : String(q.res);
  if (res !== undefined && !RESOLUTIONS.includes(res as GfsResolution)) return `res must be one of ${RESOLUTIONS.join(', ')}`;
  const known = new Set(GRIB_VARIABLES.map((v) => v.id));
  let variables: GribVariableId[] | undefined;
  if (q.vars !== undefined && q.vars !== '') {
    const list = String(q.vars).split(',').map((v) => v.trim()).filter(Boolean);
    const unknown = list.filter((v) => !known.has(v as GribVariableId));
    if (unknown.length) return `Unknown GRIB variable(s): ${unknown.join(', ')}`;
    variables = list as GribVariableId[];
    if (!variables.includes('wind')) variables.unshift('wind');
  }
  const maxHours = res ? GFS_FILTER_MAX_HOURS : GFS_MAX_HOURS;
  if (![south, north, west, east].every(Number.isFinite)) return 'south, north, west and east are required numbers';
  if (south < -90 || north > 90 || south >= north) return 'south and north must be latitudes with south < north';
  if (west < -180 || east > 180 || west >= east) return 'west and east must be longitudes (-180..180) with west < east';
  if (north - south > GFS_MAX_LAT_SPAN || east - west > GFS_MAX_LON_SPAN) {
    return `Area too large (at most ${GFS_MAX_LAT_SPAN}° of latitude by ${GFS_MAX_LON_SPAN}° of longitude)`;
  }
  if (!Number.isFinite(hours) || hours < 0 || hours > maxHours) return `hours must be 0-${maxHours}`;
  const wavesParam = q.waves !== 'false' && q.waves !== '0';
  const waves = variables ? variables.includes('waves') && wavesParam : wavesParam;
  return {
    south,
    north,
    west,
    east,
    hours: Math.round(hours),
    waves,
    ...(res ? { resolution: res as GfsResolution } : {}),
    ...(variables ? { variables } : {}),
  };
}

const cache = new Map<string, { at: number; result: GfsResult }>();
let defaultFetcher: GribFetch | null = null;

/** Test hook: replace the HTTP client used when none is passed (null restores fetch). */
export function setGfsFetcher(fetcher: GribFetch | null): void {
  defaultFetcher = fetcher;
}

export function clearGfsCache(): void {
  cache.clear();
}

export async function downloadGfsGrib(
  req: GfsRequest,
  options: { fetcher?: GribFetch; now?: Date } = {}
): Promise<GfsResult> {
  const fetcher: GribFetch = options.fetcher ?? defaultFetcher ?? ((url) => fetch(url, { signal: AbortSignal.timeout(60000) }) as any);
  const now = options.now ?? new Date();

  for (const cycle of candidateCycles(now)) {
    const key = `${cycle.toISOString()}|${req.south},${req.north},${req.west},${req.east}|${req.hours}|${req.waves}|${req.resolution ?? ''}|${(req.variables ?? []).join(',')}`;
    const hit = cache.get(key);
    if (hit && now.getTime() - hit.at < CACHE_TTL_MS) return hit.result;

    // Is this cycle published? (the first step is small)
    const first = await fetchGrib(fetcher, windUrl(cycle, 0, req));
    if (!first) continue;

    const steps = req.resolution ? gfsForecastSteps(req.hours) : forecastSteps(req.hours);
    const wind = await mapLimited(steps.slice(1), CONCURRENCY, (s) => fetchGrib(fetcher, windUrl(cycle, s, req)));
    const windParts = [first, ...wind];
    const waveParts = req.waves ? await mapLimited(steps, CONCURRENCY, (s) => fetchGrib(fetcher, waveUrl(cycle, s, req))) : [];

    const missingSteps = steps.filter((_, i) => !windParts[i]);
    const parts = [...windParts, ...waveParts].filter((p): p is Buffer => !!p);
    const { ymd, hh } = cycleParts(cycle);
    const result: GfsResult = {
      data: Buffer.concat(parts), // GRIB files are concatenations of messages
      cycle: `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}T${hh}Z`,
      steps: windParts.filter(Boolean).length,
      waveSteps: waveParts.filter(Boolean).length,
      missingSteps,
    };
    if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
    cache.set(key, { at: now.getTime(), result });
    return result;
  }
  throw new GfsUnavailableError('NOAA GFS data is not available right now (NOMADS did not return a recent forecast cycle)');
}
