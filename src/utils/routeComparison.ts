/**
 * Compare Routes (v3.1 #10): two passages created with "Auto Create Passage Route", each maybe
 * with a different forecast (NOAA GRIB, Windy or Open-Meteo), side by side with the differences.
 */
import { Route, Waypoint } from '../types/sailing';
import { formatUtc } from './sun';

const SOURCE_NAMES: Record<string, string> = { windy: 'Windy', 'open-meteo': 'Open-Meteo', grib: 'GRIB' };

const pad = (n: number) => String(n).padStart(2, '0');
const ymdHm = (d: Date) =>
  `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;

/**
 * Name of the forecast a route was planned with: the source and its date.
 *  - a NOAA GRIB: "NOAA GRIB 2026-12-08 06Z" (the GFS run)
 *  - another GRIB file: "GRIB <file> 2026-12-08 00:00 UTC" (its first forecast time)
 *  - online: "Windy 2026-12-08 10:15 UTC" / "Open-Meteo ..." (when it was fetched)
 */
export function forecastLabel(
  sources: string[],
  fetchedAt: Date,
  grib?: { name: string; origin?: string; firstTime?: string } | null
): string {
  const parts: string[] = [];
  for (const s of [...new Set(sources)]) {
    if (s === 'grib') {
      const cycle = grib?.name.match(/(\d{4}-\d{2}-\d{2})T(\d{2})Z/);
      if (grib?.origin === 'noaa-gfs' || /NOAA/i.test(grib?.name ?? '')) {
        parts.push(cycle ? `NOAA GRIB ${cycle[1]} ${cycle[2]}Z` : `NOAA GRIB ${ymdHm(fetchedAt)}`);
      } else {
        const first = grib?.firstTime ? new Date(grib.firstTime) : fetchedAt;
        parts.push(`GRIB ${grib?.name ? grib.name.slice(0, 24) + ' ' : ''}${ymdHm(first)}`.trim());
      }
    } else {
      parts.push(`${SOURCE_NAMES[s] ?? s} ${ymdHm(fetchedAt)}`);
    }
  }
  return parts.length ? parts.join(' + ').slice(0, 80) : `No forecast ${ymdHm(fetchedAt)}`;
}

export interface RouteFacts {
  label: string;
  departure?: Date;
  eta?: Date;
  passageHours?: number;
  distanceNm?: number;
  averageSpeedKts?: number;
  waypoints: number;
  engineLegs: number;
  maxWindKts?: number;
  maxWaveM?: number;
  arrivalInDaylight?: boolean;
  legsBeyondForecast?: number;
  heaveTo: boolean;
}

const maxOf = (xs: (number | undefined)[]) => {
  const v = xs.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  return v.length ? Math.max(...v) : undefined;
};

export function routeFacts(r: Route): RouteFacts {
  const p = r.passagePlan;
  const wps: Waypoint[] = r.waypoints ?? [];
  const distance =
    p?.distanceNm ?? (wps.reduce((n, w) => n + (w.legDistance ?? 0), 0) || undefined);
  const hours = p?.passageHours;
  return {
    label: p?.forecastLabel ?? r.name,
    departure: p?.departure ? new Date(p.departure) : r.startDate ? new Date(r.startDate) : undefined,
    eta: p?.eta ? new Date(p.eta) : undefined,
    passageHours: hours,
    distanceNm: distance,
    averageSpeedKts: p?.averageSpeedKts ?? (distance && hours ? distance / hours : undefined),
    waypoints: wps.length,
    engineLegs: wps.filter((w) => w.useEngine).length,
    maxWindKts: maxOf(wps.map((w) => w.weatherForecast?.windSpeed)),
    maxWaveM: maxOf(wps.map((w) => w.weatherForecast?.waveHeight)),
    arrivalInDaylight: p?.arrivalInDaylight,
    legsBeyondForecast: p?.legsBeyondForecast,
    heaveTo: wps.some((w) => (w as any).isHeaveTo),
  };
}

export interface ComparisonRow {
  label: string;
  a: string;
  b: string;
  /** B compared with A, e.g. "+2.5 h"; empty when the same or not comparable */
  difference: string;
  /** The values differ */
  differs: boolean;
}

const num = (v: number | undefined, digits: number, unit: string) => (v === undefined ? '—' : `${v.toFixed(digits)}${unit}`);
const diffNum = (a: number | undefined, b: number | undefined, digits: number, unit: string) => {
  if (a === undefined || b === undefined) return '';
  const d = b - a;
  if (Math.abs(d) < 0.5 * 10 ** -digits) return '';
  return `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(digits)}${unit}`;
};
const diffTime = (a?: Date, b?: Date) => {
  if (!a || !b) return '';
  const h = (b.getTime() - a.getTime()) / 3600000;
  if (Math.abs(h) < 0.05) return '';
  return `${h > 0 ? '+' : '−'}${Math.abs(h).toFixed(1)} h`;
};
const yesNo = (v?: boolean) => (v === undefined ? '—' : v ? 'Yes' : 'No');

/** The table of differences between route A and route B */
export function compareRoutes(a: Route, b: Route): ComparisonRow[] {
  const A = routeFacts(a);
  const B = routeFacts(b);
  const t = (d?: Date) => (d ? formatUtc(d) : '—');
  const rows: ComparisonRow[] = [
    { label: 'Forecast', a: A.label, b: B.label, difference: '', differs: A.label !== B.label },
    { label: 'Departure', a: t(A.departure), b: t(B.departure), difference: diffTime(A.departure, B.departure), differs: false },
    { label: 'ETA', a: t(A.eta), b: t(B.eta), difference: diffTime(A.eta, B.eta), differs: false },
    { label: 'Passage time', a: num(A.passageHours, 1, ' h'), b: num(B.passageHours, 1, ' h'), difference: diffNum(A.passageHours, B.passageHours, 1, ' h'), differs: false },
    { label: 'Distance', a: num(A.distanceNm, 1, ' nm'), b: num(B.distanceNm, 1, ' nm'), difference: diffNum(A.distanceNm, B.distanceNm, 1, ' nm'), differs: false },
    { label: 'Average speed', a: num(A.averageSpeedKts, 1, ' kts'), b: num(B.averageSpeedKts, 1, ' kts'), difference: diffNum(A.averageSpeedKts, B.averageSpeedKts, 1, ' kts'), differs: false },
    { label: 'Max wind on route', a: num(A.maxWindKts, 0, ' kts'), b: num(B.maxWindKts, 0, ' kts'), difference: diffNum(A.maxWindKts, B.maxWindKts, 0, ' kts'), differs: false },
    { label: 'Max waves on route', a: num(A.maxWaveM, 1, ' m'), b: num(B.maxWaveM, 1, ' m'), difference: diffNum(A.maxWaveM, B.maxWaveM, 1, ' m'), differs: false },
    { label: 'Legs under engine', a: String(A.engineLegs), b: String(B.engineLegs), difference: diffNum(A.engineLegs, B.engineLegs, 0, ''), differs: false },
    { label: 'Waypoints', a: String(A.waypoints), b: String(B.waypoints), difference: diffNum(A.waypoints, B.waypoints, 0, ''), differs: false },
    { label: 'Arrival in daylight', a: yesNo(A.arrivalInDaylight), b: yesNo(B.arrivalInDaylight), difference: '', differs: false },
    { label: 'Heave-to needed', a: yesNo(A.heaveTo), b: yesNo(B.heaveTo), difference: '', differs: false },
    {
      label: 'Legs past the forecast',
      a: A.legsBeyondForecast === undefined ? '—' : String(A.legsBeyondForecast),
      b: B.legsBeyondForecast === undefined ? '—' : String(B.legsBeyondForecast),
      difference: diffNum(A.legsBeyondForecast, B.legsBeyondForecast, 0, ''),
      differs: false,
    },
  ];
  for (const r of rows) r.differs = r.a !== r.b;
  return rows;
}
