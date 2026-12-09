/**
 * Storm and hurricane warnings for the route from the US National Weather Service (v3.1 #8).
 *
 * The NWS API (https://api.weather.gov/alerts/active?point=lat,lon) returns the active alerts
 * whose zones contain a position, as GeoJSON features. The route is sampled at a few points;
 * the features are filtered by properties.event (Hurricane Warning, Severe Thunderstorm
 * Warning, Gale Warning, ...) or properties.severity (Extreme / Severe).
 *
 * NWS covers the United States and its coastal and offshore marine zones only: elsewhere no
 * alerts are returned, which does not mean there is no storm.
 *
 * The server's passage agent uses an identical copy (backend/src/shared/nwsAlerts.ts; a test keeps them equal).
 */

export const NWS_ALERTS_URL = 'https://api.weather.gov/alerts/active';

/** Alert types that matter at sea */
export const STORM_EVENTS = [
  'Hurricane Warning',
  'Hurricane Watch',
  'Hurricane Force Wind Warning',
  'Hurricane Force Wind Watch',
  'Typhoon Warning',
  'Typhoon Watch',
  'Tropical Storm Warning',
  'Tropical Storm Watch',
  'Storm Warning',
  'Storm Watch',
  'Storm Surge Warning',
  'Storm Surge Watch',
  'Gale Warning',
  'Gale Watch',
  'Special Marine Warning',
  'Severe Thunderstorm Warning',
  'Severe Thunderstorm Watch',
  'Extreme Wind Warning',
  'Tornado Warning',
  'High Wind Warning',
  'Hazardous Seas Warning',
];

/** Severities reported whatever the event */
export const STORM_SEVERITIES = ['Extreme', 'Severe'];

/** Hurricane-type warnings: the check then runs every hour */
export const HURRICANE_EVENT = /hurricane|typhoon|tropical storm/i;

/** How often to check: every N hours from Settings (default 12), every hour during a hurricane warning */
export const DEFAULT_STORM_CHECK_HOURS = 12;
export const HURRICANE_CHECK_HOURS = 1;

export interface StormAlert {
  id: string;
  event: string;
  severity: string;
  urgency?: string;
  headline: string;
  areaDesc: string;
  onset?: string;
  expires?: string;
  senderName?: string;
  instruction?: string;
  hurricane: boolean;
}

export interface NwsFeature {
  id?: string;
  properties?: Record<string, any>;
}

export function isStormFeature(f: NwsFeature, events: string[] = STORM_EVENTS, severities: string[] = STORM_SEVERITIES): boolean {
  const p = f.properties ?? {};
  if (p.status && p.status !== 'Actual') return false; // tests and exercises
  if (p.messageType === 'Cancel') return false;
  const event = String(p.event ?? '');
  return events.some((e) => e.toLowerCase() === event.toLowerCase()) || severities.includes(String(p.severity ?? ''));
}

export function toStormAlert(f: NwsFeature): StormAlert {
  const p = f.properties ?? {};
  const event = String(p.event ?? 'Alert');
  return {
    id: String(p.id ?? f.id ?? `${event}-${p.onset ?? ''}`),
    event,
    severity: String(p.severity ?? 'Unknown'),
    urgency: p.urgency,
    headline: String(p.headline ?? event),
    areaDesc: String(p.areaDesc ?? ''),
    onset: p.onset ?? p.effective,
    expires: p.ends ?? p.expires,
    senderName: p.senderName,
    instruction: p.instruction ?? undefined,
    hurricane: HURRICANE_EVENT.test(event),
  };
}

/** Storm alerts from NWS responses (one per sampled point), without duplicates, worst first */
export function stormAlertsFromResponses(responses: { features?: NwsFeature[] }[]): StormAlert[] {
  const byId = new Map<string, StormAlert>();
  for (const r of responses) for (const f of r?.features ?? []) if (isStormFeature(f)) {
    const a = toStormAlert(f);
    byId.set(a.id, a);
  }
  const rank = (a: StormAlert) => (a.hurricane ? 0 : a.severity === 'Extreme' ? 1 : a.severity === 'Severe' ? 2 : 3);
  return [...byId.values()].sort((a, b) => rank(a) - rank(b));
}

/** Up to `max` points along the route (start and end always), rounded to 4 decimals as NWS asks */
export function sampleRoutePoints(points: { latitude: number; longitude: number }[], max = 8): { latitude: number; longitude: number }[] {
  if (points.length <= max) return points.map(round4);
  const out: { latitude: number; longitude: number }[] = [];
  for (let k = 0; k < max; k++) out.push(round4(points[Math.round((k * (points.length - 1)) / (max - 1))]));
  return out;
}
const round4 = (p: { latitude: number; longitude: number }) => ({
  latitude: Math.round(p.latitude * 10000) / 10000,
  longitude: Math.round(p.longitude * 10000) / 10000,
});

export function nwsPointUrl(p: { latitude: number; longitude: number }): string {
  return `${NWS_ALERTS_URL}?status=actual&point=${p.latitude},${p.longitude}`;
}

/** Hours until the next check: hourly while a hurricane-type warning is active for the region */
export function nextStormCheckHours(alerts: StormAlert[], settingHours: number = DEFAULT_STORM_CHECK_HOURS): number {
  if (alerts.some((a) => a.hurricane)) return HURRICANE_CHECK_HOURS;
  return Math.min(168, Math.max(1, Math.round(settingHours)));
}

/** Rough test: is the position within the NWS area (US land, coastal and offshore waters, incl. Hawaii, Alaska, Guam, Puerto Rico)? */
export function inNwsCoverage(p: { latitude: number; longitude: number }): boolean {
  const { latitude: la, longitude: lo } = p;
  const box = (s: number, n: number, w: number, e: number) => la >= s && la <= n && lo >= w && lo <= e;
  return (
    box(0, 50, -100, -35) || // Atlantic, Gulf of Mexico, Caribbean (NHC high seas)
    box(0, 50, -180, -100) || // Eastern / Central Pacific, Hawaii
    box(50, 75, -180, -125) || // Alaska
    box(0, 25, 130, 180) // Guam, Marianas, western Pacific
  );
}
