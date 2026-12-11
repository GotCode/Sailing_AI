/**
 * Planned conditions at a waypoint of a planned passage (Sailing → Route Map, v3.1.2): the
 * forecast for when the boat is there, and the leg the boat sails from it (to the next
 * waypoint; at the last waypoint, the leg it arrives on), with the true wind angle on that
 * course — what the wind rose shows.
 *
 * Planned waypoints keep the forecast for their own time (weatherForecast) and the course,
 * speed and sails of the leg that ENDS at them (cog, sog, sailConfiguration, useEngine).
 */
import { Waypoint } from '../types/sailing';
import { calculateBearing, calculateDistance } from './sailingCalculations';

export interface WaypointConditions {
  index: number;
  name: string;
  eta?: Date;
  /** The forecast at this waypoint for that time; undefined when the plan has none */
  windSpeed?: number;
  windDirection?: number;
  gustSpeed?: number;
  waveHeight?: number;
  /** Course of the leg sailed from here (or arrived on, at the last waypoint), degrees true */
  heading: number;
  legTo?: string;
  arriving: boolean;
  /** 0-180: angle between the course and where the wind comes from */
  trueWindAngle?: number;
  /** Side the wind comes over */
  tack?: 'port' | 'starboard';
  sails?: string;
  useEngine?: boolean;
  speedKts?: number;
  /** How the plan sails the leg when the course is too close to the wind (tack/gybe) */
  routingTactic?: 'direct' | 'tack' | 'gybe';
  routingNote?: string;
  /** Rhumb-line bearing to the next waypoint (none at the last one) */
  bearingToNext?: number;
  /** Distance to the next waypoint, nm (none at the last one) */
  distanceToNext?: number;
  /** Tide at the waypoint: set (towards) and drift (kts) */
  current?: { set: number; drift: number };
  /** Forecast wind directions at the previous, this and the next waypoint: the planned shifts */
  windHistory: number[];
}

const pos = (w: Waypoint) => w.coordinates ?? { latitude: w.latitude, longitude: w.longitude };
const norm = (d: number) => ((d % 360) + 360) % 360;

/** True wind angle (0-180) and the side the wind comes over, for a course and a wind direction */
export function trueWindAngle(heading: number, windFrom: number): { twa: number; tack: 'port' | 'starboard' } {
  const rel = norm(windFrom - heading); // 0-360, clockwise from the bow
  return rel > 180 ? { twa: Math.round(360 - rel), tack: 'port' } : { twa: Math.round(rel), tack: 'starboard' };
}

export function waypointConditions(waypoints: Waypoint[], index: number): WaypointConditions | null {
  if (!waypoints.length) return null;
  const i = Math.max(0, Math.min(waypoints.length - 1, Math.round(index)));
  const wp = waypoints[i];
  const last = i === waypoints.length - 1;
  // The leg: from this waypoint to the next one, or the one arriving at the last waypoint
  const legEnd = last ? wp : waypoints[i + 1];
  const legStart = last ? waypoints[i - 1] : wp;
  // The plan's course for the leg; routes without one (imported, hand-made) use the rhumb line
  let heading = legEnd.cog;
  if (heading === undefined) heading = legStart && legStart !== legEnd ? calculateBearing(pos(legStart), pos(legEnd)) : 0;
  heading = Math.round(norm(heading));
  const f = wp.weatherForecast;
  const wind = f ? trueWindAngle(heading, f.windDirection ?? f.direction) : undefined;
  const windHistory = waypoints
    .slice(Math.max(0, i - 1), i + 2)
    .map((w) => w.weatherForecast?.windDirection ?? w.weatherForecast?.direction)
    .filter((d): d is number => d !== undefined && Number.isFinite(d));
  return {
    index: i,
    name: wp.name,
    eta: wp.estimatedArrival ? new Date(wp.estimatedArrival) : undefined,
    windSpeed: f?.windSpeed,
    windDirection: f ? Math.round(norm(f.windDirection ?? f.direction)) : undefined,
    gustSpeed: f?.gustSpeed,
    waveHeight: f?.waveHeight,
    heading,
    legTo: last ? undefined : legEnd.name,
    arriving: last && waypoints.length > 1,
    trueWindAngle: wind?.twa,
    tack: wind?.tack,
    sails: legEnd.sailConfiguration,
    useEngine: legEnd.useEngine,
    speedKts: legEnd.sog,
    routingTactic: legEnd.routingTactic,
    routingNote: legEnd.routingNote,
    bearingToNext: last ? undefined : Math.round(norm(calculateBearing(pos(wp), pos(legEnd)))),
    distanceToNext: last ? undefined : Math.round(calculateDistance(pos(wp), pos(legEnd)) * 100) / 100,
    // Tide at this waypoint, from its forecast (v3.1.4; 0 kn is slack water, not missing)
    current: wp.currentSpeed !== undefined ? { set: wp.currentDirection ?? 0, drift: wp.currentSpeed } : undefined,
    windHistory,
  };
}
