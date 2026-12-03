// Sunrise and sunset times (UTC) using the standard sunrise equation.
// Accurate to within a few minutes, which is ample for planning a daylight arrival.

import { LatLon } from './types';

const J2000 = 2451545.0;
const UNIX_EPOCH_JD = 2440587.5;
const MS_PER_DAY = 86400000;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

const julianDate = (date: Date) => date.getTime() / MS_PER_DAY + UNIX_EPOCH_JD;
const fromJulian = (jd: number) => new Date((jd - UNIX_EPOCH_JD) * MS_PER_DAY);

export interface DaylightWindow {
  /** null when the sun does not rise or set on this day (polar day/night). */
  sunrise: Date | null;
  sunset: Date | null;
  polar: 'day' | 'night' | null;
  /** Solar noon of this day, used to identify the day in polar cases. */
  solarNoon: Date;
}

/** Daylight window for the solar day nearest to `date` at the given location. */
export function daylightWindow(date: Date, location: LatLon): DaylightWindow {
  const lon = location.longitude;
  const lat = toRad(location.latitude);

  const n = Math.round(julianDate(date) - J2000 + lon / 360);
  const meanSolarNoon = n - lon / 360;
  const M = (357.5291 + 0.98560028 * meanSolarNoon) % 360;
  const Mr = toRad(M);
  const C = 1.9148 * Math.sin(Mr) + 0.02 * Math.sin(2 * Mr) + 0.0003 * Math.sin(3 * Mr);
  const lambda = toRad((M + C + 180 + 102.9372) % 360);
  const transit = J2000 + meanSolarNoon + 0.0053 * Math.sin(Mr) - 0.0069 * Math.sin(2 * lambda);
  const sinDec = Math.sin(lambda) * Math.sin(toRad(23.4397));
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.sin(toRad(-0.833)) - Math.sin(lat) * sinDec) / (Math.cos(lat) * cosDec);

  const solarNoon = fromJulian(transit);
  if (cosH > 1) return { sunrise: null, sunset: null, polar: 'night', solarNoon };
  if (cosH < -1) return { sunrise: null, sunset: null, polar: 'day', solarNoon };

  const H = toDeg(Math.acos(cosH)) / 360;
  return {
    sunrise: fromJulian(transit - H),
    sunset: fromJulian(transit + H),
    polar: null,
    solarNoon,
  };
}

/**
 * Whether `time` is in daylight at `location`, with `marginMinutes` kept clear after
 * sunrise and before sunset. Also returns the next usable daylight start after `time`.
 */
export function daylightStatus(
  time: Date,
  location: LatLon,
  marginMinutes = 30
): { inDaylight: boolean; nextDaylightStart: Date | null; currentDaylightEnd: Date | null } {
  const margin = marginMinutes * 60000;
  let nextStart: Date | null = null;

  // Look at the solar days around `time` (yesterday, today, and the next few days).
  for (let offset = -1; offset <= 3; offset++) {
    const day = daylightWindow(new Date(time.getTime() + offset * MS_PER_DAY), location);
    if (day.polar === 'day') {
      const dayStart = day.solarNoon.getTime() - MS_PER_DAY / 2;
      const dayEnd = day.solarNoon.getTime() + MS_PER_DAY / 2;
      if (time.getTime() >= dayStart && time.getTime() < dayEnd) {
        return { inDaylight: true, nextDaylightStart: null, currentDaylightEnd: new Date(dayEnd) };
      }
      if (dayStart > time.getTime() && !nextStart) nextStart = new Date(dayStart);
      continue;
    }
    if (day.polar === 'night' || !day.sunrise || !day.sunset) continue;

    const start = day.sunrise.getTime() + margin;
    const end = day.sunset.getTime() - margin;
    if (end <= start) continue;
    if (time.getTime() >= start && time.getTime() <= end) {
      return { inDaylight: true, nextDaylightStart: null, currentDaylightEnd: new Date(end) };
    }
    if (start > time.getTime() && (!nextStart || start < nextStart.getTime())) {
      nextStart = new Date(start);
    }
  }

  return { inDaylight: false, nextDaylightStart: nextStart, currentDaylightEnd: null };
}
