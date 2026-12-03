// Pure analysis functions for the weather monitoring agent (no I/O, easy to test).

import { distanceNm, formatCoordsDM, intermediatePoint } from './geo';
import { evaluateStormTactic } from './stormTactic';
import { daylightStatus } from './sun';
import {
  ForecastPoint,
  LatLon,
  MonitorAlert,
  MonitorWaypoint,
  MonitoringSettings,
  PassageSummary,
  SEVERITY_RANK,
  AlertSeverity,
} from './types';

export const STORM_WIND_KNOTS = 40;
export const SQUALL_GUST_SPREAD_KNOTS = 15;
export const STORM_HANDLING_WIND_KNOTS = 25;
export const ASSUMED_SPEED_KNOTS = 6;
const MAX_PLAUSIBLE_SPEED_KNOTS = 30;
const MIN_MOVING_SPEED_KNOTS = 0.5;

export interface CheckPoint {
  /** Stable across checks while the boat moves, so alerts are not re-sent for the same place. */
  key: string;
  label: string;
  location: LatLon;
  /** Distance along the route from the boat, nautical miles. */
  distanceNm: number;
}

export function formatUtc(date: Date): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${months[date.getUTCMonth()]} ${date.getUTCDate()} ${hh}:${mm} UTC`;
}

export function remainingWaypoints(waypoints: MonitorWaypoint[]): MonitorWaypoint[] {
  return waypoints.filter((wp) => !wp.arrived).sort((a, b) => a.order - b.order);
}

/** Distance from the boat through every remaining waypoint, in nautical miles. */
export function routeDistanceNm(position: LatLon, remaining: MonitorWaypoint[]): number {
  let total = 0;
  let previous: LatLon = position;
  for (const wp of remaining) {
    total += distanceNm(previous, wp);
    previous = wp;
  }
  return total;
}

/**
 * Points to check: the boat, every remaining waypoint, and points every `spacingNm`
 * along each remaining leg. Leg points are measured back from the waypoint they lead to,
 * so their keys stay the same as the boat advances.
 */
export function buildCheckPoints(
  position: LatLon,
  remaining: MonitorWaypoint[],
  spacingNm = 50,
  maxPoints = 20
): CheckPoint[] {
  const points: CheckPoint[] = [
    { key: 'boat', label: 'your position', location: position, distanceNm: 0 },
  ];
  let previous: LatLon = position;
  let cumulative = 0;

  for (const wp of remaining) {
    const leg = distanceNm(previous, wp);
    const legPoints: CheckPoint[] = [];
    // Skip leg points that would sit within a quarter spacing of the leg start.
    for (let k = 1; k * spacingNm < leg - spacingNm * 0.25; k++) {
      const back = k * spacingNm;
      legPoints.push({
        key: `leg:${wp.id}:${k}`,
        label: `${back} nm before ${wp.name}`,
        location: intermediatePoint(previous, wp, 1 - back / leg),
        distanceNm: cumulative + leg - back,
      });
    }
    points.push(...legPoints.reverse());
    points.push({ key: `wp:${wp.id}`, label: wp.name, location: { latitude: wp.latitude, longitude: wp.longitude }, distanceNm: cumulative + leg });
    cumulative += leg;
    previous = wp;
  }

  if (points.length <= maxPoints) return points;

  // Too many points: keep the boat and destination, then sample evenly in between,
  // preferring waypoints over leg points.
  const keep = new Set<number>([0, points.length - 1]);
  const waypointIdx = points.map((p, i) => (p.key.startsWith('wp:') ? i : -1)).filter((i) => i >= 0);
  const evenly = (indices: number[], slots: number) => {
    if (slots <= 0 || indices.length === 0) return;
    const step = indices.length / slots;
    for (let s = 0; s < slots && keep.size < maxPoints; s++) keep.add(indices[Math.floor(s * step)]);
  };
  evenly(waypointIdx, maxPoints - keep.size);
  const rest = points.map((_, i) => i).filter((i) => !keep.has(i));
  evenly(rest, maxPoints - keep.size);
  return [...keep].sort((a, b) => a - b).map((i) => points[i]);
}

export function severityFor(value: number, threshold: number): AlertSeverity {
  const ratio = value / threshold;
  if (ratio >= 2.0) return 'critical';
  if (ratio >= 1.5) return 'high';
  if (ratio >= 1.2) return 'medium';
  return 'low';
}

const maxBy = <T>(items: T[], score: (item: T) => number): T | undefined =>
  items.reduce<T | undefined>((best, item) => (best === undefined || score(item) > score(best) ? item : best), undefined);

/** One alert per type at this point, using the worst forecast value and when it starts. */
export function evaluatePoint(
  point: CheckPoint,
  forecasts: ForecastPoint[],
  settings: MonitoringSettings
): MonitorAlert[] {
  if (forecasts.length === 0) return [];
  const alerts: MonitorAlert[] = [];
  const where = `${point.label} ${formatCoordsDM(point.location)}`;
  const base = { location: point.location, locationLabel: point.label, distanceNm: Math.round(point.distanceNm) };

  const peakWind = maxBy(forecasts, (f) => f.windSpeed)!;
  const isStorm = settings.avoidStorms && peakWind.windSpeed > STORM_WIND_KNOTS;

  if (isStorm) {
    const starts = forecasts.find((f) => f.windSpeed > STORM_WIND_KNOTS)!;
    const waves = peakWind.waveHeight !== null ? `, ${peakWind.waveHeight.toFixed(1)} m waves` : '';
    alerts.push({
      ...base,
      key: `storm:${point.key}`,
      type: 'storm',
      severity: 'critical',
      startsAt: starts.timestamp,
      peakAt: peakWind.timestamp,
      message: `Storm-force wind up to ${peakWind.windSpeed.toFixed(0)} kts${waves} at ${where} from ${formatUtc(starts.timestamp)}`,
      recommendation: 'Avoid this area. Seek an alternative route or safe harbour.',
    });
  } else if (peakWind.windSpeed > settings.maxWindSpeed) {
    // A storm alert already covers high wind at this point.
    const starts = forecasts.find((f) => f.windSpeed > settings.maxWindSpeed)!;
    alerts.push({
      ...base,
      key: `high_wind:${point.key}`,
      type: 'high_wind',
      severity: severityFor(peakWind.windSpeed, settings.maxWindSpeed),
      startsAt: starts.timestamp,
      peakAt: peakWind.timestamp,
      message: `Wind up to ${peakWind.windSpeed.toFixed(0)} kts at ${where} from ${formatUtc(starts.timestamp)}`,
      recommendation: 'Consider delaying departure or altering course.',
    });
  }

  const withWaves = forecasts.filter((f) => f.waveHeight !== null);
  const peakWave = maxBy(withWaves, (f) => f.waveHeight as number);
  if (peakWave && (peakWave.waveHeight as number) > settings.maxWaveHeight) {
    const starts = withWaves.find((f) => (f.waveHeight as number) > settings.maxWaveHeight)!;
    alerts.push({
      ...base,
      key: `high_waves:${point.key}`,
      type: 'high_waves',
      severity: severityFor(peakWave.waveHeight as number, settings.maxWaveHeight),
      startsAt: starts.timestamp,
      peakAt: peakWave.timestamp,
      message: `Waves up to ${(peakWave.waveHeight as number).toFixed(1)} m at ${where} from ${formatUtc(starts.timestamp)}`,
      recommendation: 'Seek shelter or wait for conditions to improve.',
    });
  }

  const peakSquall = maxBy(forecasts, (f) => f.gustSpeed - f.windSpeed)!;
  if (peakSquall.gustSpeed - peakSquall.windSpeed > SQUALL_GUST_SPREAD_KNOTS) {
    alerts.push({
      ...base,
      key: `squall:${point.key}`,
      type: 'squall',
      severity: 'high',
      startsAt: peakSquall.timestamp,
      peakAt: peakSquall.timestamp,
      message: `Squalls likely: gusts to ${peakSquall.gustSpeed.toFixed(0)} kts (mean ${peakSquall.windSpeed.toFixed(0)} kts) at ${where} around ${formatUtc(peakSquall.timestamp)}`,
      recommendation: 'Prepare for sudden wind shifts and stronger gusts; reef early.',
    });
  }

  if (peakWind.windSpeed >= STORM_HANDLING_WIND_KNOTS) {
    const handling = evaluateStormTactic(
      peakWind.windSpeed,
      peakWind.waveHeight ?? 0,
      peakWind.wavePeriod ?? 0,
      settings.stormHandling.defaultSeaRoomNm,
      settings.stormHandling
    );
    if (handling.severity !== 'normal') {
      alerts.push({
        ...base,
        key: `storm_handling:${point.key}`,
        type: 'storm_handling',
        severity: handling.severity === 'danger' ? 'critical' : 'high',
        startsAt: peakWind.timestamp,
        peakAt: peakWind.timestamp,
        message: `${handling.label} at ${point.label}: ${handling.reason}`,
        recommendation: handling.details.join(' • '),
        stormHandling: handling,
      });
    }
  }

  return alerts;
}

/** Speed for ETA estimates: the app's reported speed, else the speed between check-ins, else 6 kts. */
export function chooseSpeed(
  reportedKnots: number | null | undefined,
  derivedKnots: number | null | undefined
): { knots: number; source: PassageSummary['speedSource'] } {
  const plausible = (v: number | null | undefined): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v >= MIN_MOVING_SPEED_KNOTS && v <= MAX_PLAUSIBLE_SPEED_KNOTS;
  if (plausible(reportedKnots)) return { knots: reportedKnots, source: 'reported' };
  if (plausible(derivedKnots)) return { knots: derivedKnots, source: 'derived' };
  return { knots: ASSUMED_SPEED_KNOTS, source: 'assumed' };
}

export function computeSummary(
  position: LatLon,
  waypoints: MonitorWaypoint[],
  speed: { knots: number; source: PassageSummary['speedSource'] },
  now: Date
): PassageSummary {
  const remaining = remainingWaypoints(waypoints);
  const distance = routeDistanceNm(position, remaining);
  return {
    distanceRemainingNm: Math.round(distance * 10) / 10,
    speedKnots: Math.round(speed.knots * 10) / 10,
    speedSource: speed.source,
    etaAt: remaining.length > 0 ? new Date(now.getTime() + (distance / speed.knots) * 3600000) : null,
    nextWaypointName: remaining[0]?.name ?? null,
    destinationName: remaining[remaining.length - 1]?.name ?? null,
  };
}

/** Alert when the estimated arrival at the final waypoint falls outside daylight at that place. */
export function checkDaylightArrival(
  destination: MonitorWaypoint,
  summary: PassageSummary,
  now: Date
): MonitorAlert | null {
  if (!summary.etaAt) return null;
  const location = { latitude: destination.latitude, longitude: destination.longitude };
  const status = daylightStatus(summary.etaAt, location);
  if (status.inDaylight) return null;

  let recommendation = 'Plan to heave-to offshore and approach after sunrise.';
  if (status.nextDaylightStart) {
    const hours = (status.nextDaylightStart.getTime() - now.getTime()) / 3600000;
    const slower = hours > 0 ? summary.distanceRemainingNm / hours : 0;
    if (slower >= 1) {
      recommendation = `Slow to about ${slower.toFixed(1)} kts to arrive after first light (${formatUtc(status.nextDaylightStart)}), or heave-to offshore and approach after sunrise.`;
    }
  }

  return {
    key: `daytime_arrival:${destination.id}`,
    type: 'daytime_arrival',
    severity: 'medium',
    location,
    locationLabel: destination.name,
    distanceNm: Math.round(summary.distanceRemainingNm),
    startsAt: summary.etaAt,
    message: `Estimated arrival at ${destination.name} ${formatUtc(summary.etaAt)} is in darkness (at ${summary.speedKnots} kts, ${summary.speedSource} speed).`,
    recommendation,
  };
}

export function sortAlerts(alerts: MonitorAlert[]): MonitorAlert[] {
  return [...alerts].sort(
    (a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || a.distanceNm - b.distanceNm
  );
}

/**
 * Which alerts are new or have become more severe since the user was last told.
 * Alerts that have cleared are forgotten, so they are reported again if they return.
 */
export function selectAlertsToNotify(
  alerts: MonitorAlert[],
  previouslyNotified: Record<string, number>
): { toNotify: MonitorAlert[]; notified: Record<string, number> } {
  const toNotify: MonitorAlert[] = [];
  const notified: Record<string, number> = {};
  for (const alert of alerts) {
    const rank = SEVERITY_RANK[alert.severity];
    const previous = previouslyNotified[alert.key] ?? 0;
    if (rank > previous) toNotify.push(alert);
    notified[alert.key] = Math.max(rank, previous);
  }
  return { toNotify: sortAlerts(toNotify), notified };
}

const ALERT_TITLES: Record<MonitorAlert['type'], string> = {
  storm: 'Storm',
  high_wind: 'High wind',
  high_waves: 'High waves',
  squall: 'Squalls',
  daytime_arrival: 'Night arrival',
  storm_handling: 'Heavy weather',
};

export function alertTitle(alert: MonitorAlert): string {
  return ALERT_TITLES[alert.type];
}

/** One push message for all new alerts from a check (not one push per alert). */
export function buildAlertDigest(toNotify: MonitorAlert[]): { title: string; body: string } {
  const worst = toNotify[0];
  const more = toNotify.length - 1;
  const icon = worst.severity === 'critical' ? '⛈️' : '⚠️';
  return {
    title: `${icon} ${alertTitle(worst)} alert${more > 0 ? ` (+${more} more)` : ''}`,
    body: `${worst.message}${worst.recommendation ? `. ${worst.recommendation}` : ''}`.slice(0, 500),
  };
}

export function buildSmsText(critical: MonitorAlert[]): string {
  const worst = critical[0];
  const more = critical.length > 1 ? ` (+${critical.length - 1} more critical)` : '';
  return `CRITICAL WEATHER ALERT${more}: ${worst.message}. ${worst.recommendation ?? ''}`.trim().slice(0, 320);
}

export function buildPassageUpdate(summary: PassageSummary, alerts: MonitorAlert[]): { title: string; body: string } {
  const eta = summary.etaAt ? `ETA ${summary.destinationName ?? 'destination'} ${formatUtc(summary.etaAt)}` : 'No ETA';
  const worst = sortAlerts(alerts)[0];
  const weather = worst ? `${alerts.length} active alert(s), worst: ${alertTitle(worst)} (${worst.severity}).` : 'No weather alerts on your route.';
  return {
    title: '⛵ Passage update',
    body: `${summary.distanceRemainingNm} nm to go, ${eta} at ${summary.speedKnots} kts. ${weather}`,
  };
}
