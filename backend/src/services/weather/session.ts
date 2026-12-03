// Logic for one monitored passage: position reports, waypoint arrival, and a weather check.
// Kept free of database calls so it can be unit tested.

import {
  buildCheckPoints,
  checkDaylightArrival,
  chooseSpeed,
  computeSummary,
  evaluatePoint,
  remainingWaypoints,
  selectAlertsToNotify,
  sortAlerts,
} from './analysis';
import { distanceNm } from './geo';
import {
  ForecastPoint,
  ForecastProvider,
  LatLon,
  MonitorAlert,
  MonitorWaypoint,
  MonitoringSettings,
  PassageSummary,
} from './types';

/** A waypoint counts as reached within this distance (nautical miles). */
export const ARRIVAL_RADIUS_NM = 1;
/** The user is warned after this many missed check-in intervals. */
export const CONTACT_GRACE_INTERVALS = 3;
/** Never warn about lost contact sooner than this after the last check-in. */
export const MIN_CONTACT_GRACE_MINUTES = 30;

/** Copy waypoints into plain objects (Mongoose subdocuments must not be spread). */
export function toPlainWaypoints(list: ReadonlyArray<MonitorWaypoint>): MonitorWaypoint[] {
  return list.map((wp) => ({
    id: wp.id,
    name: wp.name,
    latitude: wp.latitude,
    longitude: wp.longitude,
    order: wp.order,
    arrived: !!wp.arrived,
    ...(wp.arrivalTime ? { arrivalTime: wp.arrivalTime } : {}),
  }));
}

export function contactDeadline(lastCheckIn: Date, checkInIntervalMinutes: number): Date {
  const minutes = Math.max(checkInIntervalMinutes * CONTACT_GRACE_INTERVALS, MIN_CONTACT_GRACE_MINUTES);
  return new Date(lastCheckIn.getTime() + minutes * 60000);
}

/**
 * Mark waypoints reached: within ARRIVAL_RADIUS_NM, listed by the app as arrived, or already
 * passed (the boat is closer to the following waypoint than this one is). The final
 * waypoint is only reached by distance or by the app.
 */
export function markArrivals(
  waypoints: MonitorWaypoint[],
  position: LatLon,
  arrivedIds: string[],
  now: Date
): MonitorWaypoint[] {
  const reported = new Set(arrivedIds);
  const updated = waypoints.map((wp) =>
    !wp.arrived && reported.has(wp.id) ? { ...wp, arrived: true, arrivalTime: now } : { ...wp }
  );

  let remaining = remainingWaypoints(updated);
  while (remaining.length > 0) {
    const [next, after] = remaining;
    const reached = distanceNm(position, next) <= ARRIVAL_RADIUS_NM;
    const passed = !!after && distanceNm(position, after) < distanceNm(next, after);
    if (!reached && !passed) break;
    next.arrived = true;
    next.arrivalTime = now;
    remaining = remaining.slice(1);
  }
  return updated;
}

/** Speed made good between two position reports, or null when it can't be judged. */
export function deriveSpeedKnots(
  previous: { latitude: number; longitude: number; recordedAt: Date },
  current: LatLon,
  now: Date
): number | null {
  const hours = (now.getTime() - previous.recordedAt.getTime()) / 3600000;
  if (hours < 5 / 60) return null; // too short to be meaningful
  return distanceNm(previous, current) / hours;
}

export interface CheckOutcome {
  status: 'ok' | 'partial' | 'failed';
  error?: string;
  alerts: MonitorAlert[];
  toNotify: MonitorAlert[];
  notified: Record<string, number>;
  summary: PassageSummary;
  boatForecast?: ForecastPoint;
  pointsChecked: number;
  pointsFailed: number;
}

export async function performWeatherCheck(input: {
  position: LatLon;
  waypoints: MonitorWaypoint[];
  speed: ReturnType<typeof chooseSpeed>;
  settings: MonitoringSettings;
  provider: ForecastProvider;
  previouslyNotified: Record<string, number>;
  now: Date;
  maxPoints: number;
}): Promise<CheckOutcome> {
  const { position, waypoints, speed, settings, provider, previouslyNotified, now, maxPoints } = input;
  const remaining = remainingWaypoints(waypoints);
  const summary = computeSummary(position, waypoints, speed, now);
  const points = buildCheckPoints(position, remaining, 50, maxPoints);
  const hours = settings.forecastDays * 24;

  const alerts: MonitorAlert[] = [];
  let failed = 0;
  let lastError = '';
  let boatForecast: ForecastPoint | undefined;

  // Sequential on purpose: keeps the Windy request rate low.
  for (const point of points) {
    try {
      const forecasts = await provider.getForecast(point.location, hours);
      if (point.key === 'boat') {
        boatForecast = forecasts.reduce<ForecastPoint | undefined>(
          (best, f) =>
            !best || Math.abs(f.timestamp.getTime() - now.getTime()) < Math.abs(best.timestamp.getTime() - now.getTime())
              ? f
              : best,
          undefined
        );
      }
      alerts.push(...evaluatePoint(point, forecasts, settings));
    } catch (error) {
      failed++;
      lastError = error instanceof Error ? error.message : String(error);
    }
  }

  if (failed === points.length) {
    return {
      status: 'failed',
      error: lastError || 'No forecast data',
      alerts: [],
      toNotify: [],
      notified: previouslyNotified,
      summary,
      pointsChecked: points.length,
      pointsFailed: failed,
    };
  }

  if (settings.ensureDaytimeArrival && remaining.length > 0) {
    const daylight = checkDaylightArrival(remaining[remaining.length - 1], summary, now);
    if (daylight) alerts.push(daylight);
  }

  const sorted = sortAlerts(alerts);
  const { toNotify, notified } = selectAlertsToNotify(sorted, previouslyNotified);
  return {
    status: failed > 0 ? 'partial' : 'ok',
    error: failed > 0 ? `${failed} of ${points.length} forecast points failed: ${lastError}` : undefined,
    alerts: sorted,
    toNotify,
    notified,
    summary,
    boatForecast,
    pointsChecked: points.length,
    pointsFailed: failed,
  };
}
