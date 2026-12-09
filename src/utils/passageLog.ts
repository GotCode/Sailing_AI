/**
 * Passage log (v3.0 #11): what the Monitor Agent's Passage Auto Logging records every hour.
 *
 * Each entry holds the time, GPS position, true wind, speed over ground, depth, heading, VMG
 * towards the destination, and apparent wind (AWS / AWA). Entries are written one per line to
 * the log file "<passage>-<date>.log" as comma-separated values with a header, so the file opens
 * in any text editor or spreadsheet.
 */
import { GPSCoordinates } from '../types/sailing';
import { calculateBearing, calculateDistance } from './sailingCalculations';

export interface PassageLogEntry {
  /** ISO time (UTC) */
  time: string;
  latitude: number;
  longitude: number;
  /** True wind speed (knots) */
  twsKts: number | null;
  /** True wind direction, where it blows from (degrees true) */
  twdDeg: number | null;
  /** Speed over ground (knots) */
  sogKts: number | null;
  /** Depth below the transducer (metres); null without a depth sounder */
  depthM: number | null;
  /** Heading (degrees true) */
  headingDeg: number | null;
  /** Velocity made good towards the destination (knots) */
  vmgKts: number | null;
  /** Apparent wind speed (knots) */
  awsKts: number | null;
  /** Apparent wind angle, -180..180 (negative = port) */
  awaDeg: number | null;
  /** Where the wind came from: instrument, forecast (GRIB / Windy / Open-Meteo) or none */
  windSource: string;
  /** Distance still to go (nm) */
  dtgNm: number | null;
}

export interface LogReading {
  time: Date;
  position: GPSCoordinates;
  sogKts?: number | null;
  headingDeg?: number | null;
  depthM?: number | null;
  wind?: { speedKts: number; directionDeg: number; source: string } | null;
  destination?: GPSCoordinates | null;
}

export const LOG_COLUMNS = [
  'time_utc',
  'latitude',
  'longitude',
  'tws_kts',
  'twd_deg',
  'sog_kts',
  'depth_m',
  'heading_deg',
  'vmg_kts',
  'aws_kts',
  'awa_deg',
  'wind_source',
  'dtg_nm',
] as const;

export const LOG_HEADER = LOG_COLUMNS.join(',');

/** Default Passage Auto Logging interval: every hour */
export const DEFAULT_LOG_INTERVAL_MIN = 60;

/** The passage is complete within this distance of the destination (nm) */
export const ARRIVAL_RADIUS_NM = 0.5;

const finite = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
const norm360 = (a: number) => ((a % 360) + 360) % 360;
/** Signed angle -180..180 */
const norm180 = (a: number) => {
  const x = norm360(a);
  return x > 180 ? x - 360 : x;
};
const round = (v: number, dp: number) => Math.round(v * 10 ** dp) / 10 ** dp;

/**
 * Apparent wind from true wind and boat motion.
 * twaDeg: true wind angle relative to the bow, -180..180 (0 = head to wind).
 */
export function apparentWind(twsKts: number, twaDeg: number, boatSpeedKts: number): { awsKts: number; awaDeg: number } {
  const twa = (twaDeg * Math.PI) / 180;
  // Wind felt on board, in the boat frame: x = forward component of the wind coming at the bow
  const x = twsKts * Math.cos(twa) + boatSpeedKts;
  const y = twsKts * Math.sin(twa);
  const awsKts = Math.sqrt(x * x + y * y);
  const awaDeg = awsKts < 1e-9 ? 0 : (Math.atan2(y, x) * 180) / Math.PI;
  return { awsKts, awaDeg };
}

