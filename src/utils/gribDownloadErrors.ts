/**
 * Detailed explanations for a failed "Download GRIB for route" (v3.0 #7).
 *
 * A one-line "GRIB download failed (502)" does not tell a skipper what went wrong or what to do
 * before losing coverage. Each failure is classified (what step failed), explained (why it
 * usually happens) and given a remedy, plus the technical facts (server, area, HTTP status).
 */
import { NOAA_GRIBFILTER_PAGE } from '@sailing-ai/shared';

export type GribFailureKind =
  | 'not-signed-in'
  | 'no-route'
  | 'network'
  | 'bad-request'
  | 'auth'
  | 'not-found'
  | 'rate-limited'
  | 'noaa-unavailable'
  | 'server-error'
  | 'empty'
  | 'invalid-grib'
  | 'direct-on-web'
  | 'unknown';

export interface GribFailureContext {
  kind?: GribFailureKind;
  /** HTTP status from the Sailing AI server */
  status?: number;
  /** The server's own error text */
  serverMessage?: string;
  /** What was thrown (network error, GRIB decoder error...) */
  cause?: unknown;
  /** Server the request went to */
  apiUrl?: string;
  area?: { south: number; north: number; west: number; east: number };
  hours?: number;
  /** NOAA GRIB filter details (v3.1 #9) */
  resolution?: string;
  variables?: string[];
  /** 'direct': fetched from NOAA by the device itself */
  via?: 'server' | 'direct';
  /** NOAA GRIB filter URL of the first step, for a manual download */
  filterUrl?: string;
}

export interface GribFailureExplanation {
  kind: GribFailureKind;
  title: string;
  /** What happened, in plain words */
  what: string;
  /** Why it usually happens */
  why: string;
  /** What to do now */
  fix: string[];
  /** Technical facts for support */
  technical: string[];
}

function causeText(cause: unknown): string {
  if (!cause) return '';
  if (cause instanceof Error) return cause.message || cause.name;
  return String(cause);
}

/** Network failures from fetch: "Failed to fetch" (web), "Network request failed" (React Native)... */
export function isNetworkFailure(cause: unknown): boolean {
  const text = causeText(cause).toLowerCase();
  return (
    cause instanceof TypeError ||
    /failed to fetch|network request failed|networkerror|load failed|econnrefused|enotfound|etimedout|timed? ?out|socket hang up|offline/.test(text)
  );
}

export function classifyGribFailure(ctx: GribFailureContext): GribFailureKind {
  if (ctx.kind) return ctx.kind;
  const s = ctx.status;
  if (s === undefined) return ctx.cause && isNetworkFailure(ctx.cause) ? 'network' : 'unknown';
  if (s === 400 || s === 422) return 'bad-request';
  if (s === 401 || s === 403) return 'auth';
  if (s === 404) return 'not-found';
  if (s === 429) return 'rate-limited';
  if (s === 502 || s === 504) return 'noaa-unavailable';
  if (s >= 500) return 'server-error';
  return 'unknown';
}

const hemi = (v: number, pos: string, neg: string) => `${Math.round(Math.abs(v))}${v >= 0 ? pos : neg}`;

/** Saildocs e-mail request for the same area (works over satellite e-mail too) */
export function saildocsRequest(area?: GribFailureContext['area'], hours = 120): string {
  const box = area
    ? `${hemi(area.north, 'N', 'S')},${hemi(area.south, 'N', 'S')},${hemi(area.west, 'E', 'W')},${hemi(area.east, 'E', 'W')}`
    : '<north>,<south>,<west>,<east>';
  return `send gfs:${box}|1,1|0,3..${Math.min(168, hours)}|WIND,GUST,PRMSL,HTSGW`;
}

