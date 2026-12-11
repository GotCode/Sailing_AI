/**
 * Open-Meteo forecast (G-27): wind, gusts and significant wave height with no API key, so
 * forecasts work on a new device before a Windy key is entered. Free for non-commercial use
 * (https://open-meteo.com/en/terms); a commercial deployment needs an Open-Meteo plan.
 *
 * Wind comes from the forecast API (best model for the location), waves and the tide / ocean
 * current (v3.1.4: speed and the direction it flows towards; the model includes tidal currents)
 * from the marine API. A failed marine request leaves waves at 0 and no current rather than
 * dropping the wind forecast; when the current variables are refused, waves are asked alone.
 */
import { GPSCoordinates, WindForecast } from '../types/sailing';

export const OPEN_METEO_FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
export const OPEN_METEO_MARINE_URL = 'https://marine-api.open-meteo.com/v1/marine';

type FetchLike = (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

let fetchImpl: FetchLike = (url, init) => fetch(url, init) as any;

/** Test hook: replace the HTTP client. */
export function setOpenMeteoFetch(f: FetchLike | null): void {
  fetchImpl = f ?? ((url, init) => fetch(url, init) as any);
}

function query(params: Record<string, string | number>): string {
  return Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
}

async function getJson(url: string): Promise<any> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), 15000) : undefined;
  try {
    const res = await fetchImpl(url, controller ? { signal: controller.signal } : undefined);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.reason || `Open-Meteo error (${res.status})`);
    return data;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Factor from the marine API's current speed unit to knots (it sends km/h unless asked) */
export function velocityToKnots(unit: unknown): number {
  const u = String(unit ?? 'km/h').toLowerCase().replace(/\s/g, '');
  if (u === 'kn' || u === 'kt' || u === 'knots') return 1;
  if (u === 'm/s' || u === 'ms') return 3600 / 1852;
  if (u === 'mph' || u === 'mp/h') return 1609.344 / 1852;
  return 1 / 1.852; // km/h
}

export async function getOpenMeteoForecast(
  coordinates: GPSCoordinates,
  hours: number = 72
): Promise<{ forecasts: WindForecast[]; error?: string }> {
  const days = Math.min(16, Math.max(1, Math.ceil(hours / 24) + 1));
  const common = {
    latitude: coordinates.latitude.toFixed(4),
    longitude: coordinates.longitude.toFixed(4),
    timezone: 'GMT',
    timeformat: 'unixtime',
    forecast_days: days,
  };
  try {
    const wind = await getJson(
      `${OPEN_METEO_FORECAST_URL}?${query({
        ...common,
        hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m',
        wind_speed_unit: 'kn',
      })}`
    );
    const times: unknown = wind?.hourly?.time;
    const speeds: unknown = wind?.hourly?.wind_speed_10m;
    const dirs: unknown = wind?.hourly?.wind_direction_10m;
    const gusts: unknown = wind?.hourly?.wind_gusts_10m;
    if (!Array.isArray(times) || !Array.isArray(speeds) || !Array.isArray(dirs)) {
      return { forecasts: [], error: 'Invalid response from Open-Meteo' };
    }

    const waveByTime = new Map<number, number>();
    const currentByTime = new Map<number, { speed: number; direction: number }>();
    try {
      let marine: any;
      try {
        marine = await getJson(`${OPEN_METEO_MARINE_URL}?${query({ ...common, hourly: 'wave_height,ocean_current_velocity,ocean_current_direction' })}`);
      } catch {
        marine = await getJson(`${OPEN_METEO_MARINE_URL}?${query({ ...common, hourly: 'wave_height' })}`);
      }
      const wt: unknown = marine?.hourly?.time;
      const wh: unknown = marine?.hourly?.wave_height;
      const cv: unknown = marine?.hourly?.ocean_current_velocity;
      const cd: unknown = marine?.hourly?.ocean_current_direction;
      const toKnots = velocityToKnots(marine?.hourly_units?.ocean_current_velocity);
      if (Array.isArray(wt)) {
        wt.forEach((t, i) => {
          if (typeof t !== 'number') return;
          if (Array.isArray(wh) && typeof wh[i] === 'number' && Number.isFinite(wh[i])) waveByTime.set(t, wh[i]);
          if (Array.isArray(cv) && Array.isArray(cd) && typeof cv[i] === 'number' && typeof cd[i] === 'number' && Number.isFinite(cv[i]) && Number.isFinite(cd[i])) {
            currentByTime.set(t, { speed: cv[i] * toKnots, direction: cd[i] });
          }
        });
      }
    } catch (e: any) {
      console.warn('Open-Meteo wave forecast unavailable (wind only):', e?.message);
    }

    const forecasts: WindForecast[] = [];
    times.forEach((t, i) => {
      const speed = speeds[i];
      const dir = dirs[i];
      if (typeof t !== 'number' || typeof speed !== 'number' || typeof dir !== 'number') return;
      const gust = Array.isArray(gusts) && typeof gusts[i] === 'number' ? gusts[i] : speed;
      const direction = Math.round(dir) % 360;
      forecasts.push({
        timestamp: new Date(t * 1000),
        windSpeed: Math.round(speed * 10) / 10,
        windDirection: direction,
        direction,
        gustSpeed: Math.round(gust * 10) / 10,
        waveHeight: Math.round((waveByTime.get(t) ?? 0) * 10) / 10,
        ...(currentByTime.has(t)
          ? {
              currentSpeed: Math.round(currentByTime.get(t)!.speed * 10) / 10,
              currentDirection: Math.round(currentByTime.get(t)!.direction) % 360,
            }
          : {}),
      });
    });
    return { forecasts };
  } catch (e: any) {
    return { forecasts: [], error: e?.name === 'AbortError' ? 'Open-Meteo did not answer in time' : e?.message || 'Open-Meteo request failed' };
  }
}
