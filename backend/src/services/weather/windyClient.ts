// Windy.com Point Forecast client for the monitoring agent.
// Wind comes from the GFS model and waves from the GFS Wave model; the two are merged by time step.
// The API key is read from the server environment (WINDY_API_KEY) and never sent to the app.

import axios, { AxiosInstance } from 'axios';
import { ForecastPoint, ForecastProvider, LatLon } from './types';

const WINDY_URL = 'https://api.windy.com/api/point-forecast/v2';
const MS_TO_KNOTS = 1.94384;
const CACHE_TTL_MS = 20 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;

type WindyResponse = Record<string, unknown> & { ts?: number[] };

const round1 = (value: number) => Math.round(value * 10) / 10;

function numberAt(series: unknown, index: number): number | null {
  if (!Array.isArray(series)) return null;
  const value = series[index];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export class WindyForecastProvider implements ForecastProvider {
  private cache = new Map<string, { expires: number; data: ForecastPoint[] }>();

  constructor(private apiKey: string, private http: AxiosInstance = axios.create({ timeout: 15000 })) {}

  async getForecast(location: LatLon, hours: number): Promise<ForecastPoint[]> {
    // Points closer than ~0.1° share a forecast for a short while (saves API calls on manual re-checks).
    const cacheKey = `${location.latitude.toFixed(1)},${location.longitude.toFixed(1)}`;
    const cached = this.cache.get(cacheKey);
    const now = Date.now();
    const all = cached && cached.expires > now ? cached.data : await this.fetch(location);
    if (!cached || cached.expires <= now) this.remember(cacheKey, all, now);

    const horizon = now + hours * 3600000;
    const earliest = now - 3 * 3600000;
    return all.filter((f) => f.timestamp.getTime() >= earliest && f.timestamp.getTime() <= horizon);
  }

  private remember(key: string, data: ForecastPoint[], now: number) {
    if (this.cache.size >= CACHE_MAX_ENTRIES) {
      for (const [k, v] of this.cache) {
        if (v.expires <= now) this.cache.delete(k);
      }
      if (this.cache.size >= CACHE_MAX_ENTRIES) this.cache.clear();
    }
    this.cache.set(key, { expires: now + CACHE_TTL_MS, data });
  }

  private async request(location: LatLon, model: string, parameters: string[]): Promise<WindyResponse> {
    try {
      const response = await this.http.post(WINDY_URL, {
        lat: Number(location.latitude.toFixed(4)),
        lon: Number(location.longitude.toFixed(4)),
        model,
        parameters,
        levels: ['surface'],
        key: this.apiKey,
      });
      return response.data as WindyResponse;
    } catch (error: unknown) {
      // Never include the request (it contains the API key) in errors or logs.
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      if (status === 401 || status === 403) throw new Error('Windy rejected the server API key');
      if (status === 429) throw new Error('Windy rate limit reached');
      if (status) throw new Error(`Windy returned HTTP ${status}`);
      throw new Error('Windy could not be reached');
    }
  }

  private async fetch(location: LatLon): Promise<ForecastPoint[]> {
    const wind = await this.request(location, 'gfs', ['wind', 'windGust']);
    const ts = wind.ts;
    if (!Array.isArray(ts) || !Array.isArray(wind['wind_u-surface']) || !Array.isArray(wind['wind_v-surface'])) {
      throw new Error('Windy returned an unexpected wind response');
    }
    const gustSeries = wind['gust-surface'] ?? wind['windGust-surface'];

    // Waves are optional: inland or near-shore points may have no wave data.
    const waveByTime = new Map<number, { height: number | null; period: number | null }>();
    try {
      const waves = await this.request(location, 'gfsWave', ['waves']);
      if (Array.isArray(waves.ts)) {
        waves.ts.forEach((t, i) => {
          waveByTime.set(t, {
            height: numberAt(waves['waves_height-surface'], i),
            period: numberAt(waves['waves_period-surface'], i),
          });
        });
      }
    } catch {
      // Keep going with wind only; wave-based alerts are skipped for this point.
    }

    const forecasts: ForecastPoint[] = [];
    ts.forEach((t, i) => {
      const u = numberAt(wind['wind_u-surface'], i);
      const v = numberAt(wind['wind_v-surface'], i);
      if (u === null || v === null || typeof t !== 'number') return;
      const speedMs = Math.sqrt(u * u + v * v);
      let direction = (Math.atan2(-u, -v) * 180) / Math.PI;
      if (direction < 0) direction += 360;
      const gustMs = numberAt(gustSeries, i) ?? speedMs;
      const wave = waveByTime.get(t);
      forecasts.push({
        timestamp: new Date(t),
        windSpeed: round1(speedMs * MS_TO_KNOTS),
        windDirection: (Math.round(direction) + 360) % 360,
        gustSpeed: round1(Math.max(gustMs, speedMs) * MS_TO_KNOTS),
        waveHeight: wave?.height ?? null,
        wavePeriod: wave?.period ?? null,
      });
    });
    return forecasts;
  }
}

/** Returns a provider when WINDY_API_KEY is configured, otherwise null. */
export function createForecastProviderFromEnv(): ForecastProvider | null {
  const key = process.env.WINDY_API_KEY;
  if (!key || key.length < 10 || key === 'your-windy-api-key') return null;
  return new WindyForecastProvider(key);
}