function alternatives(ctx: GribFailureContext): string {
  return (
    `Alternative: download it by hand from the NOAA GRIB filter, ${NOAA_GRIBFILTER_PAGE} (pick the newest gfs run, ` +
    `UGRD/VGRD at 10 m above ground, GUST and PRMSL, tick "Sub Region" for the route area, then "Start Download"), ` +
    `or e-mail "${saildocsRequest(ctx.area, ctx.hours)}" to query@saildocs.com; load the file with "Import GRIB file".`
  );
}

export function explainGribFailure(ctx: GribFailureContext): GribFailureExplanation {
  const kind = classifyGribFailure(ctx);
  const ALTERNATIVES = alternatives(ctx);
  const technical: string[] = [];
  if (ctx.apiUrl) technical.push(`Server: ${ctx.apiUrl}`);
  if (ctx.area) {
    technical.push(
      `Area: ${ctx.area.south.toFixed(2)}° to ${ctx.area.north.toFixed(2)}° lat, ${ctx.area.west.toFixed(2)}° to ${ctx.area.east.toFixed(2)}° lon (route + 200 nm)`
    );
  }
  if (ctx.hours) technical.push(`Forecast length: ${ctx.hours} h`);
  if (ctx.resolution) technical.push(`Resolution: ${ctx.resolution.replace('p', '.')}°`);
  if (ctx.variables?.length) technical.push(`Variables: ${ctx.variables.join(', ')}`);
  if (ctx.via) technical.push(`Downloaded by: ${ctx.via === 'direct' ? 'this device, from NOAA' : 'the Sailing AI server'}`);
  if (ctx.filterUrl) technical.push(`NOAA filter: ${ctx.filterUrl}`);
  if (ctx.status !== undefined) technical.push(`HTTP status: ${ctx.status}`);
  if (ctx.serverMessage) technical.push(`Server said: ${ctx.serverMessage}`);
  const cause = causeText(ctx.cause);
  if (cause && cause !== ctx.serverMessage) technical.push(`Error: ${cause}`);

  switch (kind) {
    case 'not-signed-in':
      return {
        kind,
        title: 'GRIB download needs a Sailing AI account',
        what: 'Sign in to a Sailing AI account to download GRIB files: this app is using the demo account or has no cloud session, so the GRIB was not requested.',
        why: 'GRIB files are fetched from NOAA by the Sailing AI server on behalf of signed-in users, so the download is not available in demo / offline mode.',
        fix: ['Sign out and sign in with a Sailing AI account while you have internet.', ALTERNATIVES],
        technical,
      };
    case 'no-route':
      return {
        kind,
        title: 'Start and end points needed',
        what: 'The GRIB area could not be worked out.',
        why: 'The download covers the route plus 200 nm, so the start and end points must be valid positions.',
        fix: ['Enter the Start Point and End Point (or load a saved route), then try again.'],
        technical,
      };
    case 'network':
      return {
        kind,
        title: 'Cannot reach the Sailing AI server',
        what: 'The request for the GRIB never got an answer from the server.',
        why:
          'This device has no internet connection, the server is not running or not reachable at the address configured in the app, or (on Web) the browser blocked the request.',
        fix: [
          'Check the internet connection (Wi-Fi, mobile data or marina network) and try again.',
          `Check that the Sailing AI server is running and reachable at ${ctx.apiUrl ?? 'the configured address'}.`,
          ALTERNATIVES,
        ],
        technical,
      };
    case 'bad-request':
      return {
        kind,
        title: 'The server refused the GRIB area',
        what: 'The server did not accept the requested area or forecast length.',
        why:
          'The area may be too large (more than 40° of latitude or 60° of longitude), cross the antimeridian (180°), or a position may be invalid.',
        fix: ['Check the Start Point, End Point and Plan B ports.', 'For very long passages, download the GRIB in parts along the route.'],
        technical,
      };
    case 'auth':
      return {
        kind,
        title: 'Your session has expired',
        what: 'The server did not accept your sign-in.',
        why: 'Sign-ins expire after a while, or the account was signed out on another device.',
        fix: ['Sign out and sign in again, then download the GRIB.'],
        technical,
      };
    case 'not-found':
      return {
        kind,
        title: 'The server does not offer GRIB downloads',
        what: 'The server answered, but has no GRIB download service.',
        why: 'The Sailing AI server is an older version, or the app points at a different server.',
        fix: ['Update the Sailing AI server to version 2.9 or later.', ALTERNATIVES],
        technical,
      };
    case 'rate-limited':
      return {
        kind,
        title: 'Too many GRIB downloads',
        what: 'The server limits each account to 10 GRIB downloads per hour.',
        why: 'Each download makes many requests to NOAA, which limits how often they may be made.',
        fix: ['Wait up to an hour and try again; the GRIB already loaded stays in use meanwhile.', ALTERNATIVES],
        technical,
      };
    case 'noaa-unavailable':
      return {
        kind,
        title: 'NOAA forecast not available right now',
        what: 'The Sailing AI server could not get the GFS forecast from NOAA (NOMADS).',
        why:
          'NOAA servers are sometimes busy or down for maintenance, or the latest GFS run (published every 6 hours, about 4 hours after 00/06/12/18 UTC) is not complete yet.',
        fix: ['Try again in 15–30 minutes.', ALTERNATIVES],
        technical,
      };
    case 'server-error':
      return {
        kind,
        title: 'The Sailing AI server had an error',
        what: 'The server failed while preparing the GRIB.',
        why: 'An unexpected problem on the server (see the server log for details).',
        fix: ['Try again in a few minutes.', 'If it keeps failing, report it with the details below.', ALTERNATIVES],
        technical,
      };
    case 'empty':
      return {
        kind,
        title: 'The GRIB file was empty',
        what: 'The server answered, but sent no forecast data.',
        why: 'The connection was cut during the download, or NOAA returned no data for the area.',
        fix: ['Try again on a steadier connection.', ALTERNATIVES],
        technical,
      };
    case 'invalid-grib':
      return {
        kind,
        title: 'The downloaded GRIB could not be read',
        what: 'A file was downloaded, but it is not a GRIB this app can read, or holds no wind data for the area.',
        why: 'The download was cut short, or a proxy / captive portal (marina Wi-Fi login page) answered instead of the server.',
        fix: ['Open a web page to finish any Wi-Fi login, then try again.', ALTERNATIVES],
        technical,
      };
    case 'direct-on-web':
      return {
        kind,
        title: 'NOAA does not allow downloads from a web browser',
        what: 'Settings → NOAA GRIB is set to download directly from NOAA, which only works in the phone app.',
        why: 'NOAA NOMADS does not allow web pages to fetch its files (no CORS), so the browser blocks the request.',
        fix: [
          'In Settings → NOAA GRIB, set "Download through" to "Sailing AI server", or use the phone app.',
          ALTERNATIVES,
        ],
        technical,
      };
    default:
      return {
        kind: 'unknown',
        title: 'GRIB download failed',
        what: ctx.serverMessage || cause || 'The GRIB download failed for an unknown reason.',
        why: 'See the details below.',
        fix: ['Try again.', ALTERNATIVES],
        technical,
      };
  }
}

/** The whole explanation as text for an alert or the status bar details */
export function formatGribFailure(e: GribFailureExplanation): string {
  const lines = [e.what, '', `Why: ${e.why}`, '', 'What to do:', ...e.fix.map((f) => `• ${f}`)];
  if (e.technical.length) lines.push('', 'Details:', ...e.technical.map((t) => `  ${t}`));
  return lines.join('\n');
}

/** Error thrown by downloadRouteGrib, carrying the full explanation */
export class GribDownloadError extends Error {
  readonly explanation: GribFailureExplanation;
  constructor(ctx: GribFailureContext) {
    const explanation = explainGribFailure(ctx);
    super(`${explanation.title}: ${explanation.what}`);
    this.name = 'GribDownloadError';
    this.explanation = explanation;
  }
}
