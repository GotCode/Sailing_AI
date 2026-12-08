/**
 * Recommended "Arrive by" time and departure time (v3.0 #4).
 *
 * The arrival is recommended for the morning (07:00 UTC by default) at the destination, on the
 * day reached after the longest the passage can take: distance at a conservative planning speed
 * plus the time buffer, rounded up to whole days. The departure from the start point is then
 * worked back from that arrival, so the boat arrives in the morning with the buffer in hand.
 */
import { GPSCoordinates } from '../types/sailing';
import { calculateDistance } from './sailingCalculations';

/** Conservative average speed of a cruising catamaran over a whole passage (knots) */
export const DEFAULT_PLANNING_SPEED_KTS = 5;
/** Morning arrival hour (UTC) */
export const DEFAULT_ARRIVAL_HOUR_UTC = 7;
export const DEFAULT_BUFFER_PCT = 20;

export interface ArrivalRecommendationInput {
  start: GPSCoordinates;
  destination: GPSCoordinates;
  /** Departure day, YYYY-MM-DD (UTC) */
  departureDate: string;
  planningSpeedKts?: number;
  bufferPct?: number;
  arrivalHourUtc?: number;
}

export interface ArrivalRecommendation {
  distanceNm: number;
  /** Passage time including the buffer (hours) */
  passageHours: number;
  /** Whole days allowed for the passage */
  maxDays: number;
  arriveBy: Date;
  /** Recommended departure from the start point */
  departure: Date;
  /** "YYYY-MM-DD HH:MM" for the Arrive by field */
  arriveByText: string;
  departureText: string;
}

/** Date -> "YYYY-MM-DD HH:MM" in UTC */
export function formatUtcDateTime(d: Date): string {
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

/** "YYYY-MM-DD" -> midnight UTC, or null */
export function parseUtcDate(text: string): Date | null {
  const m = text.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (Number.isNaN(d.getTime()) || d.getUTCDate() !== +m[3]) return null;
  return d;
}

function isValidPoint(p: GPSCoordinates | null | undefined): p is GPSCoordinates {
  return (
    !!p &&
    Number.isFinite(p.latitude) &&
    Number.isFinite(p.longitude) &&
    Math.abs(p.latitude) <= 90 &&
    Math.abs(p.longitude) <= 180 &&
    !(p.latitude === 0 && p.longitude === 0)
  );
}

/** Returns null while the start, destination or departure date is missing or invalid. */
export function recommendArrival(input: ArrivalRecommendationInput): ArrivalRecommendation | null {
  if (!isValidPoint(input.start) || !isValidPoint(input.destination)) return null;
  const day = parseUtcDate(input.departureDate);
  if (!day) return null;

  const speed = input.planningSpeedKts && input.planningSpeedKts > 0 ? input.planningSpeedKts : DEFAULT_PLANNING_SPEED_KTS;
  const buffer = Math.min(100, Math.max(0, Number.isFinite(input.bufferPct as number) ? (input.bufferPct as number) : DEFAULT_BUFFER_PCT));
  const hour = Math.min(23, Math.max(0, Math.round(input.arrivalHourUtc ?? DEFAULT_ARRIVAL_HOUR_UTC)));

  const distanceNm = calculateDistance(input.start, input.destination);
  if (distanceNm < 0.1) return null;
  const passageHours = (distanceNm / speed) * (1 + buffer / 100);
  const maxDays = Math.max(1, Math.ceil(passageHours / 24));

  const arriveBy = new Date(day.getTime() + maxDays * 24 * 3600000 + hour * 3600000);
  const departure = new Date(arriveBy.getTime() - passageHours * 3600000);

  return {
    distanceNm,
    passageHours,
    maxDays,
    arriveBy,
    departure,
    arriveByText: formatUtcDateTime(arriveBy),
    departureText: formatUtcDateTime(departure),
  };
}
