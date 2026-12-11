/**
 * Expected conditions at a point (v3.1.4): Route Review & Edit → Add Waypoint shows, beside the
 * form, the wind, heading and recommended sails for the waypoint being entered.
 *
 * Inside the current route (no more than ROUTE_CORRIDOR_NM from one of its legs) the wind is
 * the route's planned forecast, interpolated along the nearest leg, and the heading is that
 * leg's course. Outside it (or when the route has no forecast there) the defaults are shown:
 * DEFAULT_WIND_KTS at DEFAULT_TWA, on the course from the previous waypoint.
 */
import { GPSCoordinates, Waypoint } from '../types/sailing';
import { calculateBearing, calculateDistance } from './sailingCalculations';

export const ROUTE_CORRIDOR_NM = 20;
export const DEFAULT_WIND_KTS = 10;
export const DEFAULT_TWA = 90;

const norm = (d: number) => ((d % 360) + 360) % 360;
const signed = (d: number) => ((d + 540) % 360) - 180;

export function waypointPosition(w: Waypoint): GPSCoordinates {
  return w.coordinates ?? { latitude: w.latitude, longitude: w.longitude };
}

export interface NearestLeg {
  /** The leg from waypoints[index] to waypoints[index + 1] */
  index: number;
  /** Along the leg, 0 (start) to 1 (end) */
  t: number;
  /** Distance from the point to the leg (nautical miles) */
  distanceNm: number;
}

/** The route leg nearest to a point (flat-earth around the point: fine for route corridors) */
export function nearestLeg(waypoints: Waypoint[], p: GPSCoordinates): NearestLeg | null {
  if (waypoints.length < 2) return null;
  const k = Math.cos((p.latitude * Math.PI) / 180);
  const xy = (q: GPSCoordinates) => ({ x: signed(q.longitude - p.longitude) * k * 60, y: (q.latitude - p.latitude) * 60 });
  let best: NearestLeg | null = null;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = xy(waypointPosition(waypoints[i]));
    const b = xy(waypointPosition(waypoints[i + 1]));
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / len2));
    const d = Math.hypot(a.x + t * dx, a.y + t * dy);
    if (!best || d < best.distanceNm) best = { index: i, t, distanceNm: d };
  }
  return best;
}

export interface RouteLeg {
  /** Course from the leg's start to its end (degrees true) */
  course: number;
  from: string;
  to: string;
  /** Nautical miles */
  distance: number;
}

/**
 * The route's first leg (Start to the next waypoint): its planned course over ground, or the
 * rhumb line when the plan has none. null without a leg.
 */
export function firstLeg(waypoints: Waypoint[] | undefined): RouteLeg | null {
  if (!waypoints || waypoints.length < 2) return null;
  const a = waypoints[0];
  const b = waypoints[1];
  const course = Number.isFinite(b.cog as number) ? (b.cog as number) : calculateBearing(waypointPosition(a), waypointPosition(b));
  return { course: Math.round(norm(course)), from: a.name, to: b.name, distance: calculateDistance(waypointPosition(a), waypointPosition(b)) };
}

export interface PointForecast {
  source: 'route' | 'default';
  windSpeed: number;
  /** Where the wind blows from (degrees true) */
  windDirection: number;
  /** Course to sail (degrees true) */
  heading: number;
  /** True wind angle, -180..180 (negative = port) */
  twa: number;
  /** The leg the point is on (route) */
  legFrom?: string;
  legTo?: string;
  /** Distance from the route (nm); null when there is no route */
  offRouteNm: number | null;
  /** Tide at the nearer waypoint of the leg (route only, when its forecast has one) */
  tide?: { set: number; drift: number };
}

const tideOf = (w: Waypoint): { tide?: { set: number; drift: number } } =>
  w.currentSpeed !== undefined ? { tide: { set: w.currentDirection ?? 0, drift: w.currentSpeed } } : {};

const windOf = (w: Waypoint) => {
  const f: any = w.weatherForecast;
  if (!f || !Number.isFinite(f.windSpeed)) return null;
  const dir = Number.isFinite(f.windDirection) ? f.windDirection : f.direction;
  return Number.isFinite(dir) ? { speed: f.windSpeed as number, dir: dir as number } : null;
};

/**
 * Expected wind, heading and true wind angle at a point.
 * `previous`: the waypoint sailed from (for the default heading outside the route).
 */
export function forecastAtPoint(waypoints: Waypoint[], p: GPSCoordinates, previous?: GPSCoordinates | null): PointForecast {
  const leg = nearestLeg(waypoints, p);
  if (leg && leg.distanceNm <= ROUTE_CORRIDOR_NM) {
    const from = waypoints[leg.index];
    const to = waypoints[leg.index + 1];
    const a = windOf(from);
    const b = windOf(to);
    if (a || b) {
      const wa = a ?? b!;
      const wb = b ?? a!;
      const windSpeed = wa.speed + leg.t * (wb.speed - wa.speed);
      const windDirection = norm(wa.dir + leg.t * signed(wb.dir - wa.dir));
      const heading = norm(calculateBearing(waypointPosition(from), waypointPosition(to)));
      return {
        source: 'route',
        windSpeed: Math.round(windSpeed * 10) / 10,
        windDirection: Math.round(windDirection),
        heading: Math.round(heading),
        twa: Math.round(signed(windDirection - heading)),
        legFrom: from.name,
        legTo: to.name,
        offRouteNm: Math.round(leg.distanceNm * 10) / 10,
        ...tideOf(leg.t < 0.5 ? from : to),
      };
    }
  }
  const heading = previous ? Math.round(norm(calculateBearing(previous, p))) : 0;
  return {
    source: 'default',
    windSpeed: DEFAULT_WIND_KTS,
    windDirection: norm(heading + DEFAULT_TWA),
    heading,
    twa: DEFAULT_TWA,
    offRouteNm: leg ? Math.round(leg.distanceNm * 10) / 10 : null,
  };
}
