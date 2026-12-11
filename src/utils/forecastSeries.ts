/**
 * Forecast time series helpers: the forecast for the moment the boat is actually at a place,
 * rather than the conditions at the time the plan was made (G-20).
 */
import { WindForecast } from '../types/sailing';

/** How far past the last forecast step we still use it (planning beyond the forecast is flagged). */
export const FORECAST_EDGE_TOLERANCE_MS = 3 * 3600000;

export interface ForecastAtResult {
  forecast: WindForecast;
  /** true when `time` is outside the forecast series by more than FORECAST_EDGE_TOLERANCE_MS */
  beyondRange: boolean;
}

function toMs(t: Date | string | number): number {
  return t instanceof Date ? t.getTime() : new Date(t).getTime();
}

/** Wind "from" direction between two directions, through the shorter way round. */
function interpolateDirection(a: number, b: number, w: number): number {
  const diff = ((b - a + 540) % 360) - 180;
  return (a + diff * w + 360) % 360;
}

/**
 * The forecast at `time`, linearly interpolated between the two surrounding steps (wind
 * direction the short way round). Before the first or after the last step, the nearest step
 * is used and flagged `beyondRange` if it is more than 3 hours away. undefined for an empty series.
 */
export function forecastAt(series: WindForecast[] | undefined, time: Date): ForecastAtResult | undefined {
  if (!series || series.length === 0) return undefined;
  const t = time.getTime();
  const sorted = [...series].sort((a, b) => toMs(a.timestamp) - toMs(b.timestamp));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  if (t <= toMs(first.timestamp)) {
    return { forecast: { ...first, timestamp: new Date(first.timestamp) }, beyondRange: toMs(first.timestamp) - t > FORECAST_EDGE_TOLERANCE_MS };
  }
  if (t >= toMs(last.timestamp)) {
    return { forecast: { ...last, timestamp: new Date(last.timestamp) }, beyondRange: t - toMs(last.timestamp) > FORECAST_EDGE_TOLERANCE_MS };
  }

  for (let k = 0; k < sorted.length - 1; k++) {
    const a = sorted[k];
    const b = sorted[k + 1];
    const ta = toMs(a.timestamp);
    const tb = toMs(b.timestamp);
    if (t >= ta && t <= tb) {
      const w = tb === ta ? 0 : (t - ta) / (tb - ta);
      const lerp = (x: number, y: number) => Math.round((x + (y - x) * w) * 10) / 10;
      const dir = Math.round(interpolateDirection(a.windDirection, b.windDirection, w)) % 360;
      return {
        forecast: {
          timestamp: new Date(t),
          windSpeed: lerp(a.windSpeed, b.windSpeed),
          windDirection: dir,
          direction: dir,
          gustSpeed: lerp(a.gustSpeed, b.gustSpeed),
          waveHeight: lerp(a.waveHeight, b.waveHeight),
          ...interpolateCurrent(a, b, w),
        },
        beyondRange: false,
      };
    }
  }
  return { forecast: { ...last }, beyondRange: true };
}

/**
 * Tide / ocean current between two steps (v3.1.4). Interpolated as a vector: a tidal stream
 * that turns or reverses passes through slack water rather than swinging round at full speed.
 * When only one step has a current, the nearer step's is used.
 */
export function interpolateCurrent(a: WindForecast, b: WindForecast, w: number): { currentSpeed?: number; currentDirection?: number } {
  const has = (f: WindForecast) => typeof f.currentSpeed === 'number' && typeof f.currentDirection === 'number';
  if (!has(a) && !has(b)) return {};
  if (!has(a) || !has(b)) {
    const f = has(a) ? (w < 0.5 ? a : null) : w >= 0.5 ? b : null;
    return f ? { currentSpeed: f.currentSpeed, currentDirection: f.currentDirection } : {};
  }
  const rad = Math.PI / 180;
  const x = (1 - w) * a.currentSpeed! * Math.sin(a.currentDirection! * rad) + w * b.currentSpeed! * Math.sin(b.currentDirection! * rad);
  const y = (1 - w) * a.currentSpeed! * Math.cos(a.currentDirection! * rad) + w * b.currentSpeed! * Math.cos(b.currentDirection! * rad);
  const speed = Math.round(Math.hypot(x, y) * 10) / 10;
  const direction = speed === 0 ? a.currentDirection! : Math.round(((Math.atan2(x, y) / rad) % 360 + 360) % 360) % 360;
  return { currentSpeed: speed, currentDirection: direction };
}

/** Wind speed (knots) and "from" direction from u/v components in m/s (meteorological convention). */
export function windFromUV(u: number, v: number): { speedKts: number; directionDeg: number } {
  const speedKts = Math.sqrt(u * u + v * v) * 1.943844;
  let directionDeg = (Math.atan2(-u, -v) * 180) / Math.PI;
  if (directionDeg < 0) directionDeg += 360;
  return { speedKts, directionDeg: directionDeg % 360 };
}