/** Builds one log entry from the readings available (missing readings are left empty). */
export function buildLogEntry(r: LogReading): PassageLogEntry {
  const heading = finite(r.headingDeg) ? norm360(r.headingDeg) : null;
  const sog = finite(r.sogKts) ? Math.max(0, r.sogKts) : null;
  const tws = r.wind && finite(r.wind.speedKts) ? r.wind.speedKts : null;
  const twd = r.wind && finite(r.wind.directionDeg) ? norm360(r.wind.directionDeg) : null;

  let vmg: number | null = null;
  let dtg: number | null = null;
  if (r.destination) {
    dtg = calculateDistance(r.position, r.destination);
    if (sog !== null && heading !== null) {
      const bearing = calculateBearing(r.position, r.destination);
      vmg = sog * Math.cos(((heading - bearing) * Math.PI) / 180);
    }
  }

  let aws: number | null = null;
  let awa: number | null = null;
  if (tws !== null && twd !== null && heading !== null) {
    const twa = norm180(twd - heading);
    const a = apparentWind(tws, twa, sog ?? 0);
    aws = a.awsKts;
    awa = norm180(a.awaDeg);
  }

  return {
    time: r.time.toISOString(),
    latitude: round(r.position.latitude, 6),
    longitude: round(r.position.longitude, 6),
    twsKts: tws === null ? null : round(tws, 1),
    twdDeg: twd === null ? null : Math.round(twd) % 360,
    sogKts: sog === null ? null : round(sog, 1),
    depthM: finite(r.depthM) ? round(r.depthM, 1) : null,
    headingDeg: heading === null ? null : Math.round(heading) % 360,
    vmgKts: vmg === null ? null : round(vmg, 1),
    awsKts: aws === null ? null : round(aws, 1),
    awaDeg: awa === null ? null : Math.round(awa),
    windSource: r.wind ? r.wind.source : 'none',
    dtgNm: dtg === null ? null : round(dtg, 1),
  };
}

const cell = (v: number | string | null) => (v === null ? '' : String(v).replace(/[,\r\n]/g, ' '));

export function formatLogLine(e: PassageLogEntry): string {
  return [
    e.time,
    e.latitude,
    e.longitude,
    e.twsKts,
    e.twdDeg,
    e.sogKts,
    e.depthM,
    e.headingDeg,
    e.vmgKts,
    e.awsKts,
    e.awaDeg,
    e.windSource,
    e.dtgNm,
  ]
    .map(cell)
    .join(',');
}

const num = (s: string | undefined): number | null => {
  if (s === undefined || s.trim() === '') return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
};

/** Reads the entries back from a log file's text (header and bad lines are skipped). */
export function parseLogText(text: string): PassageLogEntry[] {
  const entries: PassageLogEntry[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('time_utc') || line.startsWith('#')) continue;
    const c = line.split(',');
    const lat = num(c[1]);
    const lon = num(c[2]);
    if (!c[0] || Number.isNaN(Date.parse(c[0])) || lat === null || lon === null) continue;
    entries.push({
      time: c[0],
      latitude: lat,
      longitude: lon,
      twsKts: num(c[3]),
      twdDeg: num(c[4]),
      sogKts: num(c[5]),
      depthM: num(c[6]),
      headingDeg: num(c[7]),
      vmgKts: num(c[8]),
      awsKts: num(c[9]),
      awaDeg: num(c[10]),
      windSource: c[11]?.trim() || 'none',
      dtgNm: num(c[12]),
    });
  }
  return entries;
}

/** The newest `count` entries, newest first (for the "Passage Log Entry" table) */
export function recentEntries(entries: PassageLogEntry[], count = 5): PassageLogEntry[] {
  return [...entries].sort((a, b) => Date.parse(b.time) - Date.parse(a.time)).slice(0, count);
}

/** Passage name made safe for a file name */
export function safePassageName(name: string): string {
  const cleaned = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/→|->/g, '-')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_*-_*/g, '-')
    .replace(/_+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '');
  return (cleaned || 'passage').slice(0, 60);
}

/** "<passage>-<date>.log", the date being the day logging started (UTC) */
export function logFileName(passageName: string, date: Date): string {
  return `${safePassageName(passageName)}-${date.toISOString().slice(0, 10)}.log`;
}

/** The passage is complete once the boat is within ARRIVAL_RADIUS_NM of the destination */
export function isPassageComplete(
  position: GPSCoordinates | null | undefined,
  destination: GPSCoordinates | null | undefined,
  radiusNm: number = ARRIVAL_RADIUS_NM
): boolean {
  if (!position || !destination) return false;
  return calculateDistance(position, destination) <= radiusNm;
}

/** Milliseconds until the next entry is due */
export function msUntilNextEntry(lastEntryTime: Date | null, now: Date, intervalMin: number = DEFAULT_LOG_INTERVAL_MIN): number {
  if (!lastEntryTime) return 0;
  const due = lastEntryTime.getTime() + Math.max(1, intervalMin) * 60000;
  return Math.max(0, due - now.getTime());
}
