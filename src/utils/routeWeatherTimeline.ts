/**
 * "The Forecasted Weather Along The Route" (v3.0 #9): for each weather point sampled along the
 * route, when the boat is expected there and the forecast for that time, so each circle can show
 * its date. Times come from the planned route when there is one (waypoint ETAs), otherwise from
 * the departure time and a planning speed.
 */
import { RouteCorridorWeather, Waypoint, WindForecast } from '../types/sailing';
import { forecastAt } from './forecastSeries';

export interface RouteWeatherPoint {
  distanceNm: number;
  /** When the boat is expected at the point */
  time: Date;
  forecast: WindForecast;
  /** The forecast does not reach that time: the nearest step is shown */
  beyondRange: boolean;
}

/** Expected time at a distance along the route, interpolated between waypoint ETAs */
function timeFromWaypoints(waypoints: Waypoint[], distanceNm: number): Date | null {
  const pts = waypoints
    .filter((w) => w.estimatedArrival && Number.isFinite(w.distanceFromStart ?? NaN))
    .map((w) => ({ d: w.distanceFromStart as number, t: new Date(w.estimatedArrival as any).getTime() }))
    .filter((p) => Number.isFinite(p.t))
    .sort((a, b) => a.d - b.d);
  if (pts.length < 2) return null;
  if (distanceNm <= pts[0].d) return new Date(pts[0].t);
  for (let i = 1; i < pts.length; i++) {
    if (distanceNm <= pts[i].d) {
      const a = pts[i - 1];
      const b = pts[i];
      const w = b.d === a.d ? 0 : (distanceNm - a.d) / (b.d - a.d);
      return new Date(a.t + (b.t - a.t) * w);
    }
  }
  return new Date(pts[pts.length - 1].t);
}

export function routeWeatherTimeline(
  corridor: RouteCorridorWeather,
  departure: Date,
  speedKts: number,
  waypoints?: Waypoint[]
): RouteWeatherPoint[] {
  const speed = speedKts > 0 ? speedKts : 5;
  return corridor.weatherPoints.map((p) => {
    const time = (waypoints && timeFromWaypoints(waypoints, p.distance)) || new Date(departure.getTime() + (p.distance / speed) * 3600000);
    const at = forecastAt(p.series, time);
    return {
      distanceNm: p.distance,
      time,
      forecast: at?.forecast ?? p.forecast,
      beyondRange: at ? at.beyondRange : false,
    };
  });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Label inside the circle: day of month and month (UTC), e.g. { day: '7', month: 'Dec' } */
export function circleDateLabel(time: Date): { day: string; month: string; hour: string } {
  return {
    day: String(time.getUTCDate()),
    month: MONTHS[time.getUTCMonth()],
    hour: `${String(time.getUTCHours()).padStart(2, '0')}Z`,
  };
}

/** Wind colour scale used by the circles and their legend */
export function windColor(kts: number): string {
  if (kts >= 25) return '#F44336';
  if (kts >= 15) return '#FF9800';
  if (kts >= 8) return '#4CAF50';
  return '#2196F3';
}
