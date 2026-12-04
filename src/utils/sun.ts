// Sunrise and sunset at a location, using the standard sunrise equation. All times are UTC
// instants (Date), so the result does not depend on the phone's time zone. Accurate to within a
// few minutes, which is ample for planning a daylight arrival. Ported from the backend weather
// agent prototype (branch claude/modest-fermat-boi86k).

import { GPSCoordinates } from '../types/sailing';

const J2000 = 2451545.0;
const UNIX_EPOCH_JD = 2440587.5;
const MS_PER_DAY = 86400000;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

const julianDate = (date: Date) => date.getTime() / MS_PER_DAY + UNIX_EPOCH_JD;
const fromJulian = (jd: number) => new Date((jd - UNIX_EPOCH_JD) * MS_PER_DAY);

export interface DaylightWindow {
  /** null when the sun does not rise or set on this day (polar day or night). */
  sunrise: Date | null;
  sunset: Date | null;
  polar: 'day' | 'night' | null;
  /** Solar noon of this day, used to identify the day in polar cases. */
  solarNoon: Date;
}

/** Daylight window for the solar day nearest to `date` at the given location. */
export function daylightWindow(date: Date, location: GPSCoordinates): DaylightWindow {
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

export interface DaylightStatus {
  inDaylight: boolean;
  /** Start of the next usable daylight after `time` (sunrise + margin), when not in daylight. */
  nextDaylightStart: Date | null;
  /** Sunset of the solar day nearest to `time`, for messages; null in polar day or night. */
  sunset: Date | null;
}

/**
 * Whether `time` is in daylight at `location`, keeping `marginMinutes` clear after sunrise and
 * before sunset (twilight is not enough light to enter an unfamiliar anchorage).
 */
export function daylightStatus(time: Date, location: GPSCoordinates, marginMinutes = 30): DaylightStatus {
  const margin = marginMinutes * 60000;
  const t = time.getTime();
  let nextStart: Date | null = null;
  const today = daylightWindow(time, location);

  // Look at the solar days around `time` (yesterday, today and the next few days)
  for (let offset = -1; offset <= 3; offset++) {
    const day = daylightWindow(new Date(t + offset * MS_PER_DAY), location);
    if (day.polar === 'day') {
      const dayStart = day.solarNoon.getTime() - MS_PER_DAY / 2;
      const dayEnd = day.solarNoon.getTime() + MS_PER_DAY / 2;
      if (t >= dayStart && t < dayEnd) {
        return { inDaylight: true, nextDaylightStart: null, sunset: null };
      }
      if (dayStart > t && (!nextStart || dayStart < nextStart.getTime())) nextStart = new Date(dayStart);
      continue;
    }
    if (day.polar === 'night' || !day.sunrise || !day.sunset) continue;

    const start = day.sunrise.getTime() + margin;
    const end = day.sunset.getTime() - margin;
    if (end <= start) continue;
    if (t >= start && t <= end) {
      return { inDaylight: true, nextDaylightStart: null, sunset: day.sunset };
    }
    if (start > t && (!nextStart || start < nextStart.getTime())) {
      nextStart = new Date(start);
    }
  }

  return { inDaylight: false, nextDaylightStart: nextStart, sunset: today.sunset };
}

/**
 * Approximate local clock hour (0-24, fractional) at a longitude: local mean solar time,
 * UTC + longitude / 15. Within about an hour of the civil time zone in most places; used only
 * for the user's preferred arrival-hour window, since the device can't look up time zones offline.
 */
export function localSolarHour(time: Date, longitude: number): number {
  const utcHours = time.getUTCHours() + time.getUTCMinutes() / 60 + time.getUTCSeconds() / 3600;
  return (((utcHours + longitude / 15) % 24) + 24) % 24;
}

/** "HH:MM" for a fractional hour. */
export function formatHour(hour: number): string {
  const total = Math.round(hour * 60) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** "HH:MM UTC" for an instant. */
export function formatUtc(time: Date): string {
  return `${String(time.getUTCHours()).padStart(2, '0')}:${String(time.getUTCMinutes()).padStart(2, '0')} UTC`;
}
